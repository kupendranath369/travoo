# Travoo Database Schema Changes (`feature/super-admin`)

All new collections are additive and backward-compatible with existing Travoo mobile app collections.

| Collection | Purpose | Key Fields |
|---|---|---|
| `admin_mfa_codes` | Short-lived (10 min) SHA-256 hashed 6-digit MFA codes for admin sign-in | `challenge_hash`, `code_hash`, `user_id`, `attempts`, `expires_at`, `used_at` |
| `region_configs` | Per-taluk/city service activation, fare multiplier & min recommended fare | `code`, `state_name`, `district_name`, `subdistrict_name`, `active`, `services`, `fare_multiplier`, `updated_by` |
| `safety_incidents` | SOS alerts & passenger/driver safety reports with escalation history | `incident_id`, `trip_id`, `booking_id`, `category`, `severity`, `status`, `description`, `lat`, `lng`, `history` |
| `operating_expenses` | Platform operating expenses for Finance P&L calculation | `expense_id`, `title`, `category`, `amount`, `date`, `recorded_by`, `created_at` |
| `deletion_requests` | User account deletion & DPDP anonymization queue | `request_id`, `user_id`, `reason`, `status`, `requested_at`, `processed_by`, `processed_at` |
| `remote_config` | Server-side app config (`key: "global"`) for maintenance mode, versions, flags | `key`, `maintenance_mode`, `services`, `platform_commission_pct`, `min_supported_version_android`, `registration`, `feature_flags` |
| `backup_runs` | Audit log of automated MongoDB backup executions | `db_name`, `started_at`, `completed_at`, `status`, `file`, `size_bytes`, `collections`, `documents`, `s3_uploaded` |
| `crash_reports` | Mobile/web crash telemetry submitted via `POST /api/telemetry/crash` | `platform`, `app_version`, `screen`, `message`, `stack`, `user_id`, `at` |

### Additive Fields on Existing Collections
- `users`: `admin_role` (RBAC role key), `mfa_enabled` (bool), `blocked` (bool), `account_status`, `status_reason`, `deleted_at`.
- `bookings` / `hire_bookings`: `dispute_status`, `admin_notes[]`.
- `tickets`: `category`, `priority`, `assigned_to`, `internal_notes[]`, `resolution`, `history[]`.
