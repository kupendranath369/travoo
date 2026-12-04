"""TRAVOO Smart Fare System — Rent a Driver & Book a Car only.

Provides:
  - Versioned admin-configurable pricing (`pricing_configurations`) with feature flag
  - Authoritative backend fare calculation in integer paise (Book a Car & Rent a Driver)
  - Passenger fare requests (`fare_requests`) with offer versioning
  - Independent driver fare offers (`driver_fare_offers`) with inclusions/exclusions
  - Immutable audit history (`fare_offer_history`)
  - Atomic booking confirmation into `hires` with commission & earnings integration
  - Admin Pricing Management & Smart Fare Monitoring endpoints
"""
import logging
import math
import secrets
from datetime import datetime, timedelta, timezone
from typing import Callable, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, IndexModel, ReturnDocument

logger = logging.getLogger("travoo.smart_fare")
IST = timezone(timedelta(hours=5, minutes=30))

SMART_FARE_INDEXES = {
    "pricing_configurations": [
        IndexModel([("version", DESCENDING)], name="version", unique=True),
        IndexModel([("active", ASCENDING)], name="active"),
    ],
    "fare_requests": [
        IndexModel([("request_id", ASCENDING)], name="request_id", unique=True),
        IndexModel([("passenger_id", ASCENDING), ("status", ASCENDING), ("created_at", DESCENDING)], name="pax_status"),
        IndexModel([("status", ASCENDING), ("expires_at", ASCENDING)], name="status_exp"),
        IndexModel([("eligible_driver_ids", ASCENDING), ("status", ASCENDING)], name="driver_inbox"),
    ],
    "driver_fare_offers": [
        IndexModel([("offer_id", ASCENDING)], name="offer_id", unique=True),
        IndexModel([("request_id", ASCENDING), ("driver_id", ASCENDING), ("offer_version", ASCENDING)], name="req_drv_ver", unique=True),
        IndexModel([("request_id", ASCENDING), ("status", ASCENDING)], name="req_status"),
        IndexModel([("driver_id", ASCENDING), ("status", ASCENDING)], name="drv_status"),
    ],
    "fare_offer_history": [
        IndexModel([("request_id", ASCENDING), ("created_at", DESCENDING)], name="req_hist"),
    ],
}

VEHICLE_SEATS = {"hatchback": 4, "sedan": 4, "suv": 6, "muv": 7, "premium": 4}

BOOK_INCLUSION_OPTIONS = [
    "Vehicle and driver",
    "Fuel charges",
    "Toll charges",
    "Parking charges",
    "Driver allowance",
    "Return journey charges",
    "Applicable taxes",
]

RENT_INCLUSION_OPTIONS = [
    "Driver service charges",
    "Overtime",
    "Night allowance",
    "Food allowance",
    "Accommodation allowance",
    "Outstation allowance",
]

DEFAULT_PRICING = {
    "version": 1,
    "active": True,
    "enabled": True,  # feature flag
    "book_car": {
        "rate_per_km": {"hatchback": 12, "sedan": 14, "suv": 17, "muv": 18, "premium": 22},
        "min_booking_fare": 450,
        "driver_allowance_per_day": 300,
        "min_km_per_day": 250,
        "waiting_charge_per_hr": 100,
        "night_allowance": 250,
        "return_allowance": 0,  # separately configurable & disclosed for one-way
        "toll_rate_per_km": 1.2,
        "include_toll_estimate": True,
    },
    "rent_driver": {
        "hourly_rate": 150,
        "min_booking_fare": 150,
        "half_day_rate": 600,
        "full_day_rate": 1200,
        "overtime_rate_per_hr": 150,
        "night_allowance": 250,
        "outstation_allowance_per_day": 400,
        "food_accommodation_allowance_per_day": 350,
        "max_single_day_hours": 16,
    },
    "general": {
        "commission_pct": 10.0,
        "fare_increment": 50,
        "min_offer_pct": 60,
        "max_offer_pct": 200,
        "request_expiry_minutes": 45,
        "offer_expiry_minutes": 30,
        "max_active_requests_per_user": 3,
        "disabled_regions": [],
    },
    "state_overrides": {},  # e.g. {"Karnataka": {"book_car": {"rate_per_km": {"sedan": 15}}}}
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _rs_to_paise(rs: float) -> int:
    return int(round(rs * 100))


def _paise_to_rs(paise: int) -> int:
    return int(round(paise / 100))


def _is_night(hhmm: str) -> bool:
    try:
        hh = int(hhmm.split(":")[0])
        return hh >= 22 or hh < 5
    except Exception:
        return False


async def get_active_pricing(db) -> dict:
    doc = await db.pricing_configurations.find_one({"active": True}, {"_id": 0}, sort=[("version", DESCENDING)])
    if not doc:
        seed = {**DEFAULT_PRICING, "updated_by": "system", "updated_at": _now()}
        try:
            await db.pricing_configurations.insert_one({**seed})
        except Exception:
            pass
        return seed
    # Deep merge defaults for forward compatibility
    return {
        **DEFAULT_PRICING,
        **doc,
        "book_car": {
            **DEFAULT_PRICING["book_car"],
            **(doc.get("book_car") or {}),
            "rate_per_km": {**DEFAULT_PRICING["book_car"]["rate_per_km"], **((doc.get("book_car") or {}).get("rate_per_km") or {})},
        },
        "rent_driver": {**DEFAULT_PRICING["rent_driver"], **(doc.get("rent_driver") or {})},
        "general": {**DEFAULT_PRICING["general"], **(doc.get("general") or {})},
        "state_overrides": doc.get("state_overrides") or {},
    }


def _apply_state_override(cfg: dict, state: str) -> dict:
    if not state:
        return cfg
    ov = (cfg.get("state_overrides") or {}).get(state)
    if not ov:
        return cfg
    bc = {**cfg["book_car"], **(ov.get("book_car") or {})}
    if (ov.get("book_car") or {}).get("rate_per_km"):
        bc["rate_per_km"] = {**cfg["book_car"]["rate_per_km"], **ov["book_car"]["rate_per_km"]}
    rd = {**cfg["rent_driver"], **(ov.get("rent_driver") or {})}
    return {**cfg, "book_car": bc, "rent_driver": rd}


def calculate_recommended_fare(
    *,
    cfg: dict,
    service: Literal["rent", "book"],
    service_type: str,
    distance_km: float,
    duration_min: int,
    hours: int,
    days: int,
    time_str: str,
    vehicle_category: str = "sedan",
    state: str = "",
) -> dict:
    """Authoritative backend Smart Fare calculation (integer paise + rupee display)."""
    c = _apply_state_override(cfg, state)
    gen = c["general"]
    night = _is_night(time_str)

    if service == "rent":
        # Rent a Driver: NEVER includes vehicle rental or fuel charges
        rd = c["rent_driver"]
        hrs = max(1, min(int(hours or 4), int(rd.get("max_single_day_hours", 16))))
        d_cnt = max(1, int(days or 1))
        if service_type == "half_day":
            base_rs = rd["half_day_rate"]
            eff_hours = 4
        elif service_type == "full_day":
            base_rs = rd["full_day_rate"]
            eff_hours = 8
        elif service_type in ("multi_day", "outstation"):
            base_rs = rd["full_day_rate"] * d_cnt
            eff_hours = d_cnt * 8
        else:
            base_rs = hrs * rd["hourly_rate"]
            eff_hours = hrs

        night_rs = rd["night_allowance"] if night else 0
        outstation_rs = rd["outstation_allowance_per_day"] * d_cnt if service_type in ("outstation", "multi_day") else 0
        food_acc_rs = rd["food_accommodation_allowance_per_day"] * d_cnt if service_type in ("outstation", "multi_day") and d_cnt >= 2 else 0
        raw_total = max(rd["min_booking_fare"], round(base_rs + night_rs + outstation_rs + food_acc_rs))
        rec_paise = _rs_to_paise(raw_total)
        min_offer = max(rd["min_booking_fare"], int(round(raw_total * gen["min_offer_pct"] / 100)))
        max_offer = max(raw_total, int(round(raw_total * gen["max_offer_pct"] / 100)))

        return {
            "service": "rent",
            "pricing_version": c["version"],
            "recommended_fare_paise": rec_paise,
            "recommended_fare": _paise_to_rs(rec_paise),
            "min_offer": min_offer,
            "max_offer": max_offer,
            "increment": gen["fare_increment"],
            "distance_km": round(distance_km),
            "duration_min": duration_min,
            "effective_hours": eff_hours,
            "breakdown": {
                "driver_service_charge": round(base_rs),
                "night_allowance": night_rs,
                "outstation_allowance": outstation_rs,
                "food_accommodation_allowance": food_acc_rs,
                "overtime_rate_per_hr": rd["overtime_rate_per_hr"],
                "vehicle_rental_charge": 0,
                "fuel_charge": 0,
            },
            "vehicle_options": [],
            "inclusions_options": RENT_INCLUSION_OPTIONS,
        }

    # Book a Car
    bc = c["book_car"]
    rates = bc["rate_per_km"]
    d_cnt = max(1, int(days or 1))
    km = max(1.0, float(distance_km or 1.0))

    if service_type == "round_trip":
        billable_km = round(2 * km)
        return_allowance = 0
    elif service_type in ("multi_day", "outstation"):
        billable_km = max(round(km), bc["min_km_per_day"] * d_cnt)
        return_allowance = 0
    else:
        # One-way: NEVER automatically double distance; return_allowance is separately configurable & disclosed
        billable_km = round(km)
        d_cnt = 1
        return_allowance = int(bc.get("return_allowance", 0))

    driver_allowance = int(bc["driver_allowance_per_day"]) * d_cnt
    night_rs = int(bc["night_allowance"]) if night else 0
    toll_rs = round(billable_km * float(bc.get("toll_rate_per_km", 0))) if bc.get("include_toll_estimate") and billable_km >= 30 else 0

    def quote_cat(cat: str) -> dict:
        rate = rates.get(cat, rates["sedan"])
        dist_charge = round(billable_km * rate)
        total = max(bc["min_booking_fare"], dist_charge + driver_allowance + night_rs + toll_rs + return_allowance)
        return {
            "category": cat,
            "label": cat.upper() if cat in ("suv", "muv") else cat.title(),
            "seats": VEHICLE_SEATS.get(cat, 4),
            "rate_per_km": rate,
            "distance_charge": dist_charge,
            "recommended_fare": total,
            "recommended_fare_paise": _rs_to_paise(total),
        }

    options = [quote_cat(cat) for cat in ("hatchback", "sedan", "suv", "muv", "premium")]
    sel_cat = vehicle_category.lower() if vehicle_category and vehicle_category.lower() in rates else "sedan"
    selected = next((o for o in options if o["category"] == sel_cat), options[1])
    rec_rs = selected["recommended_fare"]
    rec_paise = selected["recommended_fare_paise"]
    min_offer = max(bc["min_booking_fare"], int(round(rec_rs * gen["min_offer_pct"] / 100)))
    max_offer = max(rec_rs, int(round(rec_rs * gen["max_offer_pct"] / 100)))

    return {
        "service": "book",
        "vehicle_category": sel_cat,
        "pricing_version": c["version"],
        "recommended_fare_paise": rec_paise,
        "recommended_fare": rec_rs,
        "min_offer": min_offer,
        "max_offer": max_offer,
        "increment": gen["fare_increment"],
        "distance_km": round(km),
        "billable_km": billable_km,
        "duration_min": duration_min,
        "days": d_cnt,
        "breakdown": {
            "distance_charge": selected["distance_charge"],
            "rate_per_km": selected["rate_per_km"],
            "driver_allowance": driver_allowance,
            "estimated_tolls": toll_rs,
            "night_allowance": night_rs,
            "return_allowance": return_allowance,
            "waiting_charge_per_hr": bc["waiting_charge_per_hr"],
        },
        "vehicle_options": options,
        "inclusions_options": BOOK_INCLUSION_OPTIONS,
    }


async def expire_smart_fare_records(db) -> int:
    ts = _now()
    r1 = await db.fare_requests.update_many(
        {"status": "open", "expires_at": {"$lte": ts}},
        {"$set": {"status": "expired", "updated_at": ts}},
    )
    await db.driver_fare_offers.update_many(
        {"status": "active", "expires_at": {"$lte": ts}},
        {"$set": {"status": "expired", "updated_at": ts}},
    )
    return r1.modified_count


class SmartLocIn(BaseModel):
    loc_id: str = Field(max_length=120)
    name: str = Field(max_length=120)
    district: str = Field(default="", max_length=80)
    sub_district: str = Field(default="", max_length=80)
    state: str = Field(default="", max_length=80)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class SmartEstimateIn(BaseModel):
    service: Literal["rent", "book"]
    service_type: Literal["hourly", "half_day", "full_day", "multi_day", "outstation", "one_way", "round_trip"]
    pickup: SmartLocIn
    destination: SmartLocIn
    time: str = Field(default="09:00", pattern=r"^\d{2}:\d{2}$")
    hours: int = Field(default=4, ge=1, le=24)
    days: int = Field(default=1, ge=1, le=30)
    vehicle_category: str = Field(default="sedan", max_length=20)


class SmartRequestCreateIn(BaseModel):
    service: Literal["rent", "book"]
    service_type: Literal["hourly", "half_day", "full_day", "multi_day", "outstation", "one_way", "round_trip"]
    pickup: SmartLocIn
    destination: SmartLocIn
    pickup_address: str = Field(default="", max_length=200)
    drop_address: str = Field(default="", max_length=200)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    time: str = Field(pattern=r"^\d{2}:\d{2}$")
    hours: int = Field(default=4, ge=1, le=24)
    days: int = Field(default=1, ge=1, le=30)
    return_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    return_time: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    vehicle_category: str = Field(default="sedan", max_length=20)
    vehicle_desc: str = Field(default="", max_length=100)
    passengers: int = Field(default=1, ge=1, le=20)
    instructions: str = Field(default="", max_length=500)
    subdistrict_code: str = Field(max_length=10)
    pickup_subdistrict_code: Optional[str] = Field(default=None, max_length=10)
    include_nearby: bool = True
    passenger_offer: int = Field(ge=50, le=500000)


class RevisePriceIn(BaseModel):
    passenger_offer: int = Field(ge=50, le=500000)


class DriverOfferIn(BaseModel):
    accept_passenger_fare: bool = False
    driver_fare: Optional[int] = Field(default=None, ge=50, le=500000)
    inclusions: List[str] = Field(default_factory=list, max_length=12)
    exclusions: List[str] = Field(default_factory=list, max_length=12)
    note: str = Field(default="", max_length=300)


class ConfirmOfferIn(BaseModel):
    offer_id: str = Field(max_length=40)


class AdminPricingUpdateIn(BaseModel):
    enabled: Optional[bool] = None
    book_car: Optional[Dict] = None
    rent_driver: Optional[Dict] = None
    general: Optional[Dict] = None
    state_overrides: Optional[Dict] = None


def get_smart_fare_router(
    db,
    get_user: Callable,
    get_admin: Callable,
    notify_fn: Callable,
    audit_fn: Callable,
    geo_router,
    subdistrict_doc: Callable,
    taluk_snap: Callable,
    request_shape: Callable,
    eligible_local_drivers: Callable,
    trip_area: Callable,
    nearby_area: Callable,
    ledger_fn: Callable,
) -> APIRouter:
    r = APIRouter(prefix="/api")

    async def _log_history(request_id: str, actor_id: str, event: str, payload: dict):
        await db.fare_offer_history.insert_one(
            {"request_id": request_id, "actor_id": actor_id, "event": event, "payload": payload, "created_at": _now()}
        )

    async def _route_metrics(pickup: SmartLocIn, dest: SmartLocIn) -> tuple[float, int]:
        try:
            rt = await geo_router.route_options(
                [{"lat": pickup.lat, "lng": pickup.lng}, {"lat": dest.lat, "lng": dest.lng}],
                alternatives=False,
            )
            best = (rt.get("routes") or [{}])[0]
            if best.get("distance_km"):
                return float(best["distance_km"]), int(best.get("duration_min") or 30)
        except Exception as exc:
            logger.debug("route_options fallback: %s", exc)
        from geo import haversine
        km = max(1.0, round(haversine(pickup.model_dump(), dest.model_dump()) * 1.3))
        return km, int(km / 50 * 60)

    # ---------------------------------------------------------------- estimate
    @r.post("/smart-fare/estimate")
    async def smart_fare_estimate(body: SmartEstimateIn):
        cfg = await get_active_pricing(db)
        if not cfg.get("enabled", True):
            raise HTTPException(503, "Smart Fare System is currently disabled")
        state = body.pickup.state or body.destination.state or ""
        if state and state in (cfg["general"].get("disabled_regions") or []):
            raise HTTPException(403, f"Smart Fare negotiation is not enabled in {state}")
        km, dur = await _route_metrics(body.pickup, body.destination)
        return calculate_recommended_fare(
            cfg=cfg,
            service=body.service,
            service_type=body.service_type,
            distance_km=km,
            duration_min=dur,
            hours=body.hours,
            days=body.days,
            time_str=body.time,
            vehicle_category=body.vehicle_category,
            state=state,
        )

    # ---------------------------------------------------------------- passenger create request
    @r.post("/smart-fare/requests")
    async def create_fare_request(body: SmartRequestCreateIn, user: dict = Depends(get_user)):
        await expire_smart_fare_records(db)
        cfg = await get_active_pricing(db)
        if not cfg.get("enabled", True):
            raise HTTPException(503, "Smart Fare System is currently disabled")
        state = body.pickup.state or body.destination.state or ""
        if state and state in (cfg["general"].get("disabled_regions") or []):
            raise HTTPException(403, f"Smart Fare negotiation is not permitted in {state}")

        dt = datetime.strptime(f"{body.date} {body.time}", "%Y-%m-%d %H:%M").replace(tzinfo=IST)
        if dt.astimezone(timezone.utc) <= _now():
            raise HTTPException(400, "Journey start time must be in the future")

        if body.service == "rent" and body.hours > int(cfg["rent_driver"].get("max_single_day_hours", 16)):
            raise HTTPException(400, f"Single-day driver shift cannot exceed {cfg['rent_driver']['max_single_day_hours']} hours. Choose Multi-day instead.")

        if body.service_type == "round_trip":
            if not (body.return_date and body.return_time):
                raise HTTPException(400, "Choose return date and time for a round trip")
            back = datetime.strptime(f"{body.return_date} {body.return_time}", "%Y-%m-%d %H:%M").replace(tzinfo=IST)
            if back <= dt:
                raise HTTPException(400, "Return time must be after departure time")

        max_active = int(cfg["general"].get("max_active_requests_per_user", 3))
        active_cnt = await db.fare_requests.count_documents({"passenger_id": user["user_id"], "status": "open"})
        if active_cnt >= max_active:
            raise HTTPException(429, f"You can have at most {max_active} active fare requests at a time")

        if await db.fare_requests.find_one({"passenger_id": user["user_id"], "date": body.date, "time": body.time, "status": "open"}):
            raise HTTPException(409, "You already have an open fare request for this date and time")

        # Authoritative backend fare calculation & offer bounds check
        km, dur = await _route_metrics(body.pickup, body.destination)
        est = calculate_recommended_fare(
            cfg=cfg,
            service=body.service,
            service_type=body.service_type,
            distance_km=km,
            duration_min=dur,
            hours=body.hours,
            days=body.days,
            time_str=body.time,
            vehicle_category=body.vehicle_category,
            state=state,
        )
        if body.passenger_offer < est["min_offer"] or body.passenger_offer > est["max_offer"]:
            raise HTTPException(400, f"Your offered fare must be between ₹{est['min_offer']} and ₹{est['max_offer']}")

        # Match eligible verified local drivers using existing taluk matching
        sd = await subdistrict_doc(body.subdistrict_code)
        psd = await subdistrict_doc(body.pickup_subdistrict_code) if body.pickup_subdistrict_code else None
        shape = request_shape(body.service, body.service_type, body.date, body.time, body.hours, body.days, body.vehicle_category if body.service == "book" else "", body.passengers)
        shape.update(dest_code=sd["code"], pickup_code=psd["code"] if psd else None, pickup_geo={"lat": body.pickup.lat, "lng": body.pickup.lng})

        drivers = await eligible_local_drivers(trip_area([sd["code"], psd["code"] if psd else None]), shape, user["user_id"])
        if body.include_nearby:
            more = await eligible_local_drivers(await nearby_area(sd, psd["code"] if psd else None, body.service_type == "outstation"), shape, user["user_id"])
            seen = {p["user_id"] for p in drivers}
            drivers.extend([p for p in more if p["user_id"] not in seen])

        eligible_ids = [p["user_id"] for p in drivers]
        driver_vehicles = {p["user_id"]: p.get("match_vehicle") for p in drivers}
        driver_km = {p["user_id"]: p.get("km_to_pickup") for p in drivers}

        ts = _now()
        exp_mins = int(cfg["general"].get("request_expiry_minutes", 45))
        rid = "SFR-" + secrets.token_hex(4).upper()
        doc = {
            "request_id": rid,
            "passenger_id": user["user_id"],
            "service": body.service,
            "service_type": body.service_type,
            "pickup": body.pickup.model_dump(),
            "destination": body.destination.model_dump(),
            "pickup_address": body.pickup_address.strip() or body.pickup.name,
            "drop_address": body.drop_address.strip() or body.destination.name,
            "dest_taluk": taluk_snap(sd),
            "pickup_taluk": taluk_snap(psd) if psd else None,
            "date": body.date,
            "time": body.time,
            "hours": body.hours,
            "days": body.days,
            "return_date": body.return_date,
            "return_time": body.return_time,
            "vehicle_category": body.vehicle_category.lower() if body.service == "book" else "",
            "vehicle_desc": body.vehicle_desc.strip(),
            "passengers": body.passengers,
            "instructions": body.instructions.strip(),
            "distance_km": est["distance_km"],
            "duration_min": est["duration_min"],
            "pricing_version": est["pricing_version"],
            "recommended_fare_paise": est["recommended_fare_paise"],
            "recommended_fare": est["recommended_fare"],
            "min_offer": est["min_offer"],
            "max_offer": est["max_offer"],
            "fare_increment": est["increment"],
            "fare_breakdown": est["breakdown"],
            "passenger_offer_paise": _rs_to_paise(body.passenger_offer),
            "passenger_offer": body.passenger_offer,
            "final_fare_paise": None,
            "final_fare": None,
            "offer_version": 1,
            "eligible_driver_ids": eligible_ids,
            "driver_vehicles": driver_vehicles,
            "driver_km": driver_km,
            "declined_driver_ids": [],
            "status": "open",
            "booking_id": None,
            "confirmed_driver_id": None,
            "starts_at": dt.astimezone(timezone.utc),
            "expires_at": ts + timedelta(minutes=exp_mins),
            "created_at": ts,
            "updated_at": ts,
        }
        await db.fare_requests.insert_one(doc)
        await _log_history(rid, user["user_id"], "request.created", {"passenger_offer": body.passenger_offer, "recommended_fare": est["recommended_fare"], "eligible_drivers": len(eligible_ids)})

        for drv_id in eligible_ids:
            await notify_fn(
                drv_id,
                "smart_fare_request",
                {
                    "request_id": rid,
                    "service": body.service,
                    "pickup": body.pickup.name,
                    "destination": body.destination.name,
                    "date": body.date,
                    "time": body.time,
                    "passenger_offer": body.passenger_offer,
                    "recommended_fare": est["recommended_fare"],
                },
                rid,
            )

        out = await db.fare_requests.find_one({"request_id": rid}, {"_id": 0, "driver_vehicles": 0, "driver_km": 0})
        out["eligible_count"] = len(eligible_ids)
        return out

    # ---------------------------------------------------------------- passenger view & manage
    @r.get("/smart-fare/requests/mine")
    async def my_fare_requests(user: dict = Depends(get_user)):
        await expire_smart_fare_records(db)
        rows = await db.fare_requests.find({"passenger_id": user["user_id"]}, {"_id": 0, "driver_vehicles": 0, "driver_km": 0}).sort("created_at", -1).limit(50).to_list(50)
        for row in rows:
            row["offer_count"] = await db.driver_fare_offers.count_documents(
                {"request_id": row["request_id"], "offer_version": row["offer_version"], "status": "active"}
            )
        return rows

    @r.get("/smart-fare/requests/{rid}")
    async def get_fare_request(rid: str, sort: Literal["lowest_fare", "highest_rating", "experience"] = "lowest_fare", user: dict = Depends(get_user)):
        await expire_smart_fare_records(db)
        req = await db.fare_requests.find_one({"request_id": rid}, {"_id": 0})
        if not req:
            raise HTTPException(404, "Fare request not found")
        if req["passenger_id"] != user["user_id"] and user.get("role") != "admin":
            raise HTTPException(403, "Not authorized to view this fare request")

        offers = await db.driver_fare_offers.find(
            {"request_id": rid, "offer_version": req["offer_version"], "status": "active"},
            {"_id": 0},
        ).to_list(50)

        dids = list({o["driver_id"] for o in offers})
        users_map = {
            u["user_id"]: u
            for u in await db.users.find(
                {"user_id": {"$in": dids}},
                {"_id": 0, "user_id": 1, "name": 1, "picture": 1, "rating_avg": 1, "rating_count": 1, "driver_status": 1},
            ).to_list(len(dids) or 1)
        }
        pros_map = {
            p["user_id"]: p
            for p in await db.pro_drivers.find(
                {"user_id": {"$in": dids}},
                {"_id": 0, "user_id": 1, "experience_years": 1, "status": 1, "home": 1},
            ).to_list(len(dids) or 1)
        }
        for o in offers:
            u = users_map.get(o["driver_id"], {})
            p = pros_map.get(o["driver_id"], {})
            completed = await db.hires.count_documents({"driver_id": o["driver_id"], "status": "completed"})
            o["driver"] = {
                "user_id": o["driver_id"],
                "name": u.get("name", "Driver"),
                "picture": u.get("picture"),
                "verified": p.get("status") == "approved" or u.get("driver_status") == "approved",
                "rating_avg": round(float(u.get("rating_avg") or 0), 1),
                "rating_count": int(u.get("rating_count") or 0),
                "completed_trips": completed,
                "experience_years": int(p.get("experience_years") or 0),
                "km_to_pickup": (req.get("driver_km") or {}).get(o["driver_id"]),
            }

        if sort == "highest_rating":
            offers.sort(key=lambda x: (-x["driver"]["rating_avg"], x["driver_fare"]))
        elif sort == "experience":
            offers.sort(key=lambda x: (-x["driver"]["experience_years"], -x["driver"]["completed_trips"], x["driver_fare"]))
        else:
            offers.sort(key=lambda x: (x["driver_fare"], -x["driver"]["rating_avg"]))

        clean_req = {k: v for k, v in req.items() if k not in ("driver_vehicles", "driver_km")}
        return {"request": clean_req, "offers": offers}

    @r.put("/smart-fare/requests/{rid}/price")
    async def revise_passenger_price(rid: str, body: RevisePriceIn, user: dict = Depends(get_user)):
        await expire_smart_fare_records(db)
        req = await db.fare_requests.find_one({"request_id": rid}, {"_id": 0})
        if not req or req["passenger_id"] != user["user_id"]:
            raise HTTPException(404, "Fare request not found")
        if req["status"] != "open":
            raise HTTPException(400, "Only open fare requests can be revised")
        if body.passenger_offer < req["min_offer"] or body.passenger_offer > req["max_offer"]:
            raise HTTPException(400, f"Fare must be between ₹{req['min_offer']} and ₹{req['max_offer']}")

        new_ver = int(req.get("offer_version", 1)) + 1
        ts = _now()
        await db.fare_requests.update_one(
            {"request_id": rid, "status": "open"},
            {
                "$set": {
                    "passenger_offer": body.passenger_offer,
                    "passenger_offer_paise": _rs_to_paise(body.passenger_offer),
                    "offer_version": new_ver,
                    "updated_at": ts,
                }
            },
        )
        # Invalidate all previous offers so outdated offers cannot be accepted
        await db.driver_fare_offers.update_many(
            {"request_id": rid, "status": "active", "offer_version": {"$lt": new_ver}},
            {"$set": {"status": "superseded", "updated_at": ts}},
        )
        await _log_history(rid, user["user_id"], "passenger.revised_price", {"old_offer": req["passenger_offer"], "new_offer": body.passenger_offer, "offer_version": new_ver})

        for drv_id in req.get("eligible_driver_ids") or []:
            if drv_id not in (req.get("declined_driver_ids") or []):
                await notify_fn(
                    drv_id,
                    "smart_fare_revised",
                    {"request_id": rid, "pickup": req["pickup"]["name"], "destination": req["destination"]["name"], "passenger_offer": body.passenger_offer},
                    rid,
                )

        return {"ok": True, "passenger_offer": body.passenger_offer, "offer_version": new_ver}

    @r.post("/smart-fare/requests/{rid}/cancel")
    async def cancel_fare_request(rid: str, user: dict = Depends(get_user)):
        req = await db.fare_requests.find_one({"request_id": rid}, {"_id": 0})
        if not req or req["passenger_id"] != user["user_id"]:
            raise HTTPException(404, "Fare request not found")
        if req["status"] != "open":
            raise HTTPException(400, "Only open requests can be cancelled")
        ts = _now()
        await db.fare_requests.update_one({"request_id": rid}, {"$set": {"status": "cancelled", "updated_at": ts}})
        active_offers = await db.driver_fare_offers.find({"request_id": rid, "status": "active"}, {"_id": 0, "driver_id": 1}).to_list(50)
        await db.driver_fare_offers.update_many({"request_id": rid, "status": "active"}, {"$set": {"status": "closed", "updated_at": ts}})
        await _log_history(rid, user["user_id"], "request.cancelled", {})
        for o in active_offers:
            await notify_fn(o["driver_id"], "smart_fare_cancelled", {"request_id": rid, "pickup": req["pickup"]["name"], "destination": req["destination"]["name"]}, rid)
        return {"ok": True, "status": "cancelled"}

    # ---------------------------------------------------------------- driver inbox & offer endpoints
    @r.get("/smart-fare/driver/inbox")
    async def driver_fare_inbox(user: dict = Depends(get_user)):
        """Eligible verified local drivers see open Smart Fare requests dispatched to them (never competing drivers' offers)."""
        await expire_smart_fare_records(db)
        uid = user["user_id"]
        reqs = await db.fare_requests.find(
            {"eligible_driver_ids": uid, "declined_driver_ids": {"$ne": uid}, "status": "open"},
            {"_id": 0, "eligible_driver_ids": 0, "declined_driver_ids": 0},
        ).sort("created_at", -1).limit(50).to_list(50)

        out = []
        for req in reqs:
            my_offer = await db.driver_fare_offers.find_one(
                {"request_id": req["request_id"], "driver_id": uid, "offer_version": req["offer_version"], "status": "active"},
                {"_id": 0},
            )
            item = {k: v for k, v in req.items() if k not in ("driver_vehicles", "driver_km")}
            item["my_offer"] = my_offer
            item["my_vehicle"] = (req.get("driver_vehicles") or {}).get(uid)
            item["km_to_pickup"] = (req.get("driver_km") or {}).get(uid)
            item["inclusions_options"] = BOOK_INCLUSION_OPTIONS if req["service"] == "book" else RENT_INCLUSION_OPTIONS
            out.append(item)
        return out

    @r.post("/smart-fare/requests/{rid}/offer")
    async def submit_driver_offer(rid: str, body: DriverOfferIn, user: dict = Depends(get_user)):
        await expire_smart_fare_records(db)
        uid = user["user_id"]
        req = await db.fare_requests.find_one({"request_id": rid}, {"_id": 0})
        if not req:
            raise HTTPException(404, "Fare request not found")
        if req["status"] != "open":
            raise HTTPException(400, "This fare request is no longer open")
        if uid not in (req.get("eligible_driver_ids") or []):
            raise HTTPException(403, "You are not eligible to submit an offer for this request")
        pro = await db.pro_drivers.find_one({"user_id": uid, "status": "approved", "suspended": {"$ne": True}}, {"_id": 0})
        if not pro:
            raise HTTPException(403, "Only verified local drivers can submit offers")

        fare_rs = req["passenger_offer"] if body.accept_passenger_fare else (body.driver_fare or 0)
        if fare_rs < 50:
            raise HTTPException(400, "Enter a valid fare amount (at least ₹50)")
        cfg = await get_active_pricing(db)
        exp_mins = int(cfg["general"].get("offer_expiry_minutes", 30))
        ts = _now()
        oid = "SFO-" + secrets.token_hex(4).upper()
        default_incls = (["Vehicle and driver", "Driver allowance"] if req["service"] == "book" else ["Driver service charges"])
        inclusions = body.inclusions if body.inclusions else default_incls

        offer_doc = {
            "offer_id": oid,
            "request_id": rid,
            "driver_id": uid,
            "offer_version": req["offer_version"],
            "accepted_passenger_fare": body.accept_passenger_fare or (fare_rs == req["passenger_offer"]),
            "driver_fare_paise": _rs_to_paise(fare_rs),
            "driver_fare": fare_rs,
            "inclusions": inclusions,
            "exclusions": body.exclusions,
            "note": body.note.strip(),
            "vehicle": (req.get("driver_vehicles") or {}).get(uid),
            "status": "active",
            "expires_at": ts + timedelta(minutes=exp_mins),
            "created_at": ts,
            "updated_at": ts,
        }
        # Upsert for current offer_version so a driver can't create duplicate active offers
        existing = await db.driver_fare_offers.find_one({"request_id": rid, "driver_id": uid, "offer_version": req["offer_version"]})
        if existing:
            oid = existing["offer_id"]
            await db.driver_fare_offers.update_one(
                {"offer_id": oid},
                {"$set": {k: v for k, v in offer_doc.items() if k not in ("offer_id", "created_at")}},
            )
            offer_doc["offer_id"] = oid
        else:
            await db.driver_fare_offers.insert_one(offer_doc)

        await _log_history(rid, uid, "driver.offer_submitted", {"offer_id": oid, "driver_fare": fare_rs, "accepted_passenger_fare": offer_doc["accepted_passenger_fare"], "offer_version": req["offer_version"]})
        await notify_fn(
            req["passenger_id"],
            "smart_fare_offer",
            {
                "request_id": rid,
                "offer_id": oid,
                "driver_name": user.get("name", "Driver"),
                "driver_fare": fare_rs,
                "accepted_passenger_fare": offer_doc["accepted_passenger_fare"],
                "pickup": req["pickup"]["name"],
                "destination": req["destination"]["name"],
            },
            rid,
        )
        offer_doc.pop("_id", None)
        return offer_doc

    @r.put("/smart-fare/offers/{oid}")
    async def revise_driver_offer(oid: str, body: DriverOfferIn, user: dict = Depends(get_user)):
        await expire_smart_fare_records(db)
        offer = await db.driver_fare_offers.find_one({"offer_id": oid, "driver_id": user["user_id"]}, {"_id": 0})
        if not offer or offer["status"] != "active":
            raise HTTPException(404, "Active offer not found")
        req = await db.fare_requests.find_one({"request_id": offer["request_id"]}, {"_id": 0})
        if not req or req["status"] != "open":
            raise HTTPException(400, "Fare request is no longer open")
        fare_rs = req["passenger_offer"] if body.accept_passenger_fare else (body.driver_fare or offer["driver_fare"])
        ts = _now()
        await db.driver_fare_offers.update_one(
            {"offer_id": oid},
            {"$set": {
                "driver_fare": fare_rs,
                "driver_fare_paise": _rs_to_paise(fare_rs),
                "accepted_passenger_fare": body.accept_passenger_fare or (fare_rs == req["passenger_offer"]),
                "inclusions": body.inclusions or offer["inclusions"],
                "exclusions": body.exclusions,
                "note": body.note.strip(),
                "updated_at": ts,
            }},
        )
        await _log_history(req["request_id"], user["user_id"], "driver.offer_revised", {"offer_id": oid, "driver_fare": fare_rs})
        await notify_fn(req["passenger_id"], "smart_fare_offer", {"request_id": req["request_id"], "offer_id": oid, "driver_name": user.get("name", "Driver"), "driver_fare": fare_rs, "pickup": req["pickup"]["name"], "destination": req["destination"]["name"]}, req["request_id"])
        return await db.driver_fare_offers.find_one({"offer_id": oid}, {"_id": 0})

    @r.post("/smart-fare/offers/{oid}/withdraw")
    async def withdraw_driver_offer(oid: str, user: dict = Depends(get_user)):
        offer = await db.driver_fare_offers.find_one({"offer_id": oid, "driver_id": user["user_id"]}, {"_id": 0})
        if not offer or offer["status"] != "active":
            raise HTTPException(404, "Active offer not found")
        await db.driver_fare_offers.update_one({"offer_id": oid}, {"$set": {"status": "withdrawn", "updated_at": _now()}})
        req = await db.fare_requests.find_one({"request_id": offer["request_id"]}, {"_id": 0})
        await _log_history(offer["request_id"], user["user_id"], "driver.offer_withdrawn", {"offer_id": oid})
        if req:
            await notify_fn(req["passenger_id"], "smart_fare_withdrawn", {"request_id": req["request_id"], "driver_name": user.get("name", "Driver")}, req["request_id"])
        return {"ok": True, "status": "withdrawn"}

    @r.post("/smart-fare/requests/{rid}/decline")
    async def decline_fare_request(rid: str, user: dict = Depends(get_user)):
        req = await db.fare_requests.find_one({"request_id": rid}, {"_id": 0})
        if not req or user["user_id"] not in (req.get("eligible_driver_ids") or []):
            raise HTTPException(404, "Fare request not found")
        await db.fare_requests.update_one({"request_id": rid}, {"$addToSet": {"declined_driver_ids": user["user_id"]}})
        await _log_history(rid, user["user_id"], "driver.declined", {})
        return {"ok": True}

    # ---------------------------------------------------------------- atomic booking confirmation
    @r.post("/smart-fare/requests/{rid}/confirm")
    async def confirm_driver_offer(rid: str, body: ConfirmOfferIn, user: dict = Depends(get_user)):
        await expire_smart_fare_records(db)
        req = await db.fare_requests.find_one({"request_id": rid}, {"_id": 0})
        if not req or req["passenger_id"] != user["user_id"]:
            raise HTTPException(404, "Fare request not found")
        if req["status"] != "open":
            raise HTTPException(409, "This fare request is already closed or confirmed")

        offer = await db.driver_fare_offers.find_one({"offer_id": body.offer_id, "request_id": rid}, {"_id": 0})
        if not offer:
            raise HTTPException(404, "Driver offer not found")
        if offer["offer_version"] != req["offer_version"]:
            raise HTTPException(409, "This offer is outdated because the fare was revised. Please pick a current offer.")
        if offer["status"] != "active":
            raise HTTPException(409, "This driver offer is no longer active")
        exp = offer["expires_at"].replace(tzinfo=timezone.utc) if offer["expires_at"].tzinfo is None else offer["expires_at"]
        if exp <= _now():
            await db.driver_fare_offers.update_one({"offer_id": offer["offer_id"]}, {"$set": {"status": "expired"}})
            raise HTTPException(409, "This driver offer has expired")

        # Re-validate driver verification & availability (no overlapping confirmed hire booking)
        drv_id = offer["driver_id"]
        pro = await db.pro_drivers.find_one({"user_id": drv_id, "status": "approved", "suspended": {"$ne": True}}, {"_id": 0})
        if not pro:
            raise HTTPException(409, "Selected driver is no longer available")
        starts_at = req["starts_at"].replace(tzinfo=timezone.utc) if req["starts_at"].tzinfo is None else req["starts_at"]
        ends_at = starts_at + timedelta(hours=max(1, int(req.get("hours") or 4)))
        conflict = await db.hires.find_one({
            "driver_id": drv_id,
            "status": {"$in": ["confirmed", "started"]},
            "starts_at": {"$lt": ends_at},
            "ends_at": {"$gt": starts_at},
        })
        if conflict:
            raise HTTPException(409, "This driver now has a conflicting booking at the same time")

        cfg = await get_active_pricing(db)
        comm_pct = float(cfg["general"].get("commission_pct", 10.0))
        final_paise = offer["driver_fare_paise"]
        final_rs = offer["driver_fare"]
        comm_paise = int(round(final_paise * comm_pct / 100.0))
        net_paise = final_paise - comm_paise
        bid = "HIR-" + secrets.token_hex(4).upper()
        ts = _now()

        # ATOMIC LOCK on fare_requests to prevent concurrent duplicate confirmations
        locked = await db.fare_requests.find_one_and_update(
            {"request_id": rid, "status": "open", "offer_version": offer["offer_version"]},
            {
                "$set": {
                    "status": "confirmed",
                    "booking_id": bid,
                    "confirmed_driver_id": drv_id,
                    "confirmed_offer_id": offer["offer_id"],
                    "final_fare_paise": final_paise,
                    "final_fare": final_rs,
                    "commission_pct": comm_pct,
                    "commission_paise": comm_paise,
                    "commission_rs": _paise_to_rs(comm_paise),
                    "net_driver_paise": net_paise,
                    "net_driver_rs": _paise_to_rs(net_paise),
                    "updated_at": ts,
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        if not locked:
            raise HTTPException(409, "This request was just confirmed or updated. Please refresh.")

        # Mark accepted offer & close all other offers
        await db.driver_fare_offers.update_one({"offer_id": offer["offer_id"]}, {"$set": {"status": "accepted", "updated_at": ts}})
        await db.driver_fare_offers.update_many(
            {"request_id": rid, "offer_id": {"$ne": offer["offer_id"]}, "status": "active"},
            {"$set": {"status": "closed", "updated_at": ts}},
        )

        # Create real booking in `hires` collection (reuses existing chat, tracking, contact reveal & earnings!)
        hire_doc = {
            "booking_id": bid,
            "request_id": rid,
            "smart_fare": True,
            "service": req["service"],
            "service_type": req["service_type"],
            "driver_id": drv_id,
            "passenger_id": user["user_id"],
            "city": req["pickup"],
            "pickup": req["pickup_address"],
            "destination": req["drop_address"],
            "route": f"{req['pickup']['name']} → {req['destination']['name']}",
            "date": req["date"],
            "time": req["time"],
            "hours": req["hours"],
            "days": req["days"],
            "return_date": req.get("return_date"),
            "return_time": req.get("return_time"),
            "passengers": req["passengers"],
            "vehicle_type": req.get("vehicle_category") or "",
            "vehicle_desc": req.get("vehicle_desc") or "",
            "vehicle": offer.get("vehicle"),
            "notes": req.get("instructions") or "",
            "service_fee": final_rs,
            "final_fare_paise": final_paise,
            "recommended_fare": req["recommended_fare"],
            "passenger_offer": req["passenger_offer"],
            "driver_offer": final_rs,
            "fare_locked": True,
            "inclusions": offer.get("inclusions") or [],
            "exclusions": offer.get("exclusions") or [],
            "platform_commission": _paise_to_rs(comm_paise),
            "platform_commission_pct": comm_pct,
            "net_driver_earnings": _paise_to_rs(net_paise),
            "commission_status": "recorded_unsettled",
            "payment_status": "unpaid",
            "status": "confirmed",
            "starts_at": starts_at,
            "ends_at": ends_at,
            "created_at": ts,
        }
        await db.hires.insert_one(hire_doc)
        try:
            await ledger_fn(drv_id, hire_doc, "expected", _paise_to_rs(net_paise))
        except Exception as exc:
            logger.debug("ledger hook skipped: %s", exc)

        await _log_history(rid, user["user_id"], "booking.confirmed", {"booking_id": bid, "offer_id": offer["offer_id"], "driver_id": drv_id, "final_fare": final_rs, "commission": _paise_to_rs(comm_paise)})
        await audit_fn(user["user_id"], "smart_fare.confirm", bid, {"request_id": rid, "final_fare": final_rs})
        await notify_fn(user["user_id"], "booking_confirmed", {"route": hire_doc["route"], "fare": final_rs}, bid)
        await notify_fn(drv_id, "smart_fare_accepted", {"route": hire_doc["route"], "fare": final_rs, "booking_id": bid}, bid)

        hire_doc.pop("_id", None)
        return hire_doc

    # ---------------------------------------------------------------- admin pricing management
    @r.get("/admin/smart-fare/pricing")
    async def admin_get_pricing(_: dict = Depends(get_admin)):
        cfg = await get_active_pricing(db)
        history = await db.pricing_configurations.find({}, {"_id": 0, "version": 1, "enabled": 1, "updated_by": 1, "updated_at": 1}).sort("version", DESCENDING).limit(10).to_list(10)
        return {"config": cfg, "history": history}

    @r.put("/admin/smart-fare/pricing")
    async def admin_update_pricing(body: AdminPricingUpdateIn, admin: dict = Depends(get_admin)):
        cur = await get_active_pricing(db)
        new_ver = int(cur.get("version", 1)) + 1
        new_cfg = {
            "version": new_ver,
            "active": True,
            "enabled": cur["enabled"] if body.enabled is None else body.enabled,
            "book_car": {
                **cur["book_car"],
                **(body.book_car or {}),
                "rate_per_km": {**cur["book_car"]["rate_per_km"], **((body.book_car or {}).get("rate_per_km") or {})},
            },
            "rent_driver": {**cur["rent_driver"], **(body.rent_driver or {})},
            "general": {**cur["general"], **(body.general or {})},
            "state_overrides": cur["state_overrides"] if body.state_overrides is None else body.state_overrides,
            "updated_by": admin["user_id"],
            "updated_at": _now(),
        }
        await db.pricing_configurations.update_many({"active": True}, {"$set": {"active": False}})
        await db.pricing_configurations.insert_one({**new_cfg})
        await audit_fn(admin["user_id"], "smart_fare.pricing_update", f"v{new_ver}", {"enabled": new_cfg["enabled"]})
        return {"config": new_cfg}

    # ---------------------------------------------------------------- admin smart fare monitoring
    @r.get("/admin/smart-fare/requests")
    async def admin_smart_fare_requests(status: str = "all", q: str = "", _: dict = Depends(get_admin)):
        await expire_smart_fare_records(db)
        all_reqs = await db.fare_requests.find({}, {"_id": 0, "driver_vehicles": 0, "driver_km": 0}).sort("created_at", DESCENDING).to_list(2000)
        all_offers = await db.driver_fare_offers.find({}, {"_id": 0}).to_list(5000)

        offers_by_req: dict[str, list] = {}
        for o in all_offers:
            offers_by_req.setdefault(o["request_id"], []).append(o)

        counts = {"total": len(all_reqs), "open": 0, "awaiting_offers": 0, "confirmed": 0, "cancelled": 0, "expired": 0}
        rec_sum = pax_sum = drv_sum = final_sum = comm_sum = 0
        final_cnt = 0
        route_map: dict[str, int] = {}
        taluk_map: dict[str, int] = {}

        for req in all_reqs:
            st = req.get("status", "open")
            if st in counts:
                counts[st] += 1
            req_offers = [o for o in offers_by_req.get(req["request_id"], []) if o["status"] == "active"]
            if st == "open" and not req_offers:
                counts["awaiting_offers"] += 1
            rec_sum += int(req.get("recommended_fare") or 0)
            pax_sum += int(req.get("passenger_offer") or 0)
            if req.get("final_fare"):
                final_sum += int(req["final_fare"])
                final_cnt += 1
            if req.get("commission_rs"):
                comm_sum += int(req["commission_rs"])
            rk = f"{req['pickup']['name']} → {req['destination']['name']}"
            route_map[rk] = route_map.get(rk, 0) + 1
            tk = f"{(req.get('dest_taluk') or {}).get('name', req['destination']['name'])}, {(req.get('dest_taluk') or {}).get('state_name', '')}".strip(", ")
            taluk_map[tk] = taluk_map.get(tk, 0) + 1

        for o in all_offers:
            drv_sum += int(o.get("driver_fare") or 0)

        n = len(all_reqs) or 1
        filtered = all_reqs
        if status != "all":
            filtered = [x for x in filtered if x.get("status") == status]
        if q.strip():
            ql = q.strip().lower()
            filtered = [x for x in filtered if ql in x["request_id"].lower() or ql in x["pickup"]["name"].lower() or ql in x["destination"]["name"].lower()]

        items = [
            {
                "request_id": x["request_id"],
                "service": x["service"],
                "service_type": x["service_type"],
                "route": f"{x['pickup']['name']} → {x['destination']['name']}",
                "date": x["date"],
                "time": x["time"],
                "vehicle_category": x.get("vehicle_category") or "",
                "recommended_fare": x["recommended_fare"],
                "passenger_offer": x["passenger_offer"],
                "final_fare": x.get("final_fare"),
                "offer_count": len(offers_by_req.get(x["request_id"], [])),
                "status": x["status"],
                "booking_id": x.get("booking_id"),
                "created_at": x["created_at"],
            }
            for x in filtered[:100]
        ]

        return {
            "summary": {
                **counts,
                "total_offers": len(all_offers),
                "avg_recommended_fare": round(rec_sum / n) if all_reqs else 0,
                "avg_passenger_offer": round(pax_sum / n) if all_reqs else 0,
                "avg_driver_quote": round(drv_sum / len(all_offers)) if all_offers else 0,
                "avg_final_fare": round(final_sum / final_cnt) if final_cnt else 0,
                "conversion_rate": round((counts["confirmed"] / len(all_reqs)) * 100, 1) if all_reqs else 0.0,
                "recorded_commission": comm_sum,
            },
            "top_routes": [{"route": k, "count": v} for k, v in sorted(route_map.items(), key=lambda kv: (-kv[1], kv[0]))[:10]],
            "taluk_demand": [{"area": k, "count": v} for k, v in sorted(taluk_map.items(), key=lambda kv: (-kv[1], kv[0]))[:10]],
            "requests": items,
        }

    return r
