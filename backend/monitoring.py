"""Automated Technical Monitoring, Telemetry & System Health for Travoo.

Provides:
- Rolling real-time API latency & error metrics (no fake/placeholder numbers)
- MongoDB connectivity, ping latency, and storage usage (dbStats)
- Host/process CPU & memory telemetry (via psutil when available; 'Not Available' otherwise)
- Integration readiness checks (returns 'Not Configured' when env/provider is absent)
- Mobile crash telemetry ingestion (POST /api/telemetry/crash)
- Rate-limited critical alert emails via email_service
"""

from __future__ import annotations

import asyncio
import logging
import os
import platform
import time
from collections import deque
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Deque, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

logger = logging.getLogger("travoo.monitoring")

try:
    import psutil  # type: ignore
except ImportError:
    psutil = None

STARTED_AT = time.time()


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class MetricsCollector:
    """In-memory rolling telemetry collector for real-time operational health."""

    def __init__(self, max_samples: int = 500):
        self.latencies_ms: Deque[float] = deque(maxlen=max_samples)
        self.recent_errors: Deque[dict[str, Any]] = deque(maxlen=100)
        self.counters: dict[str, int] = {
            "requests_total": 0,
            "api_4xx": 0,
            "api_5xx": 0,
            "auth_errors": 0,
            "booking_failures": 0,
            "maps_failures": 0,
            "otp_failures": 0,
            "push_failures": 0,
            "mobile_crashes": 0,
        }
        self._last_alert_ts: dict[str, float] = {}

    def record_request(self, method: str, path: str, status: int, duration_ms: float) -> None:
        self.counters["requests_total"] += 1
        self.latencies_ms.append(round(duration_ms, 2))
        if 400 <= status < 500:
            self.counters["api_4xx"] += 1
            if status in (401, 403) and "/auth" in path:
                self.counters["auth_errors"] += 1
        elif status >= 500:
            self.counters["api_5xx"] += 1
            self.recent_errors.appendleft({
                "at": _utc_now().isoformat(),
                "method": method,
                "path": path,
                "status": status,
                "duration_ms": round(duration_ms, 1),
            })
            if "/bookings" in path or "/hire" in path or "/smart-fare" in path:
                self.counters["booking_failures"] += 1
            elif "/geo" in path or "/locations" in path:
                self.counters["maps_failures"] += 1
            elif "/otp" in path or "/phone" in path:
                self.counters["otp_failures"] += 1

    def inc(self, key: str, amount: int = 1) -> None:
        if key in self.counters:
            self.counters[key] += amount

    def latency_summary(self) -> dict[str, Optional[float]]:
        if not self.latencies_ms:
            return {"avg_ms": None, "p95_ms": None, "samples": 0}
        arr = sorted(self.latencies_ms)
        avg = sum(arr) / len(arr)
        p95_idx = min(len(arr) - 1, int(len(arr) * 0.95))
        return {"avg_ms": round(avg, 1), "p95_ms": round(arr[p95_idx], 1), "samples": len(arr)}

    def should_send_alert(self, alert_key: str, cooldown_sec: int = 900) -> bool:
        now_ts = time.time()
        last = self._last_alert_ts.get(alert_key, 0.0)
        if now_ts - last >= cooldown_sec:
            self._last_alert_ts[alert_key] = now_ts
            return True
        return False


metrics = MetricsCollector()


class CrashReportIn(BaseModel):
    platform: str = Field(default="android", max_length=24)
    app_version: str = Field(default="unknown", max_length=32)
    screen: str = Field(default="", max_length=120)
    message: str = Field(min_length=1, max_length=1000)
    stack: str = Field(default="", max_length=4000)
    user_id: Optional[str] = Field(default=None, max_length=64)


async def send_critical_alert_email(
    send_email_quietly_fn: Callable,
    subject: str,
    body: str,
    alert_key: str,
) -> None:
    """Rate-limited critical infrastructure email alert to ADMIN_ALERT_EMAIL / ADMIN_EMAIL."""
    if not metrics.should_send_alert(alert_key, cooldown_sec=900):
        return
    to = (os.environ.get("ADMIN_ALERT_EMAIL") or os.environ.get("ADMIN_EMAIL") or "").strip()
    if not to:
        return
    html = (
        f"<h3>Travoo Critical Alert: {subject}</h3>"
        f"<p>{body}</p>"
        f"<p><small>Timestamp (UTC): {_utc_now().isoformat()}</small></p>"
    )
    try:
        await send_email_quietly_fn(to=to, subject=f"[TRAVOO ALERT] {subject}", html=html, text=body)
    except Exception as exc:
        logger.warning("Critical alert email failed: %s", exc)


def get_monitoring_router(
    *,
    db: Any,
    require_perm: Callable[[str], Any],
    email_configured_fn: Callable[[], bool],
    otp_configured_fn: Callable[[], bool],
    send_email_quietly_fn: Callable,
) -> APIRouter:
    router = APIRouter()

    @router.post("/telemetry/crash")
    async def report_mobile_crash(body: CrashReportIn, request: Request):
        """Ingest mobile/web crash telemetry for the System Health dashboard."""
        metrics.inc("mobile_crashes")
        doc = {
            "platform": body.platform,
            "app_version": body.app_version,
            "screen": body.screen,
            "message": body.message[:1000],
            "stack": body.stack[:4000],
            "user_id": body.user_id,
            "at": _utc_now(),
        }
        try:
            await db.crash_reports.insert_one(doc)
        except Exception as exc:
            logger.warning("Failed to persist crash report: %s", exc)
        return {"recorded": True}

    @router.get("/admin/system/health")
    async def admin_system_health(admin: dict = Depends(require_perm("system_health"))):
        """Real-time System Health & Automated Monitoring snapshot. No fake metrics."""
        uptime_sec = int(time.time() - STARTED_AT)

        # 1. MongoDB connectivity & storage usage
        db_status = "offline"
        db_ping_ms: Optional[float] = None
        db_storage: dict[str, Any] = {"status": "Not Available"}
        try:
            t0 = time.perf_counter()
            await db.command("ping")
            db_ping_ms = round((time.perf_counter() - t0) * 1000, 1)
            db_status = "healthy"
            stats = await db.command("dbStats")
            db_storage = {
                "collections": stats.get("collections", 0),
                "objects": stats.get("objects", 0),
                "data_mb": round((stats.get("dataSize", 0) or 0) / (1024 * 1024), 2),
                "storage_mb": round((stats.get("storageSize", 0) or 0) / (1024 * 1024), 2),
                "index_mb": round((stats.get("indexSize", 0) or 0) / (1024 * 1024), 2),
            }
        except Exception as exc:
            db_status = "error"
            db_storage = {"status": "Unavailable", "error": str(exc)[:200]}
            asyncio.create_task(
                send_critical_alert_email(
                    send_email_quietly_fn,
                    "MongoDB Connectivity Failure",
                    f"Database ping failed: {str(exc)[:300]}",
                    "db_down",
                )
            )

        # 2. Server CPU & Memory (real only; 'Not Available' if psutil absent)
        if psutil is not None:
            mem = psutil.virtual_memory()
            proc = psutil.Process(os.getpid())
            server_resources: dict[str, Any] = {
                "available": True,
                "cpu_percent": psutil.cpu_percent(interval=None),
                "memory_percent": mem.percent,
                "memory_used_mb": round(mem.used / (1024 * 1024), 1),
                "memory_total_mb": round(mem.total / (1024 * 1024), 1),
                "process_rss_mb": round(proc.memory_info().rss / (1024 * 1024), 1),
                "platform": platform.platform(),
                "python_version": platform.python_version(),
            }
        else:
            server_resources = {
                "available": False,
                "status": "Not Available (install psutil for host CPU/RAM telemetry)",
                "platform": platform.platform(),
                "python_version": platform.python_version(),
            }

        # 3. File storage availability
        s3_configured = bool(os.environ.get("S3_BUCKET", "").strip() and os.environ.get("AWS_ACCESS_KEY_ID", "").strip())
        emergent_storage = bool(os.environ.get("EMERGENT_LLM_KEY", "").strip())
        storage_info = {
            "mode": "S3 / R2 Object Storage" if s3_configured else ("Emergent Object Storage" if emergent_storage else "MongoDB Private Grid Fallback"),
            "status": "Configured" if (s3_configured or emergent_storage or db_status == "healthy") else "Degraded",
        }

        # 4. Latest database backup status
        latest_backup = None
        backup_count = 0
        try:
            latest_backup = await db.backup_runs.find_one({}, {"_id": 0}, sort=[("started_at", -1)])
            backup_count = await db.backup_runs.count_documents({})
        except Exception:
            pass

        # 5. Recent mobile crash count (last 24h)
        crashes_24h = 0
        try:
            crashes_24h = await db.crash_reports.count_documents({"at": {"$gte": _utc_now() - timedelta(hours=24)}})
        except Exception:
            pass

        # 6. External monitoring & provider integrations (honest 'Not Configured' if absent)
        integrations = [
            {
                "name": "Email Service (SMTP / Alerts)",
                "status": "Configured" if email_configured_fn() else "Not Configured",
                "detail": os.environ.get("SMTP_HOST", "SMTP") if email_configured_fn() else "Set SMTP_USER & SMTP_PASS in backend/.env",
            },
            {
                "name": "Google Maps & Places API",
                "status": "Configured" if os.environ.get("GOOGLE_PLACES_API_KEY", "").strip() else "Not Configured",
                "detail": "Places API (New) & Routes active" if os.environ.get("GOOGLE_PLACES_API_KEY", "").strip() else "Set GOOGLE_PLACES_API_KEY",
            },
            {
                "name": "Mobile OTP Service (MSG91)",
                "status": "Configured" if otp_configured_fn() else "Not Configured",
                "detail": "MSG91 OTP enabled" if otp_configured_fn() else "Set MSG91_AUTH_KEY & MSG91_TEMPLATE_ID",
            },
            {
                "name": "Push Notifications",
                "status": "Configured" if os.environ.get("EMERGENT_PUSH_KEY", "").strip() or os.environ.get("EXPO_ACCESS_TOKEN", "").strip() else "Not Configured",
                "detail": "Push token configured" if (os.environ.get("EMERGENT_PUSH_KEY", "").strip() or os.environ.get("EXPO_ACCESS_TOKEN", "").strip()) else "Set EXPO_ACCESS_TOKEN for independent Expo Push",
            },
            {
                "name": "Firebase Crashlytics / Sentry",
                "status": "Configured" if os.environ.get("SENTRY_DSN", "").strip() or os.environ.get("FIREBASE_CRASHLYTICS_ENABLED", "").lower() == "true" else "Not Configured",
                "detail": "External crash reporting active" if (os.environ.get("SENTRY_DSN", "").strip() or os.environ.get("FIREBASE_CRASHLYTICS_ENABLED", "").lower() == "true") else "Using built-in /api/telemetry/crash; set SENTRY_DSN to link Sentry",
            },
            {
                "name": "UptimeRobot / External Uptime Monitor",
                "status": "Configured" if os.environ.get("UPTIMEROBOT_MONITOR_URL", "").strip() else "Not Configured",
                "detail": os.environ.get("UPTIMEROBOT_MONITOR_URL", "").strip() or "Point UptimeRobot HTTP monitor to GET /health",
            },
            {
                "name": "MongoDB Atlas Monitoring",
                "status": "Configured" if "mongodb+srv://" in os.environ.get("MONGO_URL", "") else "Not Configured",
                "detail": "MongoDB Atlas cluster connected" if "mongodb+srv://" in os.environ.get("MONGO_URL", "") else "Local/self-hosted MongoDB",
            },
        ]

        return {
            "checked_at": _utc_now().isoformat(),
            "server": {
                "status": "healthy",
                "uptime_seconds": uptime_sec,
                "resources": server_resources,
            },
            "database": {
                "status": db_status,
                "ping_ms": db_ping_ms,
                "storage": db_storage,
            },
            "file_storage": storage_info,
            "api_metrics": {
                "latency": metrics.latency_summary(),
                "counters": {**metrics.counters, "crashes_24h": crashes_24h},
                "recent_5xx": list(metrics.recent_errors)[:20],
            },
            "backups": {
                "total_recorded": backup_count,
                "latest": latest_backup or {"status": "Not Configured", "note": "Run backend/scripts/backup_db.py on a daily cron/Task Scheduler."},
            },
            "integrations": integrations,
        }

    @router.get("/admin/system/crashes")
    async def list_mobile_crashes(limit: int = 50, admin: dict = Depends(require_perm("system_health"))):
        rows = await db.crash_reports.find({}, {"_id": 0}).sort("at", -1).to_list(min(limit, 200))
        return {"items": rows, "total": len(rows)}

    return router
