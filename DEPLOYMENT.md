# Travoo — Independent Production Deployment & Migration Guide

This guide enables the founder to host **Travoo** and the **Super Admin Web Portal (`admin.travoo.in`)** independently on any VPS, AWS EC2, Google Cloud Run, DigitalOcean, or Render—without permanent dependency on Emergent.

---

## 1. Emergent Dependency Audit & Independent Alternatives

| Current Integration | Where Used | Independent Production Alternative |
|---|---|---|
| `emergentintegrations` / `litellm` wheel | `backend/requirements.txt` | Automatically stripped in `backend/Dockerfile`; already wrapped in `try/except ImportError` in `server.py`. |
| Emergent Object Storage (`integrations.emergentagent.com/objstore`) | `backend/server.py` | Migrate to **AWS S3** or **Cloudflare R2** using `boto3` (already installed). Set `S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`. |
| `EMERGENT_EMAIL_KEY` | `backend/email_service.py` | Already decoupled: uses standard **SMTP** (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` — e.g. Gmail App Password, AWS SES, or Postmark). |
| `EMERGENT_PUSH_KEY` | Push notifications | Use **Expo Push API** directly (`EXPO_ACCESS_TOKEN`) or Firebase Cloud Messaging (FCM). |
| `EMERGENT_SESSION_URL` | Google OAuth exchange | Use direct Google OAuth 2.0 (`google-auth`, already installed) with your Google Cloud OAuth Client ID. |

---

## 2. Mandatory Pre-Launch Credential Rotation (Security)

Before deploying to production, rotate **all** development secrets from `backend/.env` and `frontend/.env`:
1. Generate a fresh 64-char hex `JWT_SECRET`: `python -c "import secrets; print(secrets.token_hex(32))"`
2. Set a strong `ADMIN_PASSWORD` and enable **Admin MFA** in the Super Admin topbar.
3. Rotate MongoDB Atlas DB user password and restrict Atlas **Network Access** strictly to your production server's static IP (remove `0.0.0.0/0`).
4. Restrict `GOOGLE_PLACES_API_KEY` (server IP restriction) and `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` (HTTP referrer + Android SHA-1 + iOS Bundle ID + daily billing quota).
5. Set `ENV=production` and `CORS_ORIGINS=https://travoo.in,https://admin.travoo.in`.

---

## 3. Backend Deployment (Docker / VPS / Cloud Run)

```bash
cp backend/.env.example backend/.env
# Fill in production values in backend/.env
docker compose up -d --build
# Verify health probe
curl -f https://api.travoo.in/health
```

---

## 4. Super Admin Web Portal Deployment (`admin.travoo.in`)

Build the static web bundle from `frontend/`:
```bash
cd frontend
EXPO_PUBLIC_BACKEND_URL=https://api.travoo.in npx expo export --platform web
```
Serve `frontend/dist/` via Cloudflare Pages, Vercel, or Nginx behind TLS 1.3.

### Sample Nginx Reverse Proxy (`admin.travoo.in` & `api.travoo.in`)
```nginx
server {
    listen 443 ssl http2;
    server_name api.travoo.in;
    location / {
        proxy_pass http://127.0.0.1:8001;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

---

## 5. Automated External Monitoring & Daily Backups

1. **UptimeRobot (works even if Travoo backend is down)**:
   - Create an HTTP(S) monitor targeting `https://api.travoo.in/health` every 5 minutes with email/SMS alerts.
   - Add `UPTIMEROBOT_MONITOR_URL` in `backend/.env` so System Health marks it `Configured`.
2. **Daily MongoDB Backup (Cron at 02:00 IST)**:
   ```cron
   0 2 * * * /app/.venv/bin/python /app/scripts/backup_db.py --retention-days 14 >> /var/log/travoo-backup.log 2>&1
   ```
3. **Testing Restoration (NEVER against production `travoo`)**:
   ```bash
   python backend/scripts/restore_db.py --archive backend/backups/travoo_backup_YYYYMMDD_HHMMSS.json.gz --target-db travoo_restore_test
   ```

---

## 6. Safe Rollback Procedure

1. Identify last healthy Git tag/commit: `git log --oneline -n 10`
2. Roll back container image / checkout tag: `git checkout <previous-tag> && docker compose up -d --build`
3. Verify `GET /health` returns `200 OK` and check `Super Admin → System Health`.
