"""Automated Daily MongoDB Backup Script for Travoo (Section 13).

Usage:
    python backend/scripts/backup_db.py
    python backend/scripts/backup_db.py --db travoo --out backups --retention-days 14

Features:
- Lossless BSON-JSON gzip archive of all collections (using bson.json_util)
- Configurable retention policy (BACKUP_RETENTION_DAYS, default 14)
- Optional S3 / Cloudflare R2 upload when BACKUP_S3_BUCKET is set
- Records every run in db.backup_runs for the Super Admin System Health dashboard
- Sends email alert via email_service on failure (or on success if BACKUP_ALERT_ON_SUCCESS=true)
"""

from __future__ import annotations

import argparse
import asyncio
import gzip
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from bson import json_util
from dotenv import load_dotenv
from pymongo import MongoClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")

from email_service import send_email_quietly  # noqa: E402

SKIP_COLLECTIONS = {"rate_limits"}


def run_backup(
    mongo_url: str,
    db_name: str,
    out_dir: Path,
    retention_days: int = 14,
    only_collections: list[str] | None = None,
) -> dict:
    started = datetime.now(timezone.utc)
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = started.strftime("%Y%m%d_%H%M%S")
    archive_path = out_dir / f"{db_name}_backup_{stamp}.json.gz"

    client = MongoClient(mongo_url, serverSelectionTimeoutMS=15000)
    db = client[db_name]
    result = {
        "db_name": db_name,
        "started_at": started,
        "completed_at": None,
        "status": "failed",
        "file": str(archive_path),
        "size_bytes": 0,
        "collections": 0,
        "documents": 0,
        "pruned_old_backups": 0,
        "s3_uploaded": False,
        "error": "",
    }
    try:
        all_cols = sorted(c for c in db.list_collection_names() if c not in SKIP_COLLECTIONS)
        cols = [c for c in all_cols if c in only_collections] if only_collections else all_cols

        payload: dict[str, list] = {}
        total_docs = 0
        for col in cols:
            docs = list(db[col].find({}))
            payload[col] = docs
            total_docs += len(docs)

        raw = json_util.dumps({"meta": {"db_name": db_name, "created_at": started.isoformat(), "collections": len(cols), "documents": total_docs}, "data": payload})
        with gzip.open(archive_path, "wt", encoding="utf-8") as fh:
            fh.write(raw)

        result["size_bytes"] = archive_path.stat().st_size
        result["collections"] = len(cols)
        result["documents"] = total_docs

        # Optional off-site upload to S3 / Cloudflare R2
        s3_bucket = os.environ.get("BACKUP_S3_BUCKET", "").strip()
        if s3_bucket:
            import boto3

            s3_kwargs = {}
            if os.environ.get("BACKUP_S3_ENDPOINT"):
                s3_kwargs["endpoint_url"] = os.environ["BACKUP_S3_ENDPOINT"]
            s3 = boto3.client("s3", **s3_kwargs)
            key = f"travoo-backups/{archive_path.name}"
            s3.upload_file(str(archive_path), s3_bucket, key)
            result["s3_uploaded"] = True
            result["s3_key"] = f"s3://{s3_bucket}/{key}"

        # Enforce retention policy
        cutoff = started - timedelta(days=retention_days)
        pruned = 0
        for f in out_dir.glob(f"{db_name}_backup_*.json.gz"):
            if f == archive_path:
                continue
            mtime = datetime.fromtimestamp(f.stat().st_mtime, tz=timezone.utc)
            if mtime < cutoff:
                f.unlink(missing_ok=True)
                pruned += 1
        result["pruned_old_backups"] = pruned
        result["status"] = "success"
        result["completed_at"] = datetime.now(timezone.utc)
    except Exception as exc:
        result["error"] = str(exc)[:500]
        result["completed_at"] = datetime.now(timezone.utc)
    finally:
        try:
            db.backup_runs.insert_one(dict(result))
        except Exception:
            pass
        client.close()

    # Email alert on failure (or optionally on success)
    alert_to = (os.environ.get("ADMIN_ALERT_EMAIL") or os.environ.get("ADMIN_EMAIL") or "").strip()
    if alert_to and (result["status"] != "success" or os.environ.get("BACKUP_ALERT_ON_SUCCESS", "").lower() == "true"):
        subj = f"[TRAVOO BACKUP] {result['status'].upper()} — {db_name}"
        body = f"Backup status: {result['status']}\nFile: {result['file']}\nCollections: {result['collections']}\nDocuments: {result['documents']}\nSize: {result['size_bytes']} bytes\nError: {result['error'] or 'None'}"
        try:
            asyncio.run(send_email_quietly(to=alert_to, subject=subj, html=f"<pre>{body}</pre>", text=body))
        except Exception:
            pass

    return result


def main():
    p = argparse.ArgumentParser(description="Run a Travoo MongoDB backup")
    p.add_argument("--db", default=os.environ.get("DB_NAME", "travoo"))
    p.add_argument("--out", default=str(ROOT / "backups"))
    p.add_argument("--retention-days", type=int, default=int(os.environ.get("BACKUP_RETENTION_DAYS", "14")))
    args = p.parse_args()
    res = run_backup(os.environ["MONGO_URL"], args.db, Path(args.out), args.retention_days)
    print(res)
    if res["status"] != "success":
        sys.exit(1)


if __name__ == "__main__":
    main()
