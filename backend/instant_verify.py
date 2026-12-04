"""Instant driver & local-driver document verification engine.

Validates:
- User profile photo (uploaded image or verified HTTPS photo)
- Aadhaar number (12 digits, starts with 2-9, UIDAI Verhoeff checksum) + Aadhaar document uploaded
- Driving licence number (Indian Sarathi/Parivahan RTO format) + non-expired validity + Front & Back uploaded
- Vehicle RC number & RC document (when required for Carpool / Book a Car)

Rejects immediately if any required item is missing, incomplete, expired, or invalid.
"""

from __future__ import annotations

import hashlib
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

IST = timezone(timedelta(hours=5, minutes=30))

# Official Indian State/UT RTO codes
INDIAN_RTO_STATES = {
    "AN", "AP", "AR", "AS", "BR", "CG", "CH", "DD", "DL", "DN", "GA", "GJ",
    "HP", "HR", "JH", "JK", "KA", "KL", "LA", "LD", "MH", "ML", "MN", "MP",
    "MZ", "NL", "OD", "OR", "PB", "PY", "RJ", "SK", "TN", "TR", "TS", "UK",
    "UP", "WB",
}

# Verhoeff tables for UIDAI Aadhaar 12-digit checksum validation
_VERHOEFF_D = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 2, 3, 4, 0, 6, 7, 8, 9, 5),
    (2, 3, 4, 0, 1, 7, 8, 9, 5, 6),
    (3, 4, 0, 1, 2, 8, 9, 5, 6, 7),
    (4, 0, 1, 2, 3, 9, 5, 6, 7, 8),
    (5, 9, 8, 7, 6, 0, 4, 3, 2, 1),
    (6, 5, 9, 8, 7, 1, 0, 4, 3, 2),
    (7, 6, 5, 9, 8, 2, 1, 0, 4, 3),
    (8, 7, 6, 5, 9, 3, 2, 1, 0, 4),
    (9, 8, 7, 6, 5, 4, 3, 2, 1, 0),
)
_VERHOEFF_P = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 5, 7, 6, 2, 8, 3, 0, 9, 4),
    (5, 8, 0, 3, 7, 9, 6, 1, 4, 2),
    (8, 9, 1, 6, 0, 4, 3, 5, 2, 7),
    (9, 4, 5, 3, 1, 2, 6, 8, 7, 0),
    (4, 2, 8, 6, 5, 7, 3, 9, 0, 1),
    (2, 7, 9, 3, 8, 0, 6, 4, 1, 5),
    (7, 0, 4, 6, 9, 1, 3, 2, 5, 8),
)


def verhoeff_valid(digits: str) -> bool:
    if not digits or not digits.isdigit():
        return False
    c = 0
    for i, ch in enumerate(reversed(digits)):
        c = _VERHOEFF_D[c][_VERHOEFF_P[i % 8][int(ch)]]
    return c == 0


def clean_aadhaar(raw: Optional[str]) -> str:
    return re.sub(r"\D", "", raw or "")


def validate_aadhaar(raw: Optional[str]) -> tuple[bool, str, Optional[str]]:
    digits = clean_aadhaar(raw)
    if not digits:
        return False, "Aadhaar number is missing.", None
    if len(digits) != 12:
        return False, "Aadhaar number must be exactly 12 digits.", None
    if digits[0] in ("0", "1"):
        return False, "Invalid Aadhaar number (cannot start with 0 or 1).", None
    if len(set(digits)) == 1:
        return False, "Invalid Aadhaar number.", None
    if not verhoeff_valid(digits):
        return False, "Invalid Aadhaar number (failed UIDAI checksum verification).", None
    masked = f"XXXX-XXXX-{digits[-4:]}"
    return True, f"Valid Aadhaar ({masked})", masked


def hash_aadhaar(raw: Optional[str], salt: str = "") -> Optional[str]:
    digits = clean_aadhaar(raw)
    if len(digits) != 12:
        return None
    return hashlib.sha256(f"{salt}:{digits}".encode("utf-8")).hexdigest()


def validate_indian_dl(raw: Optional[str]) -> tuple[bool, str, str]:
    dl = re.sub(r"[\s\-/]", "", (raw or "").upper())
    if not dl:
        return False, "Driving licence number is missing.", ""
    if len(dl) < 10 or len(dl) > 18:
        return False, "Driving licence number must be 10–18 characters (e.g. KA0120200012345).", dl
    state = dl[:2]
    if state not in INDIAN_RTO_STATES:
        return False, f"Unrecognized Indian RTO state code '{state}' in driving licence.", dl
    if not re.fullmatch(r"[A-Z]{2}\d{2}(?:19|20)\d{2}\d{6,8}", dl) and not re.fullmatch(r"[A-Z]{2}\d{2}[A-Z0-9]{8,14}", dl):
        return False, "Invalid Indian driving licence format (expected e.g. KA0120200012345).", dl
    return True, f"Valid Indian Driving Licence ({dl})", dl


def validate_dl_expiry(raw: Optional[str]) -> tuple[bool, str]:
    s = (raw or "").strip()
    if not s:
        return False, "Driving licence expiry date is missing."
    if not re.fullmatch(r"\d{2}-\d{2}-\d{4}", s):
        return False, "Driving licence expiry must be in DD-MM-YYYY format."
    try:
        dt = datetime.strptime(s, "%d-%m-%Y").date()
    except ValueError:
        return False, "Invalid calendar date for driving licence expiry."
    today = datetime.now(IST).date()
    if dt < today:
        return False, f"Driving licence expired on {s}. Please renew before applying."
    return True, f"Valid until {s}"


def validate_indian_rc(raw: Optional[str]) -> tuple[bool, str, str]:
    rc = re.sub(r"[\s\-]", "", (raw or "").upper())
    if not rc:
        return False, "Vehicle RC number is missing.", ""
    if not re.fullmatch(r"[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{3,4}", rc) and not re.fullmatch(r"\d{2}BH\d{4}[A-Z]{1,2}", rc):
        return False, "Invalid Indian vehicle RC format (e.g. KA01AB1234 or 22BH1234AA).", rc
    return True, f"Valid Vehicle RC ({rc})", rc


def evaluate_instant_verification(
    *,
    user: dict[str, Any],
    files: list[dict[str, Any]],
    licence_no: Optional[str],
    licence_expiry: Optional[str],
    aadhaar_no: Optional[str],
    has_profile_file: bool = False,
    rc_no: Optional[str] = None,
    vehicle_name: Optional[str] = None,
    require_rc: bool = False,
    salt: str = "",
) -> dict[str, Any]:
    """Run all instant verification checks and return a structured pass/reject report."""
    checks: list[dict[str, Any]] = []
    errors: list[str] = []

    def add(key: str, label: str, ok: bool, detail: str):
        checks.append({"key": key, "label": label, "ok": ok, "detail": detail})
        if not ok:
            errors.append(f"{label}: {detail}")

    # 1. User Profile Photo
    pic = (user.get("picture") or "").strip()
    photo_ok = bool(has_profile_file or (pic.startswith("https://") and len(pic) > 12))
    add(
        "user_photo",
        "User Profile Photo",
        photo_ok,
        "Clear profile photo on file" if photo_ok else "Upload your profile photo in Profile before verification.",
    )

    # 2. Aadhaar Card Document
    file_kinds = {f.get("kind") for f in files if not f.get("deleted")}
    aadhaar_doc_ok = "id_proof" in file_kinds
    add(
        "id_proof",
        "Aadhaar Card Document",
        aadhaar_doc_ok,
        "Aadhaar card uploaded" if aadhaar_doc_ok else "Upload your Aadhaar card photo/PDF.",
    )

    # 3. Aadhaar Number (12 digits + UIDAI Verhoeff checksum)
    aa_ok, aa_detail, aa_masked = validate_aadhaar(aadhaar_no)
    add("aadhaar_no", "Aadhaar Number", aa_ok, aa_detail)

    # 4. Driving Licence Front & Back Documents
    dl_front_ok = "licence_front" in file_kinds or "licence" in file_kinds
    dl_back_ok = "licence_back" in file_kinds or "licence" in file_kinds
    dl_docs_ok = dl_front_ok and dl_back_ok
    missing_dl = []
    if not dl_front_ok:
        missing_dl.append("front")
    if not dl_back_ok:
        missing_dl.append("back")
    add(
        "licence_docs",
        "Driving Licence Photos",
        dl_docs_ok,
        "Front & back uploaded" if dl_docs_ok else f"Upload driving licence {' and '.join(missing_dl)} photo.",
    )

    # 5. Driving Licence Number
    dl_ok, dl_detail, dl_clean = validate_indian_dl(licence_no)
    add("licence_no", "Driving Licence Number", dl_ok, dl_detail)

    # 6. Driving Licence Expiry
    exp_ok, exp_detail = validate_dl_expiry(licence_expiry)
    add("licence_expiry", "Driving Licence Validity", exp_ok, exp_detail)

    # 7. Vehicle RC (when required)
    rc_clean = ""
    if require_rc:
        rc_doc_ok = "rc" in file_kinds
        add("rc_doc", "Vehicle RC Document", rc_doc_ok, "RC document uploaded" if rc_doc_ok else "Upload your vehicle RC photo/PDF.")
        rc_ok, rc_detail, rc_clean = validate_indian_rc(rc_no)
        add("rc_no", "Vehicle RC Number", rc_ok, rc_detail)
        vname_ok = bool((vehicle_name or "").strip() and len((vehicle_name or "").strip()) >= 2)
        add("vehicle_name", "Vehicle Name", vname_ok, (vehicle_name or "").strip() if vname_ok else "Enter your vehicle make & model.")

    passed = len(errors) == 0
    return {
        "passed": passed,
        "decision": "approved" if passed else "rejected",
        "checks": checks,
        "errors": errors,
        "aadhaar_masked": aa_masked,
        "aadhaar_hash": hash_aadhaar(aadhaar_no, salt) if aa_ok else None,
        "licence_clean": dl_clean,
        "rc_clean": rc_clean,
    }
