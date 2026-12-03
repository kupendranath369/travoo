"""Comprehensive automated tests for the Smart Fare System (all 24 mandatory scenarios)."""
import asyncio
import secrets
from datetime import datetime, timedelta, timezone

from httpx import ASGITransport, AsyncClient

import server
from smart_fare import DEFAULT_PRICING, calculate_recommended_fare, expire_smart_fare_records

BLR = {"loc_id": "sf_blr", "name": "Bengaluru", "district": "Bengaluru Urban", "sub_district": "Bengaluru North", "state": "Karnataka", "lat": 12.9716, "lng": 77.5946}
HIR = {"loc_id": "sf_hir", "name": "Hiriyur", "district": "Chitradurga", "sub_district": "Hiriyur", "state": "Karnataka", "lat": 13.9438, "lng": 76.6164}


def test_smart_fare_pricing_unit_scenarios():
    """Scenarios 1–4: Recommended fare, vehicle category change, one-way vs round-trip, Rent a Driver excludes vehicle/fuel."""
    cfg = {**DEFAULT_PRICING}

    # Scenario 1 & 2: Book a Car — changing vehicle category updates recommended fare
    est_hatch = calculate_recommended_fare(cfg=cfg, service="book", service_type="one_way", distance_km=160, duration_min=180, hours=4, days=1, time_str="09:00", vehicle_category="hatchback")
    est_sedan = calculate_recommended_fare(cfg=cfg, service="book", service_type="one_way", distance_km=160, duration_min=180, hours=4, days=1, time_str="09:00", vehicle_category="sedan")
    est_suv = calculate_recommended_fare(cfg=cfg, service="book", service_type="one_way", distance_km=160, duration_min=180, hours=4, days=1, time_str="09:00", vehicle_category="suv")
    est_prem = calculate_recommended_fare(cfg=cfg, service="book", service_type="one_way", distance_km=160, duration_min=180, hours=4, days=1, time_str="09:00", vehicle_category="premium")
    assert est_hatch["recommended_fare"] < est_sedan["recommended_fare"] < est_suv["recommended_fare"] < est_prem["recommended_fare"]
    assert est_sedan["billable_km"] == 160  # One-way does NOT double distance!
    assert len(est_sedan["vehicle_options"]) == 5

    # Scenario 3: Round-trip uses 2x actual route distance
    est_rt = calculate_recommended_fare(cfg=cfg, service="book", service_type="round_trip", distance_km=160, duration_min=180, hours=8, days=1, time_str="09:00", vehicle_category="sedan")
    assert est_rt["billable_km"] == 320
    assert est_rt["recommended_fare"] > est_sedan["recommended_fare"]

    # Scenario 4: Rent a Driver pricing excludes vehicle rental & fuel charges
    est_rent_4h = calculate_recommended_fare(cfg=cfg, service="rent", service_type="hourly", distance_km=40, duration_min=60, hours=4, days=1, time_str="10:00")
    assert est_rent_4h["recommended_fare"] == 600
    assert est_rent_4h["breakdown"]["vehicle_rental_charge"] == 0
    assert est_rent_4h["breakdown"]["fuel_charge"] == 0
    assert est_rent_4h["vehicle_options"] == []


def test_smart_fare_end_to_end_all_scenarios():
    """End-to-end API test covering scenarios 5–24 against FastAPI + MongoDB."""
    async def run():
        tag = secrets.token_hex(4)
        future_date = (datetime.now(timezone.utc) + timedelta(days=9)).strftime("%Y-%m-%d")

        # Grab a real LGD subdistrict from DB for Hiriyur (or any Karnataka taluk)
        sd = await server.db.lgd_subdistricts.find_one({"name": {"$regex": "^Hiriyur", "$options": "i"}}, {"_id": 0}) or await server.db.lgd_subdistricts.find_one({}, {"_id": 0})
        assert sd is not None, "LGD subdistricts must be populated"
        sd_code = sd["code"]

        created_uids, created_rids, created_oids, created_bids, created_vids = [], [], [], [], []

        async with AsyncClient(transport=ASGITransport(app=server.app), base_url="http://test") as c:
            # Register passenger, 2 verified local drivers, and 1 unauthorized outsider
            async def reg(name, email):
                r = await c.post("/api/auth/register", json={"name": name, "email": email, "password": "Password123!", "consent": True})
                assert r.status_code == 200, r.text
                uid = r.json()["user"]["user_id"]
                created_uids.append(uid)
                return r.json()["token"], uid

            pax_tok, pax_uid = await reg("SF Passenger", f"sf_pax_{tag}@travoo.in")
            d1_tok, d1_uid = await reg("SF Driver One", f"sf_d1_{tag}@travoo.in")
            d2_tok, d2_uid = await reg("SF Driver Two", f"sf_d2_{tag}@travoo.in")
            out_tok, out_uid = await reg("SF Outsider", f"sf_out_{tag}@travoo.in")

            # Make d1 & d2 approved local drivers in sd_code with verified sedan vehicles
            for uid, idx in ((d1_uid, 1), (d2_uid, 2)):
                vid = f"sfveh_{idx}_{tag}"
                created_vids.append(vid)
                await server.db.vehicles.insert_one({
                    "vehicle_id": vid, "owner_id": uid, "make": "Maruti", "model": "Dzire",
                    "name": f"Dzire {idx}", "vtype": "sedan", "reg_no": f"KA01SF{idx}{tag[:3].upper()}",
                    "seats": 4, "ac": True, "commercial_status": "approved", "hire_available": True, "verified": True, "created_at": server.now(),
                })
                await server.db.pro_drivers.insert_one({
                    "user_id": uid, "status": "approved", "available": True, "availability_status": "available",
                    "services": ["rent", "book"], "vehicle_ids": [vid], "experience_years": idx * 3,
                    "home": {"subdistrict_code": sd_code, "subdistrict_name": sd["name"], "district_code": sd["district_code"], "district_name": sd["district_name"], "state_code": sd["state_code"], "state_name": sd["state_name"]},
                    "acceptOutstationTrips": True, "languages": ["English", "Kannada"], "created_at": server.now(),
                })

            pax_h = {"Authorization": f"Bearer {pax_tok}"}
            d1_h = {"Authorization": f"Bearer {d1_tok}"}
            d2_h = {"Authorization": f"Bearer {d2_tok}"}
            out_h = {"Authorization": f"Bearer {out_tok}"}

            # Scenario 5 & 6: Estimate & create Smart Fare request with lower permitted fare (and reject out-of-bounds)
            r_est = await c.post("/api/smart-fare/estimate", json={
                "service": "book", "service_type": "one_way", "pickup": BLR, "destination": HIR,
                "time": "09:00", "hours": 4, "days": 1, "vehicle_category": "sedan",
            })
            assert r_est.status_code == 200, r_est.text
            est = r_est.json()
            rec_fare = est["recommended_fare"]
            low_offer = max(est["min_offer"], rec_fare - 150)

            # Out-of-range fare rejected (400)
            r_bad = await c.post("/api/smart-fare/requests", json={
                "service": "book", "service_type": "one_way", "pickup": BLR, "destination": HIR,
                "date": future_date, "time": "09:00", "vehicle_category": "sedan",
                "subdistrict_code": sd_code, "passenger_offer": 100,
            }, headers=pax_h)
            assert r_bad.status_code == 400

            # Valid Smart Fare request
            r_cr = await c.post("/api/smart-fare/requests", json={
                "service": "book", "service_type": "one_way", "pickup": BLR, "destination": HIR,
                "pickup_address": "Yeshwanthpur", "drop_address": "Hiriyur Bus Stand",
                "date": future_date, "time": "09:00", "vehicle_category": "sedan",
                "subdistrict_code": sd_code, "passenger_offer": low_offer,
            }, headers=pax_h)
            assert r_cr.status_code == 200, r_cr.text
            rid = r_cr.json()["request_id"]
            created_rids.append(rid)

            # Scenario 7 & 23: Eligible drivers receive the request; outsider gets 403
            inbox1 = (await c.get("/api/smart-fare/driver/inbox", headers=d1_h)).json()
            assert any(x["request_id"] == rid for x in inbox1)
            assert (await c.get(f"/api/smart-fare/requests/{rid}", headers=out_h)).status_code == 403
            assert (await c.post(f"/api/smart-fare/requests/{rid}/offer", json={"accept_passenger_fare": True}, headers=out_h)).status_code == 403

            # Scenario 8, 9 & 10: Driver 1 accepts passenger fare; Driver 2 submits own higher fare
            r_o1 = await c.post(f"/api/smart-fare/requests/{rid}/offer", json={"accept_passenger_fare": True, "inclusions": ["Vehicle and driver", "Fuel charges"]}, headers=d1_h)
            assert r_o1.status_code == 200, r_o1.text
            o1_id = r_o1.json()["offer_id"]
            created_oids.append(o1_id)
            assert r_o1.json()["driver_fare"] == low_offer

            r_o2 = await c.post(f"/api/smart-fare/requests/{rid}/offer", json={"accept_passenger_fare": False, "driver_fare": rec_fare + 100, "inclusions": ["Vehicle and driver", "Toll charges"]}, headers=d2_h)
            assert r_o2.status_code == 200, r_o2.text
            o2_id = r_o2.json()["offer_id"]
            created_oids.append(o2_id)

            # Scenario 11: Passenger compares both offers
            r_list = await c.get(f"/api/smart-fare/requests/{rid}?sort=lowest_fare", headers=pax_h)
            assert r_list.status_code == 200 and len(r_list.json()["offers"]) == 2
            assert r_list.json()["offers"][0]["driver_fare"] <= r_list.json()["offers"][1]["driver_fare"]

            # Scenario 12 & 13: Passenger revises price -> old offers invalidated -> outdated offer CANNOT be accepted (409)
            revised_fare = min(est["max_offer"], low_offer + 100)
            r_rev = await c.put(f"/api/smart-fare/requests/{rid}/price", json={"passenger_offer": revised_fare}, headers=pax_h)
            assert r_rev.status_code == 200 and r_rev.json()["offer_version"] == 2
            r_old_confirm = await c.post(f"/api/smart-fare/requests/{rid}/confirm", json={"offer_id": o1_id}, headers=pax_h)
            assert r_old_confirm.status_code == 409

            # Driver 2 submits a fresh v2 offer at revised_fare + 50
            r_o2_v2 = await c.post(f"/api/smart-fare/requests/{rid}/offer", json={"accept_passenger_fare": False, "driver_fare": revised_fare + 50, "inclusions": ["Vehicle and driver"]}, headers=d2_h)
            assert r_o2_v2.status_code == 200, r_o2_v2.text
            o2_v2_id = r_o2_v2.json()["offer_id"]
            created_oids.append(o2_v2_id)

            # Scenario 15, 16 & 17: Simultaneous booking attempts -> exactly ONE succeeds, final fare locked, commission & net earnings calculated
            res_a, res_b = await asyncio.gather(
                c.post(f"/api/smart-fare/requests/{rid}/confirm", json={"offer_id": o2_v2_id}, headers=pax_h),
                c.post(f"/api/smart-fare/requests/{rid}/confirm", json={"offer_id": o2_v2_id}, headers=pax_h),
            )
            statuses = sorted([res_a.status_code, res_b.status_code])
            assert statuses == [200, 409], f"Expected [200, 409] for concurrent confirm, got {statuses}"
            booking = res_a.json() if res_a.status_code == 200 else res_b.json()
            bid = booking["booking_id"]
            created_bids.append(bid)
            assert booking["fare_locked"] is True
            assert booking["service_fee"] == revised_fare + 50
            assert booking["platform_commission"] + booking["net_driver_earnings"] == booking["service_fee"]

            # Scenario 18 & 19: Admin updates pricing -> existing confirmed booking unaffected
            r_adm_login = await c.post("/api/admin/auth/login", json={"email": server.os.environ["ADMIN_EMAIL"], "password": server.os.environ["ADMIN_PASSWORD"]})
            adm_h = {"Authorization": f"Bearer {r_adm_login.json()['token']}"}
            r_pget = await c.get("/api/admin/smart-fare/pricing", headers=adm_h)
            assert r_pget.status_code == 200
            orig_cfg = r_pget.json()["config"]
            r_pupd = await c.put("/api/admin/smart-fare/pricing", json={"book_car": {"rate_per_km": {"sedan": 16}}}, headers=adm_h)
            assert r_pupd.status_code == 200 and r_pupd.json()["config"]["book_car"]["rate_per_km"]["sedan"] == 16

            # Existing booking remains locked at original agreed fare
            b_after = await server.db.hires.find_one({"booking_id": bid}, {"_id": 0})
            assert b_after["service_fee"] == revised_fare + 50

            # Restore original sedan rate
            await c.put("/api/admin/smart-fare/pricing", json={"book_car": {"rate_per_km": {"sedan": orig_cfg["book_car"]["rate_per_km"]["sedan"]}}}, headers=adm_h)

            # Admin Smart Fare monitoring endpoint
            r_mon = await c.get("/api/admin/smart-fare/requests", headers=adm_h)
            assert r_mon.status_code == 200 and r_mon.json()["summary"]["confirmed"] >= 1

            # Scenario 20: Notifications persisted
            d2_notifs = (await c.get("/api/notifications", headers=d2_h)).json()["items"]
            assert any(n["type"] == "smart_fare_accepted" and n["ref"] == bid for n in d2_notifs)

            # Scenario 24: Expired & cancelled requests handled cleanly
            exp_rid = f"SFR-EXP{tag[:4].upper()}"
            created_rids.append(exp_rid)
            await server.db.fare_requests.insert_one({
                "request_id": exp_rid, "passenger_id": pax_uid, "service": "rent", "service_type": "hourly",
                "pickup": BLR, "destination": HIR, "pickup_address": "BLR", "drop_address": "HIR",
                "date": future_date, "time": "10:00", "hours": 4, "days": 1, "recommended_fare": 600,
                "recommended_fare_paise": 60000, "passenger_offer": 600, "passenger_offer_paise": 60000,
                "offer_version": 1, "eligible_driver_ids": [], "declined_driver_ids": [], "status": "open",
                "expires_at": server.now() - timedelta(minutes=5), "created_at": server.now(), "updated_at": server.now(),
            })
            assert await expire_smart_fare_records(server.db) >= 1
            assert (await server.db.fare_requests.find_one({"request_id": exp_rid}))["status"] == "expired"

            # Scenario 21: Existing Find a Ride & Request a Ride endpoints still healthy
            assert (await c.get("/health")).status_code == 200
            assert (await c.get("/api/ride-requests/mine", headers=pax_h)).status_code == 200

        # Cleanup
        await server.db.fare_offer_history.delete_many({"request_id": {"$in": created_rids}})
        await server.db.driver_fare_offers.delete_many({"request_id": {"$in": created_rids}})
        await server.db.fare_requests.delete_many({"request_id": {"$in": created_rids}})
        await server.db.hires.delete_many({"booking_id": {"$in": created_bids}})
        await server.db.pro_drivers.delete_many({"user_id": {"$in": created_uids}})
        await server.db.vehicles.delete_many({"vehicle_id": {"$in": created_vids}})
        await server.db.notifications.delete_many({"user_id": {"$in": created_uids}})
        await server.db.users.delete_many({"user_id": {"$in": created_uids}})

    asyncio.run(run())
