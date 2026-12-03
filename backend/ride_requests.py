"""TRAVOO Request a Ride module.

Handles passenger ride requests when no carpool rides are available, intelligent
partial-route + time/seat/price matching against published carpool trips, driver
demand notifications (opt-in verified carpool drivers only), automatic expiry,
booking confirmation/cancellation lifecycle, and admin analytics.
"""
import asyncio
import logging
import secrets
from datetime import datetime, timedelta, timezone
from typing import Callable, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, GEOSPHERE, IndexModel

from geo import haversine

logger = logging.getLogger("travoo.ride_requests")
IST = timezone(timedelta(hours=5, minutes=30))

RIDE_REQUEST_INDEXES = {
    "ride_requests": [
        IndexModel([("request_id", ASCENDING)], name="request_id", unique=True),
        IndexModel([("passenger_id", ASCENDING), ("status", ASCENDING), ("date", ASCENDING)], name="passenger_status_date"),
        IndexModel([("status", ASCENDING), ("date", ASCENDING), ("expires_at", ASCENDING)], name="status_date_expires"),
        IndexModel([("origin.geo", GEOSPHERE)], name="origin_geo"),
        IndexModel([("destination.geo", GEOSPHERE)], name="destination_geo"),
        IndexModel([("booking_id", ASCENDING)], name="booking_id", sparse=True),
    ]
}

REQ_OUT = {"_id": 0, "origin.geo": 0, "destination.geo": 0}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _ist_dt(date_str: str, time_str: str) -> datetime:
    return datetime.strptime(f"{date_str} {time_str}", "%Y-%m-%d %H:%M").replace(tzinfo=IST).astimezone(timezone.utc)


def _mins(hhmm: str) -> int:
    hh, mm = map(int, hhmm.split(":"))
    return hh * 60 + mm


def _nearest(pts: list, p: dict) -> tuple[int, float]:
    return min(((i, haversine({"lat": c[1], "lng": c[0]}, p)) for i, c in enumerate(pts)), key=lambda x: x[1])


def trip_matches_request(trip: dict, req: dict, radius_km: float = 35.0, along_km: float = 15.0) -> Optional[dict]:
    """Check whether a published carpool trip matches a passenger ride request.

    Evaluates:
      - Status scheduled & future departure
      - Driver is not the passenger
      - Same journey date
      - Available seats >= requested seats
      - Departure time within preferred window (or flexible window)
      - Preferred max price per passenger (when specified)
      - Pickup & destination coordinates: direct match OR partial/intermediate route
        match with strict route direction order (pickup index < drop index).
    """
    if trip.get("status") != "scheduled":
        return None
    dep = trip.get("departure_at")
    if dep:
        dep_utc = dep.replace(tzinfo=timezone.utc) if dep.tzinfo is None else dep
        if dep_utc <= _now():
            return None
    if trip.get("driver_id") == req.get("passenger_id"):
        return None
    if trip.get("date") != req.get("date"):
        return None
    if (trip.get("seats_available") or 0) < (req.get("seats") or 1):
        return None
    pref_price = req.get("preferred_price")
    if pref_price is not None and (trip.get("price") or 0) > pref_price:
        return None

    # Time window check
    window = req.get("flex_window_minutes") if req.get("flexible_time") else 60
    window = max(30, int(window or 60))
    if abs(_mins(trip["time"]) - _mins(req["time"])) > window:
        return None

    frm = {"lat": req["origin"]["lat"], "lng": req["origin"]["lng"]}
    to = {"lat": req["destination"]["lat"], "lng": req["destination"]["lng"]}

    # 1. Direct match (origin near trip origin, destination near trip destination or a stop)
    from_near = haversine(trip["origin"], frm) <= radius_km
    if from_near and (
        haversine(trip["destination"], to) <= radius_km
        or any(haversine(s, to) <= radius_km for s in trip.get("stops", []))
    ):
        return {"type": "direct", "pickup_km": round(haversine(trip["origin"], frm), 1), "drop_km": round(haversine(trip["destination"], to), 1)}

    # 2. Partial / intermediate route match along route_line (or ordered waypoints)
    pts = (trip.get("route_line") or {}).get("coordinates") or []
    if len(pts) < 2:
        wps = [trip["origin"], *(trip.get("stops") or []), trip["destination"]]
        pts = [[w["lng"], w["lat"]] for w in wps if "lat" in w and "lng" in w]
    if len(pts) < 2:
        return None

    ia, da = (0, 0.0) if from_near else _nearest(pts, frm)
    ib, db_ = _nearest(pts, to)
    # Must strictly follow route direction: pickup appears BEFORE drop
    if ib > ia and da <= along_km and db_ <= along_km:
        return {"type": "along_route", "pickup_km": round(da, 1), "drop_km": round(db_, 1)}
    return None


async def expire_outdated_requests(db) -> int:
    """Mark any active or ride_found requests past their expiry window as expired."""
    res = await db.ride_requests.update_many(
        {"status": {"$in": ["active", "ride_found"]}, "expires_at": {"$lte": _now()}},
        {"$set": {"status": "expired", "updated_at": _now()}},
    )
    return res.modified_count


async def process_trip_matches(db, trip: dict, notify_fn: Callable, enrich_trips_fn: Callable) -> int:
    """Match a newly published carpool trip against open passenger ride requests and notify passengers."""
    await expire_outdated_requests(db)
    candidates = await db.ride_requests.find(
        {"status": {"$in": ["active", "ride_found"]}, "date": trip["date"]},
        {"_id": 0},
    ).to_list(500)
    if not candidates:
        return 0

    enriched_list = await enrich_trips_fn([{k: v for k, v in trip.items() if k != "_id"}])
    enriched = enriched_list[0] if enriched_list else trip
    drv = enriched.get("driver") or {}
    veh = enriched.get("vehicle") or {}
    veh_label = f"{veh.get('make', '')} {veh.get('model', '')}".strip() or "Vehicle"

    matched_count = 0
    for req in candidates:
        m = trip_matches_request(trip, req)
        if not m:
            continue
        matched_count += 1
        tid = trip["trip_id"]
        already_notified = tid in (req.get("notified_trip_ids") or [])
        await db.ride_requests.update_one(
            {"request_id": req["request_id"]},
            {
                "$addToSet": {"matching_trip_ids": tid, "notified_trip_ids": tid},
                "$set": {"status": "ride_found", "updated_at": _now()},
            },
        )
        if not already_notified:
            await notify_fn(
                req["passenger_id"],
                "ride_request_match",
                {
                    "origin": req["origin"]["name"],
                    "destination": req["destination"]["name"],
                    "driver_name": drv.get("name", "Driver"),
                    "driver_rating": round(float(drv.get("rating_avg") or 0), 1),
                    "vehicle": veh_label,
                    "date": trip["date"],
                    "time": trip["time"],
                    "seats_available": trip["seats_available"],
                    "price": trip["price"],
                    "pickup_point": trip.get("pickup_point") or trip["origin"]["name"],
                    "drop_point": trip.get("drop_point") or trip["destination"]["name"],
                    "trip_id": tid,
                    "request_id": req["request_id"],
                },
                tid,
            )
    return matched_count


async def mark_request_booked(db, passenger_id: str, trip_id: str, booking_id: str) -> None:
    """Mark a passenger's matching ride request as booked when a related booking is confirmed."""
    await db.ride_requests.update_many(
        {
            "passenger_id": passenger_id,
            "status": {"$in": ["active", "ride_found"]},
            "matching_trip_ids": trip_id,
        },
        {"$set": {"status": "booked", "booking_id": booking_id, "can_reactivate": False, "updated_at": _now()}},
    )


async def flag_request_reactivatable(db, booking_id: str) -> None:
    """When a confirmed booking is cancelled before departure, allow the passenger to reactivate their request."""
    await db.ride_requests.update_many(
        {"booking_id": booking_id, "status": "booked", "expires_at": {"$gt": _now()}},
        {"$set": {"can_reactivate": True, "updated_at": _now()}},
    )


class ReqLocIn(BaseModel):
    loc_id: str = Field(max_length=120)
    name: str = Field(max_length=120)
    district: str = Field(default="", max_length=80)
    sub_district: str = Field(default="", max_length=80)
    state: str = Field(default="", max_length=80)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class RideRequestCreateIn(BaseModel):
    origin: ReqLocIn
    destination: ReqLocIn
    pickup_address: str = Field(default="", max_length=200)
    drop_address: str = Field(default="", max_length=200)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    time: str = Field(pattern=r"^\d{2}:\d{2}$")
    flexible_time: bool = False
    flex_window_minutes: int = Field(default=180, ge=30, le=720)
    seats: int = Field(default=1, ge=1, le=8)
    preferred_price: Optional[int] = Field(default=None, ge=10, le=50000)
    instructions: str = Field(default="", max_length=400)


class RideRequestUpdateIn(BaseModel):
    pickup_address: Optional[str] = Field(default=None, max_length=200)
    drop_address: Optional[str] = Field(default=None, max_length=200)
    date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    time: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    flexible_time: Optional[bool] = None
    flex_window_minutes: Optional[int] = Field(default=None, ge=30, le=720)
    seats: Optional[int] = Field(default=None, ge=1, le=8)
    preferred_price: Optional[int] = Field(default=None, ge=10, le=50000)
    instructions: Optional[str] = Field(default=None, max_length=400)


class DriverAlertsPrefIn(BaseModel):
    enabled: bool


def get_ride_request_router(
    db,
    get_user: Callable,
    get_admin: Callable,
    notify_fn: Callable,
    enrich_trips_fn: Callable,
    audit_fn: Callable,
) -> APIRouter:
    r = APIRouter(prefix="/api")

    def _loc_doc(l: ReqLocIn) -> dict:
        d = l.model_dump()
        d["geo"] = {"type": "Point", "coordinates": [l.lng, l.lat]}
        return d

    async def _find_existing_matches(req: dict) -> list[dict]:
        trips = await db.trips.find(
            {"status": "scheduled", "date": req["date"], "seats_available": {"$gte": req["seats"]}, "departure_at": {"$gt": _now()}},
            {"_id": 0},
        ).limit(300).to_list(300)
        matched = []
        for t in trips:
            m = trip_matches_request(t, req)
            if m:
                t.pop("route_line", None)
                t["match"] = m
                matched.append(t)
        return await enrich_trips_fn(matched) if matched else []

    async def _notify_opted_in_drivers(req: dict) -> int:
        """Notify verified carpool drivers (driver_status == 'approved') who explicitly opted into demand_alerts.
        Never sends to drivers registered exclusively for Rent a Driver / Book a Car."""
        cursor = db.users.find(
            {
                "driver_status": "approved",
                "demand_alerts": True,
                "user_id": {"$ne": req["passenger_id"]},
                "suspended": {"$ne": True},
            },
            {"_id": 0, "user_id": 1},
        ).limit(50)
        drivers = await cursor.to_list(50)
        sent = 0
        for d in drivers:
            # Anti-spam: cap demand notifications per driver to 15 in 24h
            recent_n = await db.notifications.count_documents(
                {"user_id": d["user_id"], "type": "ride_demand", "created_at": {"$gte": _now() - timedelta(hours=24)}}
            )
            if recent_n >= 15:
                continue
            await notify_fn(
                d["user_id"],
                "ride_demand",
                {
                    "seats": req["seats"],
                    "origin": req["origin"]["name"],
                    "destination": req["destination"]["name"],
                    "date": req["date"],
                    "time": req["time"],
                    "request_id": req["request_id"],
                    "pickup_address": req.get("pickup_address") or req["origin"]["name"],
                    "drop_address": req.get("drop_address") or req["destination"]["name"],
                    "preferred_price": req.get("preferred_price"),
                },
                req["request_id"],
            )
            sent += 1
        return sent

    # ---------------------------------------------------------------- passenger endpoints
    @r.post("/ride-requests")
    async def create_ride_request(body: RideRequestCreateIn, user: dict = Depends(get_user)):
        await expire_outdated_requests(db)
        if body.origin.loc_id == body.destination.loc_id or haversine(body.origin.model_dump(), body.destination.model_dump()) < 1.0:
            raise HTTPException(400, "Pickup and destination must be different locations")
        dep_utc = _ist_dt(body.date, body.time)
        if dep_utc <= _now():
            raise HTTPException(400, "Journey date and time must be in the future")

        # Anti-spam: max 5 active requests & max 10 created per 24h
        active_cnt = await db.ride_requests.count_documents(
            {"passenger_id": user["user_id"], "status": {"$in": ["active", "ride_found"]}}
        )
        if active_cnt >= 5:
            raise HTTPException(429, "You can have at most 5 active ride requests at a time")
        day_cnt = await db.ride_requests.count_documents(
            {"passenger_id": user["user_id"], "created_at": {"$gte": _now() - timedelta(hours=24)}}
        )
        if day_cnt >= 10:
            raise HTTPException(429, "Too many ride requests created today. Please try again later.")

        # Duplicate active request prevention (same passenger, date, ~same route)
        existing = await db.ride_requests.find(
            {"passenger_id": user["user_id"], "date": body.date, "status": {"$in": ["active", "ride_found"]}},
            {"_id": 0},
        ).to_list(20)
        for ex in existing:
            if (
                haversine(ex["origin"], body.origin.model_dump()) <= 15.0
                and haversine(ex["destination"], body.destination.model_dump()) <= 15.0
            ):
                raise HTTPException(409, "You already have an active ride request for this route and date")

        flex_mins = body.flex_window_minutes if body.flexible_time else 60
        expires_at = dep_utc + timedelta(minutes=flex_mins)
        ts = _now()
        doc = {
            "request_id": "RRQ-" + secrets.token_hex(4).upper(),
            "passenger_id": user["user_id"],
            "origin": _loc_doc(body.origin),
            "destination": _loc_doc(body.destination),
            "pickup_address": body.pickup_address.strip() or body.origin.name,
            "drop_address": body.drop_address.strip() or body.destination.name,
            "date": body.date,
            "time": body.time,
            "flexible_time": body.flexible_time,
            "flex_window_minutes": flex_mins,
            "seats": body.seats,
            "preferred_price": body.preferred_price,
            "instructions": body.instructions.strip(),
            "status": "active",
            "matching_trip_ids": [],
            "notified_trip_ids": [],
            "dismissed_by_drivers": [],
            "booking_id": None,
            "can_reactivate": False,
            "created_at": ts,
            "updated_at": ts,
            "expires_at": expires_at,
        }

        # Check if any existing scheduled trips already match
        existing_matches = await _find_existing_matches(doc)
        if existing_matches:
            doc["matching_trip_ids"] = [t["trip_id"] for t in existing_matches]
            doc["status"] = "ride_found"

        await db.ride_requests.insert_one(doc)
        await audit_fn(user["user_id"], "ride_request.create", doc["request_id"], {"route": f"{body.origin.name} -> {body.destination.name}", "date": body.date})
        # Notify opted-in verified carpool drivers
        try:
            await _notify_opted_in_drivers(doc)
        except Exception as exc:
            logger.warning("driver demand notification error: %s", exc)

        out = await db.ride_requests.find_one({"request_id": doc["request_id"]}, REQ_OUT)
        out["matching_count"] = len(out.get("matching_trip_ids") or [])
        return out

    @r.get("/ride-requests/mine")
    async def my_ride_requests(user: dict = Depends(get_user)):
        await expire_outdated_requests(db)
        rows = await db.ride_requests.find({"passenger_id": user["user_id"]}, REQ_OUT).sort("created_at", -1).to_list(100)
        for row in rows:
            tids = row.get("matching_trip_ids") or []
            if tids and row["status"] in ("active", "ride_found"):
                live = await db.trips.count_documents(
                    {"trip_id": {"$in": tids}, "status": "scheduled", "seats_available": {"$gte": row["seats"]}, "departure_at": {"$gt": _now()}}
                )
                row["matching_count"] = live
            else:
                row["matching_count"] = len(tids)
        return rows

    @r.get("/ride-requests/driver-alerts")
    async def get_driver_alerts_pref(user: dict = Depends(get_user)):
        return {"enabled": bool(user.get("demand_alerts", False)), "eligible": user.get("driver_status") == "approved"}

    @r.put("/ride-requests/driver-alerts")
    async def set_driver_alerts_pref(body: DriverAlertsPrefIn, user: dict = Depends(get_user)):
        if body.enabled and user.get("driver_status") != "approved":
            raise HTTPException(403, "Only verified carpool drivers can opt into ride-demand alerts")
        await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"demand_alerts": body.enabled}})
        return {"enabled": body.enabled, "eligible": user.get("driver_status") == "approved"}

    @r.get("/ride-requests/demand")
    async def driver_demand_list(user: dict = Depends(get_user)):
        """Active passenger ride requests for verified carpool drivers (excludes passenger contact details)."""
        if user.get("driver_status") != "approved":
            raise HTTPException(403, "Only verified carpool drivers can view carpool ride demand")
        await expire_outdated_requests(db)
        rows = await db.ride_requests.find(
            {
                "status": {"$in": ["active", "ride_found"]},
                "passenger_id": {"$ne": user["user_id"]},
                "dismissed_by_drivers": {"$ne": user["user_id"]},
            },
            {
                "_id": 0, "request_id": 1, "origin.loc_id": 1, "origin.name": 1, "origin.district": 1, "origin.state": 1,
                "origin.lat": 1, "origin.lng": 1, "destination.loc_id": 1, "destination.name": 1, "destination.district": 1,
                "destination.state": 1, "destination.lat": 1, "destination.lng": 1, "pickup_address": 1, "drop_address": 1,
                "date": 1, "time": 1, "flexible_time": 1, "seats": 1, "preferred_price": 1, "instructions": 1, "status": 1, "created_at": 1,
            },
        ).sort("date", 1).limit(50).to_list(50)
        return rows

    @r.get("/ride-requests/{rid}/matches")
    async def ride_request_matches(rid: str, user: dict = Depends(get_user)):
        await expire_outdated_requests(db)
        req = await db.ride_requests.find_one({"request_id": rid}, {"_id": 0})
        if not req or (req["passenger_id"] != user["user_id"] and user.get("role") != "admin"):
            raise HTTPException(404, "Ride request not found")
        matched = await _find_existing_matches(req)
        tids = [t["trip_id"] for t in matched]
        if req["status"] in ("active", "ride_found"):
            new_status = "ride_found" if tids else "active"
            await db.ride_requests.update_one(
                {"request_id": rid},
                {"$set": {"matching_trip_ids": tids, "status": new_status, "updated_at": _now()}},
            )
        return {"request_id": rid, "matches": matched}

    @r.put("/ride-requests/{rid}")
    async def update_ride_request(rid: str, body: RideRequestUpdateIn, user: dict = Depends(get_user)):
        await expire_outdated_requests(db)
        req = await db.ride_requests.find_one({"request_id": rid}, {"_id": 0})
        if not req or req["passenger_id"] != user["user_id"]:
            raise HTTPException(404, "Ride request not found")
        if req["status"] not in ("active", "ride_found"):
            raise HTTPException(400, "Only active ride requests can be edited")

        upd = {k: v for k, v in body.model_dump().items() if v is not None}
        if "pickup_address" in upd:
            upd["pickup_address"] = upd["pickup_address"].strip() or req["origin"]["name"]
        if "drop_address" in upd:
            upd["drop_address"] = upd["drop_address"].strip() or req["destination"]["name"]
        if "instructions" in upd:
            upd["instructions"] = upd["instructions"].strip()

        new_date = upd.get("date", req["date"])
        new_time = upd.get("time", req["time"])
        new_flex = upd.get("flexible_time", req["flexible_time"])
        new_win = upd.get("flex_window_minutes", req.get("flex_window_minutes", 180)) if new_flex else 60
        dep_utc = _ist_dt(new_date, new_time)
        if dep_utc <= _now():
            raise HTTPException(400, "Journey date and time must be in the future")
        upd["flex_window_minutes"] = new_win
        upd["expires_at"] = dep_utc + timedelta(minutes=new_win)
        upd["updated_at"] = _now()

        merged = {**req, **upd}
        matches = await _find_existing_matches(merged)
        upd["matching_trip_ids"] = [t["trip_id"] for t in matches]
        upd["status"] = "ride_found" if matches else "active"

        await db.ride_requests.update_one({"request_id": rid}, {"$set": upd})
        out = await db.ride_requests.find_one({"request_id": rid}, REQ_OUT)
        out["matching_count"] = len(out.get("matching_trip_ids") or [])
        return out

    @r.post("/ride-requests/{rid}/cancel")
    async def cancel_ride_request(rid: str, user: dict = Depends(get_user)):
        req = await db.ride_requests.find_one({"request_id": rid}, {"_id": 0})
        if not req or req["passenger_id"] != user["user_id"]:
            raise HTTPException(404, "Ride request not found")
        if req["status"] not in ("active", "ride_found"):
            raise HTTPException(400, "This ride request cannot be cancelled")
        await db.ride_requests.update_one({"request_id": rid}, {"$set": {"status": "cancelled", "updated_at": _now()}})
        return {"ok": True, "status": "cancelled"}

    @r.post("/ride-requests/{rid}/reactivate")
    async def reactivate_ride_request(rid: str, user: dict = Depends(get_user)):
        await expire_outdated_requests(db)
        req = await db.ride_requests.find_one({"request_id": rid}, {"_id": 0})
        if not req or req["passenger_id"] != user["user_id"]:
            raise HTTPException(404, "Ride request not found")
        exp = req["expires_at"].replace(tzinfo=timezone.utc) if req["expires_at"].tzinfo is None else req["expires_at"]
        if exp <= _now():
            raise HTTPException(400, "This ride request has already expired")
        if req["status"] != "booked" or not req.get("can_reactivate"):
            raise HTTPException(400, "Only requests from cancelled bookings can be reactivated")
        matches = await _find_existing_matches(req)
        new_status = "ride_found" if matches else "active"
        await db.ride_requests.update_one(
            {"request_id": rid},
            {"$set": {"status": new_status, "booking_id": None, "can_reactivate": False, "matching_trip_ids": [t["trip_id"] for t in matches], "updated_at": _now()}},
        )
        out = await db.ride_requests.find_one({"request_id": rid}, REQ_OUT)
        out["matching_count"] = len(out.get("matching_trip_ids") or [])
        return out

    # ---------------------------------------------------------------- driver demand detail/dismiss endpoints
    @r.get("/ride-requests/{rid}/driver-view")
    async def driver_view_request(rid: str, user: dict = Depends(get_user)):
        if user.get("driver_status") != "approved":
            raise HTTPException(403, "Only verified carpool drivers can view ride demand")
        await expire_outdated_requests(db)
        req = await db.ride_requests.find_one(
            {"request_id": rid},
            {
                "_id": 0, "request_id": 1, "origin.loc_id": 1, "origin.name": 1, "origin.district": 1, "origin.state": 1,
                "origin.lat": 1, "origin.lng": 1, "destination.loc_id": 1, "destination.name": 1, "destination.district": 1,
                "destination.state": 1, "destination.lat": 1, "destination.lng": 1, "pickup_address": 1, "drop_address": 1,
                "date": 1, "time": 1, "flexible_time": 1, "seats": 1, "preferred_price": 1, "instructions": 1, "status": 1, "created_at": 1,
            },
        )
        if not req:
            raise HTTPException(404, "Ride request not found")
        return req

    @r.post("/ride-requests/{rid}/dismiss")
    async def dismiss_demand(rid: str, user: dict = Depends(get_user)):
        if user.get("driver_status") != "approved":
            raise HTTPException(403, "Only verified carpool drivers can dismiss ride demand")
        await db.ride_requests.update_one({"request_id": rid}, {"$addToSet": {"dismissed_by_drivers": user["user_id"]}})
        await db.notifications.update_many({"user_id": user["user_id"], "type": "ride_demand", "ref": rid}, {"$set": {"read": True, "dismissed": True}})
        return {"ok": True}

    # ---------------------------------------------------------------- admin endpoints
    @r.get("/admin/ride-requests")
    async def admin_ride_requests(status: str = "all", q: str = "", _: dict = Depends(get_admin)):
        await expire_outdated_requests(db)
        all_rows = await db.ride_requests.find({}, REQ_OUT).sort("created_at", -1).to_list(2000)

        counts = {"total": len(all_rows), "active": 0, "ride_found": 0, "booked": 0, "cancelled": 0, "expired": 0}
        route_map: dict[str, dict] = {}
        taluk_map: dict[str, int] = {}

        for row in all_rows:
            st = row.get("status", "active")
            if st in counts:
                counts[st] += 1
            rkey = f"{row['origin']['name']} → {row['destination']['name']}"
            rm = route_map.setdefault(rkey, {"route": rkey, "count": 0, "unfulfilled": 0, "booked": 0})
            rm["count"] += 1
            if st in ("active", "expired"):
                rm["unfulfilled"] += 1
            if st == "booked":
                rm["booked"] += 1
            tname = row["origin"].get("sub_district") or row["origin"].get("district") or row["origin"].get("name") or "Unknown"
            tstate = row["origin"].get("state") or ""
            tkey = f"{tname}, {tstate}".strip(", ")
            taluk_map[tkey] = taluk_map.get(tkey, 0) + 1

        unfulfilled = counts["active"] + counts["expired"]
        conversion_rate = round((counts["booked"] / counts["total"]) * 100, 1) if counts["total"] else 0.0
        top_routes = sorted(route_map.values(), key=lambda x: (-x["count"], x["route"]))[:10]
        taluk_demand = [{"area": k, "count": v} for k, v in sorted(taluk_map.items(), key=lambda x: (-x[1], x[0]))[:10]]

        # Filter list for admin table (sanitized — no passenger phone/email exposed)
        filtered = all_rows
        if status != "all":
            filtered = [x for x in filtered if x.get("status") == status]
        if q.strip():
            ql = q.strip().lower()
            filtered = [
                x for x in filtered
                if ql in x["origin"]["name"].lower()
                or ql in x["destination"]["name"].lower()
                or ql in x["request_id"].lower()
            ]
        pids = list({x["passenger_id"] for x in filtered[:100]})
        users = {
            u["user_id"]: u.get("name", "Passenger").split(" ")[0]
            for u in await db.users.find({"user_id": {"$in": pids}}, {"_id": 0, "user_id": 1, "name": 1}).to_list(len(pids) or 1)
        }
        items = [
            {
                "request_id": x["request_id"],
                "passenger_first_name": users.get(x["passenger_id"], "Passenger"),
                "origin": x["origin"]["name"],
                "destination": x["destination"]["name"],
                "date": x["date"],
                "time": x["time"],
                "flexible_time": x.get("flexible_time", False),
                "seats": x["seats"],
                "preferred_price": x.get("preferred_price"),
                "status": x["status"],
                "matching_count": len(x.get("matching_trip_ids") or []),
                "booking_id": x.get("booking_id"),
                "created_at": x["created_at"],
            }
            for x in filtered[:100]
        ]

        return {
            "summary": {
                **counts,
                "matched": counts["ride_found"] + counts["booked"],
                "unfulfilled": unfulfilled,
                "conversion_rate": conversion_rate,
            },
            "top_routes": top_routes,
            "taluk_demand": taluk_demand,
            "requests": items,
        }

    return r
