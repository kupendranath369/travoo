"""Safe MongoDB Restore Script for Travoo (Section 13).

Safety Policy:
- Refuses to overwrite the production database (DB_NAME / 'travoo') unless
  --confirm-production is explicitly provided.
- Always test restoration first against a separate development/test database, e.g.:
    python backend/scripts/restore_db.py --archive backups/travoo_backup_xxx.json.gz --target-db travoo_restore_test
"""

from __future__ import annotations

import argparse
import gzip
import os
import sys
from pathlib import Path

from bson import json_util
from dotenv import load_dotenv
from pymongo import MongoClient

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")


def restore_backup(
    mongo_url: str,
    archive_path: Path,
    target_db: str,
    confirm_production: bool = False,
    drop_existing: bool = True,
) -> dict:
    prod_db = os.environ.get("DB_NAME", "travoo")
    if target_db in (prod_db, "travoo") and not confirm_production:
        raise RuntimeError(
            f"SAFETY BLOCK: Refusing to restore into production database '{target_db}'. "
            "Test restoration on a separate database (e.g. --target-db travoo_restore_test) "
            "or explicitly pass --confirm-production for an intentional production recovery."
        )
    if not archive_path.exists():
        raise FileNotFoundError(f"Backup archive not found: {archive_path}")

    with gzip.open(archive_path, "rt", encoding="utf-8") as fh:
        bundle = json_util.loads(fh.read())

    data: dict[str, list] = bundle.get("data", {})
    client = MongoClient(mongo_url, serverSelectionTimeoutMS=15000)
    db = client[target_db]
    restored_collections = 0
    restored_docs = 0
    try:
        for col_name, docs in data.items():
            if drop_existing:
                db[col_name].drop()
            if docs:
                db[col_name].insert_many(docs, ordered=False)
                restored_docs += len(docs)
            restored_collections += 1
    finally:
        client.close()

    return {
        "status": "restored",
        "target_db": target_db,
        "collections": restored_collections,
        "documents": restored_docs,
    }


def main():
    p = argparse.ArgumentParser(description="Safely restore a Travoo MongoDB backup archive")
    p.add_argument("--archive", required=True, help="Path to .json.gz backup archive")
    p.add_argument("--target-db", required=True, help="Target MongoDB database name (use a separate dev DB for testing)")
    p.add_argument("--confirm-production", action="store_true", help="Required only for intentional production recovery")
    args = p.parse_args()
    res = restore_backup(os.environ["MONGO_URL"], Path(args.archive), args.target_db, args.confirm_production)
    print(res)


if __name__ == "__main__":
    main()
