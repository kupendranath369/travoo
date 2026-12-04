# Travoo Changelog

## [Unreleased — `feature/super-admin`] - 2026-12-04
### Added
- **Super Admin Web Portal** (`frontend/app/admin/dashboard.tsx`, `AdminShell.tsx`, `AdminCharts.tsx`, modular `sections/`):
  - Collapsible Midnight Navy sidebar + clean white responsive enterprise layout (desktop, tablet, mobile).
  - Overview KPIs with Daily/Weekly/Monthly/Yearly filters and interactive SVG charts.
  - User Management with search, pagination, suspend/block/reactivate, reported-user filter, and account deletion request workflow.
  - Manual Driver Verification (Offer a Ride + Local Driver) with 5-minute HMAC-signed document viewing links and 60-day licence expiry monitor.
  - Unified Rides & Bookings management with fare breakdown and dispute investigation notes.
  - City & Taluk Management across India LGD with service toggles, driver counts, demand tracking, and driver-shortage alerts.
  - Live Trip & Safety / SOS escalation center restricted to active trips and safety incidents.
  - Revenue & Finance dashboard separating Estimated, Confirmed, and Collected amounts, operating expenses, P&L estimates, and CSV export.
  - Customer Support Ticket lifecycle (8 categories, priorities, staff assignment, internal notes, resolution history).
  - Automated Technical Monitoring (`backend/monitoring.py`) with real DB/server/API metrics, crash telemetry, and honest `"Not Configured"` status for unlinked integrations.
  - Remote Application Configuration (`GET /api/config/public`, `PUT /api/admin/remote-config`).
  - Role-Based Access Control (6 admin staff roles) and Email-OTP Admin MFA.
  - Automated MongoDB backup & safe restore scripts (`backend/scripts/backup_db.py`, `restore_db.py`).
  - Independent hosting artifacts (`backend/Dockerfile`, `docker-compose.yml`, `.github/workflows/ci.yml`, `DEPLOYMENT.md`, `SCHEMA_CHANGES.md`).
