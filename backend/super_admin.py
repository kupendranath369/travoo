"""Production Super Admin API module for Travoo.

Covers:
- RBAC (6 staff roles) & Staff Management (Super Admin only)
- Admin MFA (Email 6-digit OTP challenge)
- Overview KPIs & Daily/Weekly/Monthly/Yearly time-series
- User Management (search, suspend/block/reactivate, deletion requests)
- Manual Driver Verification expiry monitoring
- Unified Rides & Bookings management + dispute notes
- City & Taluk geographic service management + demand/supply insights
- Live Trip & Safety / SOS escalation center
- Revenue & Finance ledger (Estimated vs Confirmed vs Collected, Expenses, P&L, CSV export)
- Customer Support Ticket lifecycle (categories, priority, assignment, internal notes)
- Remote Application Configuration (public + admin)
"""

from __future__ import annotations

import csv
import io
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, EmailStr, Field

IST = timezone(timedelta(hours=5, minutes=30))


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _nid(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


# ---------------------------------------------------------------------------
# Role-Based Access Control (Section 15)
# ---------------------------------------------------------------------------
ADMIN_ROLES: dict[str, dict[str, Any]] = {
    "super_admin": {
        "label": "Super Admin",
        "permissions": ["*"],
    },
    "operations_manager": {
        "label": "Operations Manager",
        "permissions": ["overview", "users", "bookings", "regions", "fares", "safety", "remote_config", "audit"],
    },
    "driver_verification_officer": {
        "label": "Driver Verification Officer",
        "permissions": ["overview", "drivers", "users"],
    },
    "customer_support_officer": {
        "label": "Customer Support Officer",
        "permissions": ["overview", "users", "bookings", "tickets", "safety"],
    },
    "finance_admin": {
        "label": "Finance Administrator",
        "permissions": ["overview", "finance", "bookings", "fares"],
    },
    "technical_admin": {
        "label": "Technical Administrator",
        "permissions": ["overview", "system_health", "remote_config", "audit"],
    },
}

DEFAULT_REMOTE_CONFIG: dict[str, Any] = {
    "maintenance_mode": False,
    "maintenance_message": "Travoo is undergoing scheduled maintenance. Existing confirmed bookings remain accessible.",
    "allow_existing_bookings_during_maintenance": True,
    "services": {
        "find_a_ride": True,
        "offer_a_ride": True,
        "request_a_ride": True,
        "rent_a_driver": True,
        "book_a_car": True,
    },
    "platform_commission_pct": 10.0,
    "min_supported_version_android": "1.0.0",
    "min_supported_version_ios": "1.0.0",
    "update_announcement": "",
    "force_update": False,
    "registration": {
        "allow_passenger_signup": True,
        "allow_driver_signup": True,
    },
    "promo_banners": [],
    "feature_flags": {
        "smart_fare_enabled": True,
        "request_a_ride_enabled": True,
        "sos_button_enabled": True,
        "live_tracking_enabled": True,
    },
}


def admin_permissions(admin_user: dict[str, Any]) -> list[str]:
    role_key = admin_user.get("admin_role") or "super_admin"
    meta = ADMIN_ROLES.get(role_key) or ADMIN_ROLES["super_admin"]
    return list(meta["permissions"])


def has_permission(admin_user: dict[str, Any], perm: str) -> bool:
    perms = admin_permissions(admin_user)
    return "*" in perms or perm in perms


def _range_start(rng: str) -> datetime:
    now = _now()
    if rng == "daily":
        return now - timedelta(days=1)
    if rng == "weekly":
        return now - timedelta(days=7)
    if rng == "yearly":
        return now - timedelta(days=365)
    return now - timedelta(days=30)  # monthly default


def _parse_dmy_date(s: Optional[str]):
    if not s or not re.fullmatch(r"\d{2}-\d{2}-\d{4}", s.strip()):
        return None
    try:
        return datetime.strptime(s.strip(), "%d-%m-%Y").date()
    except ValueError:
        return None


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------
class UserStatusIn(BaseModel):
    status: Literal["active", "suspended", "blocked"]
    reason: str = Field(default="", max_length=300)


class DeletionProcessIn(BaseModel):
    action: Literal["approve", "reject"]
    note: str = Field(default="", max_length=300)


class BookingNoteIn(BaseModel):
    note: str = Field(min_length=2, max_length=600)
    dispute_status: Optional[Literal["none", "investigating", "resolved"]] = None
    override_status: Optional[Literal["cancelled", "completed"]] = None


class RegionConfigIn(BaseModel):
    state_name: str = Field(default="", max_length=80)
    district_name: str = Field(default="", max_length=80)
    subdistrict_name: str = Field(default="", max_length=80)
    active: bool = True
    services: dict[str, bool] = Field(default_factory=lambda: {"carpool": True, "rent_driver": True, "book_car": True})
    fare_multiplier: float = Field(default=1.0, ge=0.5, le=3.0)
    min_recommended_fare: Optional[int] = Field(default=None, ge=0, le=50000)
    notes: str = Field(default="", max_length=300)


class SosCreateIn(BaseModel):
    trip_id: Optional[str] = Field(default=None, max_length=64)
    booking_id: Optional[str] = Field(default=None, max_length=64)
    category: Literal["sos", "passenger_safety", "driver_safety"] = "sos"
    severity: Literal["high", "critical", "medium"] = "critical"
    description: str = Field(min_length=2, max_length=1000)
    lat: Optional[float] = None
    lng: Optional[float] = None


class SosUpdateIn(BaseModel):
    status: Literal["open", "escalated", "resolved"]
    note: str = Field(default="", max_length=600)
    assigned_to: Optional[str] = Field(default=None, max_length=80)


class ExpenseIn(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    category: Literal["hosting", "maps_api", "sms_otp", "marketing", "staff", "support", "other"] = "other"
    amount: float = Field(gt=0, le=100000000)
    date: Optional[str] = Field(default=None, max_length=20)
    note: str = Field(default="", max_length=300)


class TicketUpdateIn(BaseModel):
    category: Optional[Literal["booking", "driver_complaint", "passenger_complaint", "fare_dispute", "cancellation", "payment", "technical", "safety"]] = None
    priority: Optional[Literal["low", "medium", "high", "critical"]] = None
    status: Optional[Literal["open", "in_progress", "resolved", "closed"]] = None
    assigned_to: Optional[str] = Field(default=None, max_length=80)
    internal_note: Optional[str] = Field(default=None, max_length=600)
    resolution: Optional[str] = Field(default=None, max_length=600)


class StaffCreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    admin_role: Literal[
        "super_admin",
        "operations_manager",
        "driver_verification_officer",
        "customer_support_officer",
        "finance_admin",
        "technical_admin",
    ]


class StaffUpdateIn(BaseModel):
    admin_role: Optional[Literal[
        "super_admin",
        "operations_manager",
        "driver_verification_officer",
        "customer_support_officer",
        "finance_admin",
        "technical_admin",
    ]] = None
    suspended: Optional[bool] = None
    mfa_enabled: Optional[bool] = None


class MfaToggleIn(BaseModel):
    enabled: bool


class MfaVerifyIn(BaseModel):
    challenge_token: str = Field(min_length=10, max_length=200)
    code: str = Field(pattern=r"^\d{6}$")


# ---------------------------------------------------------------------------
# Router Factory
# ---------------------------------------------------------------------------
def build_super_admin(
    *,
    db: Any,
    get_admin: Callable,
    get_admin_any: Callable,
    audit_fn: Callable,
    hash_pw_fn: Callable[[str], str],
    sha256_fn: Callable[[str], str],
    admin_out_fn: Callable,
    send_email_quietly_fn: Callable,
    client_ip_fn: Callable,
    admin_session_hours: int = 8,
    admin_remember_days: int = 7,
) -> tuple[APIRouter, Callable[[str], Any]]:
    router = APIRouter()

    def require_perm(perm: str):
        async def _dep(admin: dict = Depends(get_admin)) -> dict:
            if not has_permission(admin, perm):
                raise HTTPException(403, f"Insufficient permissions: '{perm}' access required.")
            return admin

        return _dep

    # -----------------------------------------------------------------------
    # 1. Admin MFA (Section 16)
    # -----------------------------------------------------------------------
    @router.post("/admin/auth/mfa/toggle")
    async def toggle_admin_mfa(body: MfaToggleIn, admin: dict = Depends(get_admin)):
        await db.users.update_one({"user_id": admin["user_id"]}, {"$set": {"mfa_enabled": body.enabled}})
        await audit_fn(admin["user_id"], "admin.mfa_toggled", admin["user_id"], {"enabled": body.enabled})
        return {"mfa_enabled": body.enabled}

    @router.post("/admin/auth/mfa/verify")
    async def verify_admin_mfa(body: MfaVerifyIn, request: Request):
        ch = await db.admin_mfa_codes.find_one({"challenge_hash": sha256_fn(body.challenge_token), "used_at": None})
        if not ch:
            raise HTTPException(400, "Invalid or expired MFA challenge. Please sign in again.")
        exp = ch["expires_at"]
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < _now():
            raise HTTPException(400, "MFA code has expired. Please sign in again.")
        if ch.get("attempts", 0) >= 5:
            raise HTTPException(429, "Too many invalid MFA attempts. Please sign in again.")
        if ch["code_hash"] != sha256_fn(body.code):
            await db.admin_mfa_codes.update_one({"_id": ch["_id"]}, {"$inc": {"attempts": 1}})
            raise HTTPException(401, "Incorrect 6-digit verification code.")
        await db.admin_mfa_codes.update_one({"_id": ch["_id"]}, {"$set": {"used_at": _now()}})
        user = await db.users.find_one({"user_id": ch["user_id"]})
        if not user or user.get("suspended") or user.get("role") != "admin":
            raise HTTPException(403, "Admin account unavailable.")
        raw = "adm_" + secrets.token_urlsafe(40)
        remember = bool(ch.get("remember"))
        sess_exp = _now() + (timedelta(days=admin_remember_days) if remember else timedelta(hours=admin_session_hours))
        ip = client_ip_fn(request)
        await db.admin_sessions.insert_one({
            "token_hash": sha256_fn(raw),
            "user_id": user["user_id"],
            "created_at": _now(),
            "expires_at": sess_exp,
            "remember": remember,
            "ip": ip,
            "user_agent": request.headers.get("user-agent", "")[:200],
        })
        await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"last_admin_login": _now()}})
        await audit_fn(user["user_id"], "admin.mfa_verified", user["user_id"], {"ip": ip})
        return {"token": raw, "expires_at": sess_exp, "admin": await admin_out_fn(user["user_id"])}

    # -----------------------------------------------------------------------
    # 2. Super Admin Overview KPIs & Charts (Section 3)
    # -----------------------------------------------------------------------
    @router.get("/admin/super/overview")
    async def super_overview(
        range: Literal["daily", "weekly", "monthly", "yearly"] = "monthly",
        admin: dict = Depends(require_perm("overview")),
    ):
        since = _range_start(range)
        today_str = datetime.now(IST).strftime("%Y-%m-%d")
        today_start = _now().replace(hour=0, minute=0, second=0, microsecond=0)

        total_users = await db.users.count_documents({"role": {"$ne": "admin"}})
        total_drivers = await db.users.count_documents({"role": {"$ne": "admin"}, "account_type": "driver"})
        total_passengers = max(0, total_users - total_drivers)
        verified_drivers = await db.users.count_documents({"driver_status": "approved"})
        pending_carpool = await db.users.count_documents({"driver_status": "under_review"})
        pending_pro = await db.pro_drivers.count_documents({"status": "under_review"})
        pending_verifications = pending_carpool + pending_pro

        todays_carpool = await db.bookings.count_documents({"created_at": {"$gte": today_start}})
        todays_hire = await db.hire_bookings.count_documents({"created_at": {"$gte": today_start}})
        todays_smart = await db.smart_fare_requests.count_documents({"created_at": {"$gte": today_start}})

        active_rides = (
            await db.trips.count_documents({"status": {"$in": ["active", "started", "scheduled"]}})
            + await db.hire_bookings.count_documents({"status": {"$in": ["confirmed", "in_progress", "en_route"]}})
        )
        completed_rides = (
            await db.trips.count_documents({"status": "completed"})
            + await db.hire_bookings.count_documents({"status": "completed"})
        )
        cancelled_rides = (
            await db.bookings.count_documents({"status": "cancelled"})
            + await db.hire_bookings.count_documents({"status": "cancelled"})
        )

        # Revenue & earnings in selected range
        cfg = await db.remote_config.find_one({"key": "global"}, {"_id": 0}) or DEFAULT_REMOTE_CONFIG
        comm_pct = float(cfg.get("platform_commission_pct", 10.0)) / 100.0

        carpool_b = await db.bookings.find(
            {"created_at": {"$gte": since}, "status": {"$in": ["confirmed", "completed"]}},
            {"_id": 0, "fare_total": 1, "created_at": 1},
        ).to_list(2000)
        hire_b = await db.hire_bookings.find(
            {"created_at": {"$gte": since}, "status": {"$in": ["confirmed", "completed", "in_progress"]}},
            {"_id": 0, "service_fee": 1, "agreed_fare": 1, "created_at": 1},
        ).to_list(2000)

        gross_carpool = sum(float(x.get("fare_total") or 0) for x in carpool_b)
        gross_hire = sum(float(x.get("agreed_fare") or x.get("service_fee") or 0) for x in hire_b)
        gross_total = round(gross_carpool + gross_hire, 2)
        platform_revenue = round(gross_total * comm_pct, 2)
        driver_earnings = round(gross_total - platform_revenue, 2)

        complaints = await db.tickets.count_documents({"status": {"$ne": "resolved"}})
        sos_open = await db.safety_incidents.count_documents({"status": {"$in": ["open", "escalated"]}})

        active_taluks = len(await db.pro_drivers.distinct("home.subdistrict_code", {"status": "approved"}))
        active_cities = len(await db.trips.distinct("origin.name"))

        # Build time-series buckets for interactive chart
        buckets: dict[str, dict[str, Any]] = {}
        for item, amt_key in [(x, "fare_total") for x in carpool_b] + [(x, "service_fee") for x in hire_b]:
            dt = item.get("created_at")
            if not isinstance(dt, datetime):
                continue
            label = dt.strftime("%Y-%m") if range == "yearly" else dt.strftime("%d %b")
            b = buckets.setdefault(label, {"label": label, "bookings": 0, "revenue": 0.0})
            b["bookings"] += 1
            b["revenue"] = round(b["revenue"] + float(item.get("agreed_fare") or item.get(amt_key) or 0) * comm_pct, 2)

        # Quick DB ping for overview health badge
        db_ok = True
        try:
            await db.command("ping")
        except Exception:
            db_ok = False

        return {
            "range": range,
            "today": today_str,
            "kpis": {
                "total_users": total_users,
                "total_passengers": total_passengers,
                "total_drivers": total_drivers,
                "verified_drivers": verified_drivers,
                "pending_driver_verifications": pending_verifications,
                "todays_bookings": todays_carpool + todays_hire + todays_smart,
                "active_rides": active_rides,
                "completed_rides": completed_rides,
                "cancelled_rides": cancelled_rides,
                "platform_revenue": platform_revenue,
                "driver_earnings": driver_earnings,
                "gross_volume": gross_total,
                "customer_complaints": complaints,
                "open_sos_alerts": sos_open,
                "active_cities_taluks": max(active_taluks, active_cities),
                "server_health": "healthy" if db_ok else "degraded",
                "db_health": "connected" if db_ok else "error",
            },
            "series": list(buckets.values())[-14:],
        }

    # -----------------------------------------------------------------------
    # 3. User Management & Account Deletion Requests (Section 4)
    # -----------------------------------------------------------------------
    @router.get("/admin/super/users")
    async def super_users(
        q: str = "",
        status: Literal["all", "active", "suspended", "blocked", "reported"] = "all",
        page: int = Query(default=1, ge=1),
        limit: int = Query(default=25, ge=5, le=100),
        admin: dict = Depends(require_perm("users")),
    ):
        filt: dict[str, Any] = {"role": {"$ne": "admin"}}
        if q.strip():
            rx = {"$regex": re.escape(q.strip()), "$options": "i"}
            filt["$or"] = [{"name": rx}, {"email": rx}, {"phone": rx}, {"user_id": rx}]
        if status == "suspended":
            filt["suspended"] = True
        elif status == "blocked":
            filt["blocked"] = True
        elif status == "active":
            filt["suspended"] = {"$ne": True}
            filt["blocked"] = {"$ne": True}
        elif status == "reported":
            reported_ids = await db.safety_incidents.distinct("reported_user_id")
            filt["user_id"] = {"$in": reported_ids}

        total = await db.users.count_documents(filt)
        items = (
            await db.users.find(filt, {"_id": 0, "password_hash": 0})
            .sort("created_at", -1)
            .skip((page - 1) * limit)
            .limit(limit)
            .to_list(limit)
        )
        return {"items": items, "total": total, "page": page, "limit": limit}

    @router.post("/admin/super/users/{uid}/status")
    async def set_user_status(uid: str, body: UserStatusIn, admin: dict = Depends(require_perm("users"))):
        u = await db.users.find_one({"user_id": uid, "role": {"$ne": "admin"}})
        if not u:
            raise HTTPException(404, "User not found")
        upd = {
            "suspended": body.status in ("suspended", "blocked"),
            "blocked": body.status == "blocked",
            "account_status": body.status,
            "status_reason": body.reason.strip(),
            "status_updated_at": _now(),
        }
        await db.users.update_one({"user_id": uid}, {"$set": upd})
        if body.status in ("suspended", "blocked"):
            await db.user_sessions.delete_many({"user_id": uid})
        await audit_fn(admin["user_id"], f"user.status_{body.status}", uid, {"reason": body.reason})
        return {"ok": True, "user_id": uid, "status": body.status}

    @router.get("/admin/super/deletion-requests")
    async def list_deletion_requests(admin: dict = Depends(require_perm("users"))):
        items = await db.deletion_requests.find({}, {"_id": 0}).sort("requested_at", -1).to_list(100)
        return {"items": items}

    @router.post("/admin/super/deletion-requests/{req_id}/process")
    async def process_deletion_request(req_id: str, body: DeletionProcessIn, admin: dict = Depends(require_perm("users"))):
        req = await db.deletion_requests.find_one({"request_id": req_id})
        if not req:
            raise HTTPException(404, "Deletion request not found")
        uid = req["user_id"]
        if body.action == "approve":
            await db.users.update_one(
                {"user_id": uid},
                {"$set": {
                    "name": "Deleted User",
                    "email": f"deleted_{uid}@travoo.invalid",
                    "phone": "",
                    "phone_e164": None,
                    "picture": None,
                    "suspended": True,
                    "blocked": True,
                    "deleted_at": _now(),
                }},
            )
            await db.user_sessions.delete_many({"user_id": uid})
        await db.deletion_requests.update_one(
            {"request_id": req_id},
            {"$set": {"status": "approved" if body.action == "approve" else "rejected", "processed_by": admin["user_id"], "processed_at": _now(), "note": body.note}},
        )
        await audit_fn(admin["user_id"], f"user.deletion_{body.action}", uid, {"request_id": req_id, "note": body.note})
        return {"ok": True, "status": "approved" if body.action == "approve" else "rejected"}

    # -----------------------------------------------------------------------
    # 4. Driver Document Expiry Monitor (Section 5)
    # -----------------------------------------------------------------------
    @router.get("/admin/drivers/expiring")
    async def expiring_driver_documents(
        days: int = Query(default=30, ge=1, le=365),
        admin: dict = Depends(require_perm("drivers")),
    ):
        today = datetime.now(IST).date()
        cutoff = today + timedelta(days=days)
        results = []

        for col_name, kind in [("driver_documents", "carpool"), ("pro_drivers", "local_driver")]:
            cursor = db[col_name].find({"licence_expiry": {"$exists": True}}, {"_id": 0, "user_id": 1, "name": 1, "licence_no": 1, "licence_expiry": 1, "status": 1})
            async for doc in cursor:
                dt = _parse_dmy_date(doc.get("licence_expiry"))
                if dt and dt <= cutoff:
                    results.append({
                        "user_id": doc["user_id"],
                        "name": doc.get("name") or doc["user_id"],
                        "workflow": kind,
                        "licence_no": doc.get("licence_no"),
                        "licence_expiry": doc.get("licence_expiry"),
                        "days_remaining": (dt - today).days,
                        "expired": dt < today,
                    })
        results.sort(key=lambda x: x["days_remaining"])
        return {"items": results, "days_window": days}

    # -----------------------------------------------------------------------
    # 5. Unified Rides & Bookings Management (Section 6)
    # -----------------------------------------------------------------------
    @router.get("/admin/super/bookings")
    async def super_bookings(
        service: Literal["all", "carpool", "rent_driver", "book_car"] = "all",
        status: str = "all",
        q: str = "",
        page: int = Query(default=1, ge=1),
        limit: int = Query(default=30, ge=5, le=100),
        admin: dict = Depends(require_perm("bookings")),
    ):
        rows: list[dict[str, Any]] = []
        if service in ("all", "carpool"):
            cb = await db.bookings.find({}, {"_id": 0}).sort("created_at", -1).to_list(300)
            for b in cb:
                rows.append({
                    "kind": "carpool",
                    "booking_id": b.get("booking_id"),
                    "service": "Find / Offer a Ride",
                    "passenger_id": b.get("passenger_id"),
                    "passenger_name": b.get("passenger_name") or b.get("passenger_id"),
                    "driver_id": b.get("driver_id"),
                    "driver_name": b.get("driver_name") or b.get("driver_id"),
                    "route": b.get("route") or "",
                    "date": b.get("date"),
                    "time": b.get("time"),
                    "recommended_fare": b.get("fare_total"),
                    "passenger_offered_fare": b.get("fare_total"),
                    "agreed_fare": b.get("fare_total"),
                    "status": b.get("status"),
                    "cancellation_reason": b.get("cancel_reason") or "",
                    "dispute_status": b.get("dispute_status", "none"),
                    "admin_notes": b.get("admin_notes", []),
                    "created_at": b.get("created_at"),
                })
        if service in ("all", "rent_driver", "book_car"):
            hb = await db.hire_bookings.find({}, {"_id": 0}).sort("created_at", -1).to_list(300)
            for b in hb:
                svc_type = b.get("service_type") or "rent"
                is_book = svc_type in ("book", "book_car", "book_a_car")
                if service == "rent_driver" and is_book:
                    continue
                if service == "book_car" and not is_book:
                    continue
                rows.append({
                    "kind": "hire",
                    "booking_id": b.get("booking_id"),
                    "service": "Book a Car" if is_book else "Rent a Driver",
                    "passenger_id": b.get("passenger_id"),
                    "passenger_name": b.get("passenger_name") or b.get("passenger_id"),
                    "driver_id": b.get("driver_id"),
                    "driver_name": b.get("driver_name") or b.get("driver_id"),
                    "route": b.get("route") or "",
                    "date": b.get("date"),
                    "time": b.get("time"),
                    "recommended_fare": b.get("recommended_fare") or b.get("service_fee"),
                    "passenger_offered_fare": b.get("passenger_offer") or b.get("service_fee"),
                    "agreed_fare": b.get("agreed_fare") or b.get("service_fee"),
                    "status": b.get("status"),
                    "cancellation_reason": b.get("cancel_reason") or "",
                    "dispute_status": b.get("dispute_status", "none"),
                    "admin_notes": b.get("admin_notes", []),
                    "created_at": b.get("created_at"),
                })

        if status != "all":
            rows = [r for r in rows if (r.get("status") or "").lower() == status.lower()]
        if q.strip():
            ql = q.strip().lower()
            rows = [
                r for r in rows
                if ql in (r.get("booking_id") or "").lower()
                or ql in (r.get("route") or "").lower()
                or ql in (r.get("passenger_name") or "").lower()
                or ql in (r.get("driver_name") or "").lower()
            ]
        rows.sort(key=lambda r: r.get("created_at") or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
        total = len(rows)
        start = (page - 1) * limit
        return {"items": rows[start:start + limit], "total": total, "page": page, "limit": limit}

    @router.post("/admin/super/bookings/{kind}/{bid}/note")
    async def add_booking_dispute_note(
        kind: Literal["carpool", "hire"],
        bid: str,
        body: BookingNoteIn,
        admin: dict = Depends(require_perm("bookings")),
    ):
        col = db.bookings if kind == "carpool" else db.hire_bookings
        existing = await col.find_one({"booking_id": bid})
        if not existing:
            raise HTTPException(404, "Booking not found")
        note_doc = {"by": admin["user_id"], "at": _now(), "note": body.note.strip()}
        upd: dict[str, Any] = {}
        if body.dispute_status:
            upd["dispute_status"] = body.dispute_status
        if body.override_status:
            upd["status"] = body.override_status
        await col.update_one({"booking_id": bid}, {"$push": {"admin_notes": note_doc}, **({"$set": upd} if upd else {})})
        await audit_fn(admin["user_id"], "booking.admin_note", bid, {"kind": kind, "dispute_status": body.dispute_status, "override_status": body.override_status})
        return {"ok": True}

    # -----------------------------------------------------------------------
    # 6. City & Taluk Geographic Management (Section 7)
    # -----------------------------------------------------------------------
    @router.get("/admin/regions")
    async def list_regions(
        q: str = "",
        limit: int = Query(default=40, ge=5, le=100),
        admin: dict = Depends(require_perm("regions")),
    ):
        # Aggregate approved local drivers by subdistrict_code
        driver_counts: dict[str, int] = {}
        async for g in db.pro_drivers.aggregate([
            {"$match": {"status": "approved"}},
            {"$group": {"_id": "$home.subdistrict_code", "count": {"$sum": 1}}},
        ]):
            if g["_id"]:
                driver_counts[str(g["_id"])] = g["count"]

        # Aggregate regional demand from smart_fare_requests & hire_bookings
        demand_counts: dict[str, int] = {}
        for col_name in ("smart_fare_requests", "hire_requests"):
            async for g in db[col_name].aggregate([
                {"$group": {"_id": "$destination_taluk_code", "count": {"$sum": 1}}},
            ]):
                if g["_id"]:
                    demand_counts[str(g["_id"])] = demand_counts.get(str(g["_id"]), 0) + g["count"]

        cfg_map: dict[str, dict] = {}
        async for rc in db.region_configs.find({}, {"_id": 0}):
            cfg_map[str(rc["code"])] = rc

        filt: dict[str, Any] = {}
        if q.strip():
            rx = {"$regex": re.escape(q.strip()), "$options": "i"}
            filt["$or"] = [{"name": rx}, {"district_name": rx}, {"state_name": rx}]

        taluks = await db.lgd_subdistricts.find(filt, {"_id": 0}).limit(limit).to_list(limit)
        items = []
        for t in taluks:
            code = str(t.get("code") or t.get("subdistrict_code") or "")
            dc = driver_counts.get(code, 0)
            dm = demand_counts.get(code, 0)
            cfg = cfg_map.get(code, {})
            items.append({
                "code": code,
                "subdistrict_name": t.get("name") or t.get("subdistrict_name") or "",
                "district_name": t.get("district_name") or "",
                "state_name": t.get("state_name") or "",
                "drivers_count": dc,
                "booking_demand": dm,
                "driver_shortage": dm > 0 and dc < 2,
                "active": cfg.get("active", True),
                "services": cfg.get("services", {"carpool": True, "rent_driver": True, "book_car": True}),
                "fare_multiplier": cfg.get("fare_multiplier", 1.0),
                "min_recommended_fare": cfg.get("min_recommended_fare"),
            })
        items.sort(key=lambda x: (-x["booking_demand"], -x["drivers_count"], x["subdistrict_name"]))

        popular_routes = await db.popular_routes.find({}, {"_id": 0}).limit(20).to_list(20)
        return {"items": items, "popular_routes": popular_routes}

    @router.put("/admin/regions/{code}")
    async def update_region(code: str, body: RegionConfigIn, admin: dict = Depends(require_perm("regions"))):
        doc = {
            "code": code,
            **body.model_dump(),
            "updated_by": admin["user_id"],
            "updated_at": _now(),
        }
        await db.region_configs.update_one({"code": code}, {"$set": doc}, upsert=True)
        await audit_fn(admin["user_id"], "region.updated", code, {"active": body.active, "fare_multiplier": body.fare_multiplier})
        return doc

    # -----------------------------------------------------------------------
    # 7. Live Trip & Safety / SOS Management (Section 9)
    # -----------------------------------------------------------------------
    @router.get("/admin/safety/live-trips")
    async def safety_live_trips(admin: dict = Depends(require_perm("safety"))):
        """Return ONLY active/in-progress trips with authorized live location telemetry."""
        active_carpool = await db.trips.find(
            {"status": "started"},
            {"_id": 0, "trip_id": 1, "driver_id": 1, "driver_name": 1, "origin": 1, "destination": 1, "date": 1, "time": 1, "status": 1, "live_location": 1},
        ).to_list(100)
        active_hire = await db.hire_bookings.find(
            {"status": {"$in": ["en_route", "arrived", "in_progress"]}},
            {"_id": 0, "booking_id": 1, "driver_id": 1, "passenger_id": 1, "route": 1, "status": 1, "live_location": 1, "service_type": 1},
        ).to_list(100)
        return {
            "active_carpool": active_carpool,
            "active_hire": active_hire,
            "tracking_policy": "Location data is restricted strictly to active trips and open safety/SOS incidents.",
        }

    @router.get("/admin/safety/sos")
    async def list_sos_incidents(
        status: str = "all",
        admin: dict = Depends(require_perm("safety")),
    ):
        filt = {} if status == "all" else {"status": status}
        items = await db.safety_incidents.find(filt, {"_id": 0}).sort("created_at", -1).to_list(100)
        return {"items": items}

    @router.post("/safety/sos")
    async def trigger_sos_alert(body: SosCreateIn, request: Request):
        """Allow authenticated passengers/drivers (or admin test) to raise an SOS / safety report."""
        inc_id = _nid("sos")
        doc = {
            "incident_id": inc_id,
            **body.model_dump(),
            "status": "open",
            "history": [{"at": _now(), "action": "created", "note": body.description}],
            "created_at": _now(),
        }
        await db.safety_incidents.insert_one(doc)
        return {"incident_id": inc_id, "status": "open"}

    @router.post("/admin/safety/sos/{incident_id}/escalate")
    async def update_sos_incident(incident_id: str, body: SosUpdateIn, admin: dict = Depends(require_perm("safety"))):
        inc = await db.safety_incidents.find_one({"incident_id": incident_id})
        if not inc:
            raise HTTPException(404, "Safety incident not found")
        entry = {"at": _now(), "by": admin["user_id"], "action": body.status, "note": body.note}
        upd: dict[str, Any] = {"status": body.status, "updated_at": _now()}
        if body.assigned_to is not None:
            upd["assigned_to"] = body.assigned_to
        await db.safety_incidents.update_one(
            {"incident_id": incident_id},
            {"$set": upd, "$push": {"history": entry}},
        )
        await audit_fn(admin["user_id"], f"safety.incident_{body.status}", incident_id, {"note": body.note})
        return {"ok": True, "incident_id": incident_id, "status": body.status}

    # -----------------------------------------------------------------------
    # 8. Revenue & Finance Management + CSV Export (Section 10)
    # -----------------------------------------------------------------------
    async def _compute_finance(rng: str) -> dict[str, Any]:
        since = _range_start(rng)
        cfg = await db.remote_config.find_one({"key": "global"}, {"_id": 0}) or DEFAULT_REMOTE_CONFIG
        comm_pct = float(cfg.get("platform_commission_pct", 10.0)) / 100.0

        carpool_rows = await db.bookings.find({"created_at": {"$gte": since}}, {"_id": 0}).to_list(3000)
        hire_rows = await db.hire_bookings.find({"created_at": {"$gte": since}}, {"_id": 0}).to_list(3000)
        expenses = await db.operating_expenses.find({"created_at": {"$gte": since}}, {"_id": 0}).sort("created_at", -1).to_list(500)

        estimated_gross = 0.0
        confirmed_gross = 0.0
        collected_gross = 0.0
        refunds_total = 0.0
        by_service: dict[str, float] = {"Carpool": 0.0, "Rent a Driver": 0.0, "Book a Car": 0.0}
        by_city: dict[str, float] = {}

        for b in carpool_rows:
            amt = float(b.get("fare_total") or 0)
            st = (b.get("status") or "").lower()
            city = (b.get("route") or "Other").split("→")[0].split("-")[0].strip() or "Other"
            if st == "pending":
                estimated_gross += amt
            elif st in ("confirmed", "completed"):
                confirmed_gross += amt
                by_service["Carpool"] += amt
                by_city[city] = by_city.get(city, 0.0) + amt
                if b.get("payment_collected") or st == "completed":
                    collected_gross += amt
            elif st == "refunded":
                refunds_total += amt

        for b in hire_rows:
            amt = float(b.get("agreed_fare") or b.get("service_fee") or 0)
            st = (b.get("status") or "").lower()
            svc = "Book a Car" if (b.get("service_type") in ("book", "book_car", "book_a_car")) else "Rent a Driver"
            city = (b.get("route") or "Other").split("→")[0].split("-")[0].strip() or "Other"
            if st in ("pending", "open"):
                estimated_gross += amt
            elif st in ("confirmed", "in_progress", "completed"):
                confirmed_gross += amt
                by_service[svc] += amt
                by_city[city] = by_city.get(city, 0.0) + amt
                if b.get("payment_collected") or st == "completed":
                    collected_gross += amt
            elif st == "refunded":
                refunds_total += amt

        platform_commission = round(confirmed_gross * comm_pct, 2)
        driver_earnings = round(confirmed_gross - platform_commission, 2)
        outstanding_payments = round(max(0.0, confirmed_gross - collected_gross), 2)
        total_expenses = round(sum(float(e.get("amount") or 0) for e in expenses), 2)
        net_profit_estimate = round(platform_commission - total_expenses - refunds_total, 2)

        top_cities = sorted(
            [{"city": k, "gross": round(v, 2), "commission": round(v * comm_pct, 2)} for k, v in by_city.items()],
            key=lambda x: -x["gross"],
        )[:12]

        return {
            "range": rng,
            "commission_pct": round(comm_pct * 100, 2),
            "estimated_gross": round(estimated_gross, 2),
            "confirmed_gross": round(confirmed_gross, 2),
            "collected_gross": round(collected_gross, 2),
            "platform_commission": platform_commission,
            "driver_earnings": driver_earnings,
            "refunds": round(refunds_total, 2),
            "outstanding_payments": outstanding_payments,
            "operating_expenses_total": total_expenses,
            "net_profit_estimate": net_profit_estimate,
            "by_service": [{"service": k, "gross": round(v, 2), "commission": round(v * comm_pct, 2)} for k, v in by_service.items()],
            "by_city": top_cities,
            "expenses": expenses[:50],
            "note": "No payment gateway is integrated. Collected figures reflect completed/settled trips; estimated & confirmed amounts are separated clearly.",
        }

    @router.get("/admin/finance/summary")
    async def finance_summary(
        range: Literal["daily", "weekly", "monthly", "yearly"] = "monthly",
        admin: dict = Depends(require_perm("finance")),
    ):
        return await _compute_finance(range)

    @router.post("/admin/finance/expenses")
    async def add_operating_expense(body: ExpenseIn, admin: dict = Depends(require_perm("finance"))):
        doc = {
            "expense_id": _nid("exp"),
            **body.model_dump(),
            "date": body.date or datetime.now(IST).strftime("%d-%m-%Y"),
            "recorded_by": admin["user_id"],
            "created_at": _now(),
        }
        await db.operating_expenses.insert_one(doc)
        doc.pop("_id", None)
        await audit_fn(admin["user_id"], "finance.expense_added", doc["expense_id"], {"amount": body.amount, "category": body.category})
        return doc

    @router.get("/admin/finance/export.csv")
    async def finance_export_csv(
        range: Literal["daily", "weekly", "monthly", "yearly"] = "monthly",
        admin: dict = Depends(require_perm("finance")),
    ):
        fin = await _compute_finance(range)
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["Metric", "Amount (INR)"])
        w.writerow(["Period", fin["range"]])
        w.writerow(["Estimated Gross", fin["estimated_gross"]])
        w.writerow(["Confirmed Gross", fin["confirmed_gross"]])
        w.writerow(["Actual Collected Payments", fin["collected_gross"]])
        w.writerow(["Platform Commission", fin["platform_commission"]])
        w.writerow(["Driver Earnings", fin["driver_earnings"]])
        w.writerow(["Refunds", fin["refunds"]])
        w.writerow(["Outstanding Payments", fin["outstanding_payments"]])
        w.writerow(["Operating Expenses", fin["operating_expenses_total"]])
        w.writerow(["Estimated Net Profit / Loss", fin["net_profit_estimate"]])
        w.writerow([])
        w.writerow(["Service", "Gross (INR)", "Commission (INR)"])
        for row in fin["by_service"]:
            w.writerow([row["service"], row["gross"], row["commission"]])
        w.writerow([])
        w.writerow(["City", "Gross (INR)", "Commission (INR)"])
        for row in fin["by_city"]:
            w.writerow([row["city"], row["gross"], row["commission"]])
        await audit_fn(admin["user_id"], "finance.csv_exported", range)
        return Response(
            content=buf.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="travoo-finance-{range}.csv"'},
        )

    # -----------------------------------------------------------------------
    # 9. Customer Support Ticket Lifecycle (Section 11)
    # -----------------------------------------------------------------------
    @router.get("/admin/super/tickets")
    async def list_super_tickets(
        category: str = "all",
        priority: str = "all",
        status: str = "all",
        admin: dict = Depends(require_perm("tickets")),
    ):
        filt: dict[str, Any] = {}
        if category != "all":
            filt["category"] = category
        if priority != "all":
            filt["priority"] = priority
        if status != "all":
            filt["status"] = status
        items = await db.tickets.find(filt, {"_id": 0}).sort("created_at", -1).to_list(200)
        return {"items": items}

    @router.post("/admin/super/tickets/{tid}/update")
    async def update_super_ticket(tid: str, body: TicketUpdateIn, admin: dict = Depends(require_perm("tickets"))):
        tkt = await db.tickets.find_one({"ticket_id": tid})
        if not tkt:
            raise HTTPException(404, "Ticket not found")
        upd: dict[str, Any] = {"updated_at": _now()}
        for k in ("category", "priority", "status", "assigned_to", "resolution"):
            val = getattr(body, k)
            if val is not None:
                upd[k] = val
        ops: dict[str, Any] = {"$set": upd}
        if body.internal_note:
            ops["$push"] = {
                "internal_notes": {"by": admin["user_id"], "at": _now(), "note": body.internal_note.strip()},
                "history": {"by": admin["user_id"], "at": _now(), "action": body.status or "note_added", "note": body.internal_note.strip()},
            }
        elif body.status:
            ops["$push"] = {
                "history": {"by": admin["user_id"], "at": _now(), "action": body.status, "note": body.resolution or ""},
            }
        await db.tickets.update_one({"ticket_id": tid}, ops)
        await audit_fn(admin["user_id"], "ticket.updated", tid, {"status": body.status, "priority": body.priority, "assigned_to": body.assigned_to})
        return {"ok": True, "ticket_id": tid}

    # -----------------------------------------------------------------------
    # 10. Remote Application Configuration (Section 14)
    # -----------------------------------------------------------------------
    @router.get("/config/public")
    async def public_remote_config():
        """Public remote configuration consumed by the Travoo mobile/web app."""
        doc = await db.remote_config.find_one({"key": "global"}, {"_id": 0}) or {}
        merged = {**DEFAULT_REMOTE_CONFIG, **{k: v for k, v in doc.items() if k != "key"}}
        return merged

    @router.get("/admin/remote-config")
    async def admin_get_remote_config(admin: dict = Depends(require_perm("remote_config"))):
        doc = await db.remote_config.find_one({"key": "global"}, {"_id": 0}) or {}
        return {**DEFAULT_REMOTE_CONFIG, **{k: v for k, v in doc.items() if k != "key"}}

    @router.put("/admin/remote-config")
    async def admin_update_remote_config(body: dict[str, Any], admin: dict = Depends(require_perm("remote_config"))):
        allowed_keys = set(DEFAULT_REMOTE_CONFIG.keys())
        clean = {k: v for k, v in body.items() if k in allowed_keys}
        clean["updated_by"] = admin["user_id"]
        clean["updated_at"] = _now()
        await db.remote_config.update_one({"key": "global"}, {"$set": {"key": "global", **clean}}, upsert=True)
        await audit_fn(admin["user_id"], "remote_config.updated", "global", {"keys": sorted(clean.keys())})
        doc = await db.remote_config.find_one({"key": "global"}, {"_id": 0}) or {}
        return {**DEFAULT_REMOTE_CONFIG, **{k: v for k, v in doc.items() if k != "key"}}

    # -----------------------------------------------------------------------
    # 11. Staff & Role Management (Section 15 — Super Admin ONLY)
    # -----------------------------------------------------------------------
    @router.get("/admin/staff")
    async def list_staff(admin: dict = Depends(require_perm("*"))):
        items = await db.users.find({"role": "admin"}, {"_id": 0, "password_hash": 0}).sort("created_at", -1).to_list(100)
        for it in items:
            rk = it.get("admin_role") or "super_admin"
            it["admin_role"] = rk
            it["role_label"] = (ADMIN_ROLES.get(rk) or ADMIN_ROLES["super_admin"])["label"]
            it["permissions"] = admin_permissions(it)
        return {"items": items, "roles": ADMIN_ROLES}

    @router.post("/admin/staff")
    async def create_staff(body: StaffCreateIn, admin: dict = Depends(require_perm("*"))):
        email = body.email.lower().strip()
        if await db.users.find_one({"email": email}):
            raise HTTPException(409, "An account with this email already exists.")
        if not (re.search(r"[a-z]", body.password) and re.search(r"[A-Z]", body.password) and re.search(r"\d", body.password)):
            raise HTTPException(400, "Password must be at least 10 characters with uppercase, lowercase, and a number.")
        uid = _nid("adm")
        doc = {
            "user_id": uid,
            "name": body.name.strip(),
            "email": email,
            "password_hash": hash_pw_fn(body.password),
            "role": "admin",
            "admin_role": body.admin_role,
            "must_change_password": True,
            "mfa_enabled": False,
            "suspended": False,
            "created_by": admin["user_id"],
            "created_at": _now(),
        }
        await db.users.insert_one(doc)
        await audit_fn(admin["user_id"], "staff.created", uid, {"email": email, "admin_role": body.admin_role})
        return {"user_id": uid, "name": doc["name"], "email": email, "admin_role": body.admin_role}

    @router.put("/admin/staff/{uid}")
    async def update_staff(uid: str, body: StaffUpdateIn, admin: dict = Depends(require_perm("*"))):
        target = await db.users.find_one({"user_id": uid, "role": "admin"})
        if not target:
            raise HTTPException(404, "Staff account not found.")
        if uid == admin["user_id"] and body.suspended:
            raise HTTPException(400, "You cannot suspend your own Super Admin account.")
        upd: dict[str, Any] = {}
        if body.admin_role is not None:
            upd["admin_role"] = body.admin_role
        if body.suspended is not None:
            upd["suspended"] = body.suspended
            if body.suspended:
                await db.admin_sessions.delete_many({"user_id": uid})
        if body.mfa_enabled is not None:
            upd["mfa_enabled"] = body.mfa_enabled
        if upd:
            await db.users.update_one({"user_id": uid}, {"$set": upd})
            await audit_fn(admin["user_id"], "staff.updated", uid, upd)
        return {"ok": True, "user_id": uid, **upd}

    return router, require_perm
