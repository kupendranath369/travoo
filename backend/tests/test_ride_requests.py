"""End-to-end tests for the Request a Ride feature (all 14 scenarios)."""
import asyncio
import secrets
from datetime import datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient

import server
from ride_requests import expire_outdated_requests, trip_matches_request

# Coordinates along Bengaluru -> Tumakuru -> Hiriyur -> Chitradurga -> Davanagere (NH 48)
BLR = {"loc_id": "test_blr", "name": "Bengaluru", "district": "Bengaluru Urban", "sub_district": "Bengaluru North", "state": "Karnataka", "lat": 12.9716, "lng": 77.5946}
TUM = {"loc_id": "test_tum", "name": "Tumakuru", "district": "Tumakuru", "sub_district": "Tumakuru", "state": "Karnataka", "lat": 13.3379, "lng": 77.1173}
HIR = {"loc_id": "test_hir", "name": "Hiriyur", "district": "Chitradurga", "sub_district": "Hiriyur", "state": "Karnataka", "lat": 13.9438, "lng": 76.6164}
DVG = {"loc_id": "test_dvg", "name": "Davanagere", "district": "Davanagere", "sub_district": "Davanagere", "state": "Karnataka", "lat": 14.4644, "lng": 75.9218}


def test_matching_engine_unit_scenarios():
    """Verify intermediate-route matching, wrong direction rejection, seat check, and price check."""
    future_date = (datetime.now(timezone.utc) + timedelta(days=5)).strftime("%Y-%m-%d")
    dep = datetime.now(timezone.utc) + timedelta(days=5)
    trip = {
        "trip_id": "trip_unit_1",
        "driver_id": "drv_1",
        "status": "scheduled",
        "departure_at": dep,
        "date": future_date,
        "time": "08:00",
        "seats_available": 2,
        "price": 350,
        "origin": BLR,
        "destination": DVG,
        "stops": [TUM, HIR],
        "route_line": {
            "type": "LineString",
            "coordinates": [
                [BLR["lng"], BLR["lat"]],
                [TUM["lng"], TUM["lat"]],
                [HIR["lng"], HIR["lat"]],
                [DVG["lng"], DVG["lat"]],
            ],
        },
    }

    # Scenario 6: Intermediate-route match (Bengaluru -> Hiriyur along Bengaluru -> Davanagere)
    req_inter = {
        "passenger_id": "pax_1",
        "origin": BLR,
        "destination": HIR,
        "date": future_date,
        "time": "08:30",
        "flexible_time": True,
        "flex_window_minutes": 180,
        "seats": 2,
        "preferred_price": 400,
    }
    m = trip_matches_request(trip, req_inter)
    assert m is not None, "Intermediate route Bengaluru -> Hiriyur should match Bengaluru -> Davanagere"

    # Scenario 7: Wrong route direction (Hiriyur -> Bengaluru) MUST be rejected
    req_reverse = {**req_inter, "origin": HIR, "destination": BLR}
    assert trip_matches_request(trip, req_reverse) is None, "Reverse route direction must be rejected"

    # Scenario 8: Insufficient seats (requesting 3 seats when only 2 available) MUST be rejected
    req_seats = {**req_inter, "seats": 3}
    assert trip_matches_request(trip, req_seats) is None, "Insufficient seats must not match"

    # Preferred price cap check (trip ₹350 > preferred ₹250) MUST be rejected
    req_price = {**req_inter, "preferred_price": 250}
    assert trip_matches_request(trip, req_price) is None, "Trip above preferred price must not match"


def test_request_a_ride_end_to_end():
    """End-to-end API test covering scenarios 1–14 against FastAPI + MongoDB."""
    async def run():
        tag = secrets.token_hex(4)
        future_date = (datetime.now(timezone.utc) + timedelta(days=7)).strftime("%Y-%m-%d")
        past_date = (datetime.now(timezone.utc) - timedelta(days=2)).strftime("%Y-%m-%d")

        pax_email = f"pax_{tag}@travoo.in"
        drv_email = f"drv_{tag}@travoo.in"
        pro_only_email = f"pro_{tag}@travoo.in"
        created_uids = []
        created_rids = []
        created_tids = []
        created_bids = []

        transport = ASGITransport(app=server.app)
        async with AsyncClient(transport=transport, base_url="http://test") as c:
            # Register passenger, carpool driver, and non-carpool (pro-only) user
            rp = await c.post("/api/auth/register", json={"name": "Test Passenger", "email": pax_email, "password": "Password123!", "consent": True})
            assert rp.status_code == 200, rp.text
            pax_tok, pax_uid = rp.json()["token"], rp.json()["user"]["user_id"]
            created_uids.append(pax_uid)

            rd = await c.post("/api/auth/register", json={"name": "Test Driver", "email": drv_email, "password": "Password123!", "consent": True})
            assert rd.status_code == 200, rd.text
            drv_tok, drv_uid = rd.json()["token"], rd.json()["user"]["user_id"]
            created_uids.append(drv_uid)

            rpro = await c.post("/api/auth/register", json={"name": "Local Only Driver", "email": pro_only_email, "password": "Password123!", "consent": True})
            assert rpro.status_code == 200, rpro.text
            pro_tok, pro_uid = rpro.json()["token"], rpro.json()["user"]["user_id"]
            created_uids.append(pro_uid)

            # Approve carpool driver + add vehicle
            await server.db.users.update_one({"user_id": drv_uid}, {"$set": {"driver_status": "approved"}})
            vid = f"veh_{tag}"
            await server.db.vehicles.insert_one({
                "vehicle_id": vid, "owner_id": drv_uid, "make": "Toyota", "model": "Innova",
                "vtype": "suv", "reg_no": f"KA01T{tag[:4].upper()}", "seats": 4, "ac": True,
                "luggage": "large", "verified": True, "created_at": server.now(),
            })

            pax_h = {"Authorization": f"Bearer {pax_tok}"}
            drv_h = {"Authorization": f"Bearer {drv_tok}"}
            pro_h = {"Authorization": f"Bearer {pro_tok}"}

            # Scenario 12: Carpool driver opts in; non-carpool driver cannot opt in (403)
            assert (await c.put("/api/ride-requests/driver-alerts", json={"enabled": True}, headers=pro_h)).status_code == 403
            r_opt = await c.put("/api/ride-requests/driver-alerts", json={"enabled": True}, headers=drv_h)
            assert r_opt.status_code == 200 and r_opt.json()["enabled"] is True

            # Scenario 1: Passenger searches for a ride and finds no results
            r_srch = await c.get("/api/trips/search", params={"from_lat": BLR["lat"], "from_lng": BLR["lng"], "to_lat": HIR["lat"], "to_lng": HIR["lng"], "date": future_date, "seats": 2})
            assert r_srch.status_code == 200
            assert len(r_srch.json()["trips"]) == 0

            # Past date rejected (Section 11)
            r_past = await c.post("/api/ride-requests", json={"origin": BLR, "destination": HIR, "date": past_date, "time": "09:00", "seats": 1}, headers=pax_h)
            assert r_past.status_code == 400

            # Scenario 2: Passenger successfully creates a ride request (Bengaluru -> Hiriyur)
            r_req = await c.post("/api/ride-requests", json={
                "origin": BLR, "destination": HIR,
                "pickup_address": "Majestic Bus Stand", "drop_address": "Hiriyur Circle",
                "date": future_date, "time": "08:30", "flexible_time": True, "flex_window_minutes": 180,
                "seats": 2, "preferred_price": 600, "instructions": "2 small bags",
            }, headers=pax_h)
            assert r_req.status_code == 200, r_req.text
            req_id = r_req.json()["request_id"]
            created_rids.append(req_id)
            assert r_req.json()["status"] == "active"

            # Scenario 3: Duplicate active ride request prevention (409)
            r_dup = await c.post("/api/ride-requests", json={
                "origin": BLR, "destination": HIR, "date": future_date, "time": "09:00", "seats": 2,
            }, headers=pax_h)
            assert r_dup.status_code == 409

            # Wait briefly for async driver demand notification task
            await asyncio.sleep(0.3)

            # Scenario 12: Opted-in carpool driver received ride_demand notification; non-carpool did NOT
            drv_notifs = (await c.get("/api/notifications", headers=drv_h)).json()["items"]
            assert any(n["type"] == "ride_demand" and n["ref"] == req_id for n in drv_notifs)
            pro_notifs = (await c.get("/api/notifications", headers=pro_h)).json()["items"]
            assert not any(n["type"] == "ride_demand" and n["ref"] == req_id for n in pro_notifs)

            # Driver view has NO passenger phone/email
            r_dv = await c.get(f"/api/ride-requests/{req_id}/driver-view", headers=drv_h)
            assert r_dv.status_code == 200
            assert "phone" not in r_dv.json() and "email" not in r_dv.json()

            # Scenario 4, 5 & 6: Driver publishes Bengaluru -> Davanagere via Hiriyur -> matches & notifies passenger!
            r_trip = await c.post("/api/trips", json={
                "origin": BLR, "destination": DVG, "stops": [TUM, HIR],
                "pickup_point": "Yeshwanthpur", "drop_point": "Davanagere Bypass",
                "date": future_date, "time": "08:00", "seats": 3, "price": 450,
                "vehicle_id": vid, "instant_booking": True,
            }, headers=drv_h)
            assert r_trip.status_code == 200, r_trip.text
            trip_id = r_trip.json()["trip_id"]
            created_tids.append(trip_id)

            # Scenario 5: Passenger received ride_request_match notification & status became ride_found
            pax_notifs = (await c.get("/api/notifications", headers=pax_h)).json()["items"]
            match_notifs = [n for n in pax_notifs if n["type"] == "ride_request_match" and n["ref"] == trip_id]
            assert len(match_notifs) == 1
            assert match_notifs[0]["params"]["driver_name"] == "Test Driver"
            assert match_notifs[0]["params"]["price"] == 450

            mine = (await c.get("/api/ride-requests/mine", headers=pax_h)).json()
            mine_req = next(x for x in mine if x["request_id"] == req_id)
            assert mine_req["status"] == "ride_found"
            assert mine_req["matching_count"] >= 1

            # Scenario 9: Passenger books the matching ride -> request automatically marked as booked
            r_book = await c.post("/api/bookings", json={
                "trip_id": trip_id, "seats": 2, "passenger_names": ["Test Passenger", "Co-traveller"], "payment_method": "cash",
            }, headers=pax_h)
            assert r_book.status_code == 200, r_book.text
            bid = r_book.json()["booking_id"]
            created_bids.append(bid)

            mine2 = (await c.get("/api/ride-requests/mine", headers=pax_h)).json()
            mine_req2 = next(x for x in mine2 if x["request_id"] == req_id)
            assert mine_req2["status"] == "booked" and mine_req2["booking_id"] == bid

            # Cancel booking -> passenger can reactivate the ride request
            r_cb = await c.post(f"/api/bookings/{bid}/cancel", json={"reason": "Change of plans"}, headers=pax_h)
            assert r_cb.status_code == 200
            r_react = await c.post(f"/api/ride-requests/{req_id}/reactivate", headers=pax_h)
            assert r_react.status_code == 200
            assert r_react.json()["status"] in ("active", "ride_found")

            # Scenario 10: Passenger edits & cancels a ride request
            r_edit = await c.put(f"/api/ride-requests/{req_id}", json={"seats": 1, "instructions": "Updated note"}, headers=pax_h)
            assert r_edit.status_code == 200 and r_edit.json()["seats"] == 1
            r_can = await c.post(f"/api/ride-requests/{req_id}/cancel", headers=pax_h)
            assert r_can.status_code == 200 and r_can.json()["status"] == "cancelled"

            # Scenario 11: Expired requests are automatically closed
            exp_id = f"RRQ-EXP{tag[:4].upper()}"
            created_rids.append(exp_id)
            await server.db.ride_requests.insert_one({
                "request_id": exp_id, "passenger_id": pax_uid,
                "origin": {**BLR, "geo": {"type": "Point", "coordinates": [BLR["lng"], BLR["lat"]]}},
                "destination": {**DVG, "geo": {"type": "Point", "coordinates": [DVG["lng"], DVG["lat"]]}},
                "pickup_address": "BLR", "drop_address": "DVG", "date": past_date, "time": "08:00",
                "flexible_time": False, "flex_window_minutes": 60, "seats": 1, "preferred_price": None,
                "instructions": "", "status": "active", "matching_trip_ids": [], "notified_trip_ids": [],
                "dismissed_by_drivers": [], "booking_id": None, "can_reactivate": False,
                "created_at": server.now() - timedelta(days=3), "updated_at": server.now() - timedelta(days=3),
                "expires_at": server.now() - timedelta(hours=1),
            })
            closed = await expire_outdated_requests(server.db)
            assert closed >= 1
            exp_doc = await server.db.ride_requests.find_one({"request_id": exp_id}, {"_id": 0})
            assert exp_doc["status"] == "expired"

            # Scenario 13: Admin portal ride requests stats (no phone/email exposed)
            r_adm_login = await c.post("/api/admin/auth/login", json={"email": server.os.environ["ADMIN_EMAIL"], "password": server.os.environ["ADMIN_PASSWORD"]})
            assert r_adm_login.status_code == 200, r_adm_login.text
            adm_h = {"Authorization": f"Bearer {r_adm_login.json()['token']}"}
            r_adm = await c.get("/api/admin/ride-requests", headers=adm_h)
            assert r_adm.status_code == 200, r_adm.text
            adm_data = r_adm.json()
            assert adm_data["summary"]["total"] >= 2
            assert adm_data["summary"]["expired"] >= 1
            assert adm_data["summary"]["cancelled"] >= 1
            assert len(adm_data["top_routes"]) >= 1
            assert len(adm_data["taluk_demand"]) >= 1
            for item in adm_data["requests"]:
                assert "phone" not in item and "email" not in item

            # Scenario 14: Existing services regression check
            assert (await c.get("/health")).status_code == 200
            assert (await c.get("/api/lgd/states")).status_code == 200

        # Cleanup test records
        await server.db.ride_requests.delete_many({"request_id": {"$in": created_rids}})
        await server.db.bookings.delete_many({"booking_id": {"$in": created_bids}})
        await server.db.trips.delete_many({"trip_id": {"$in": created_tids}})
        await server.db.vehicles.delete_many({"vehicle_id": vid})
        await server.db.notifications.delete_many({"user_id": {"$in": created_uids}})
        await server.db.users.delete_many({"user_id": {"$in": created_uids}})

    asyncio.run(run())
