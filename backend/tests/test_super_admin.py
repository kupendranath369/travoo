"""Automated unit tests for Travoo Super Admin RBAC, Monitoring, Safety & Backup Guards (Section 19)."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from monitoring import MetricsCollector  # noqa: E402
from scripts.restore_db import restore_backup  # noqa: E402
from super_admin import ADMIN_ROLES, DEFAULT_REMOTE_CONFIG, admin_permissions, has_permission  # noqa: E402


def test_rbac_roles_and_permissions():
    assert set(ADMIN_ROLES.keys()) == {
        "super_admin",
        "operations_manager",
        "driver_verification_officer",
        "customer_support_officer",
        "finance_admin",
        "technical_admin",
    }
    super_admin = {"admin_role": "super_admin"}
    assert has_permission(super_admin, "*")
    assert has_permission(super_admin, "finance")
    assert has_permission(super_admin, "system_health")

    finance = {"admin_role": "finance_admin"}
    assert has_permission(finance, "finance")
    assert not has_permission(finance, "*")
    assert not has_permission(finance, "system_health")
    assert not has_permission(finance, "drivers")

    support = {"admin_role": "customer_support_officer"}
    assert has_permission(support, "tickets")
    assert has_permission(support, "safety")
    assert not has_permission(support, "finance")
    assert not has_permission(support, "remote_config")

    tech = {"admin_role": "technical_admin"}
    assert has_permission(tech, "system_health")
    assert has_permission(tech, "remote_config")
    assert not has_permission(tech, "finance")
    assert "system_health" in admin_permissions(tech)


def test_metrics_collector_real_counters_and_latency():
    mc = MetricsCollector(max_samples=10)
    assert mc.latency_summary() == {"avg_ms": None, "p95_ms": None, "samples": 0}
    mc.record_request("GET", "/api/trips", 200, 42.5)
    mc.record_request("POST", "/api/auth/login", 401, 18.0)
    mc.record_request("POST", "/api/bookings", 500, 120.0)
    mc.record_request("GET", "/api/geo/search", 502, 200.0)

    assert mc.counters["requests_total"] == 4
    assert mc.counters["api_4xx"] == 1
    assert mc.counters["auth_errors"] == 1
    assert mc.counters["api_5xx"] == 2
    assert mc.counters["booking_failures"] == 1
    assert mc.counters["maps_failures"] == 1
    summary = mc.latency_summary()
    assert summary["samples"] == 4
    assert summary["avg_ms"] is not None and summary["p95_ms"] >= summary["avg_ms"]
    assert mc.should_send_alert("db_down", cooldown_sec=60) is True
    assert mc.should_send_alert("db_down", cooldown_sec=60) is False


def test_restore_safety_blocks_production_overwrite(tmp_path: Path):
    dummy_archive = tmp_path / "dummy.json.gz"
    dummy_archive.write_bytes(b"")
    with pytest.raises(RuntimeError, match="SAFETY BLOCK"):
        restore_backup("mongodb://localhost:27017", dummy_archive, "travoo", confirm_production=False)


def test_remote_config_defaults_preserve_existing_bookings_during_maintenance():
    assert DEFAULT_REMOTE_CONFIG["maintenance_mode"] is False
    assert DEFAULT_REMOTE_CONFIG["allow_existing_bookings_during_maintenance"] is True
    assert DEFAULT_REMOTE_CONFIG["services"]["rent_a_driver"] is True
    assert DEFAULT_REMOTE_CONFIG["services"]["book_a_car"] is True
