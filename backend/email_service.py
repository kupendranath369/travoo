"""Transactional email via SMTP (Gmail/custom SMTP) or Emergent's managed email integration."""
import asyncio
import ipaddress
import logging
import os
import re
import smtplib
import uuid
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse

import httpx
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")
logger = logging.getLogger("travoo")

EMAIL_BASE_URL = "https://integrations.emergentagent.com"


class EmailNotConfigured(Exception):
    pass


class EmailSendFailed(Exception):
    pass


def _smtp_configured() -> bool:
    return bool(os.environ.get("SMTP_HOST", "").strip() and os.environ.get("SMTP_USER", "").strip() and os.environ.get("SMTP_PASS", "").strip())


def _emergent_configured() -> bool:
    return bool(os.environ.get("EMERGENT_EMAIL_KEY", "").strip() and os.environ.get("EMAIL_FROM_NAME", "").strip())


def email_configured() -> bool:
    return _smtp_configured() or _emergent_configured()


def _send_smtp_sync(to: str, subject: str, html: str, text: str = "") -> str:
    host = os.environ["SMTP_HOST"].strip()
    port = int(os.environ.get("SMTP_PORT", "587").strip() or "587")
    user = os.environ["SMTP_USER"].strip()
    password = os.environ["SMTP_PASS"].strip()
    from_name = os.environ.get("EMAIL_FROM_NAME", "Travoo").strip() or "Travoo"
    from_addr = os.environ.get("EMAIL_FROM", "").strip() or user
    reply_to = os.environ.get("EMAIL_REPLY_TO", "").strip()

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = formataddr((from_name, from_addr))
    msg["To"] = to
    if reply_to:
        msg["Reply-To"] = reply_to
    plain = text or re.sub(r"<[^>]+>", " ", html)
    msg.attach(MIMEText(plain, "plain", "utf-8"))
    msg.attach(MIMEText(html, "html", "utf-8"))

    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=20) as srv:
            srv.login(user, password)
            srv.sendmail(from_addr, [to], msg.as_string())
    else:
        with smtplib.SMTP(host, port, timeout=20) as srv:
            srv.ehlo()
            srv.starttls()
            srv.ehlo()
            srv.login(user, password)
            srv.sendmail(from_addr, [to], msg.as_string())
    return f"smtp_{uuid.uuid4().hex[:12]}"


_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = ("reply with your password", "reply with the code", "send your password", "cvv",
             "send us your password", "enter your password below", "confirm your card number",
             "your full card number", "seed phrase", "recovery phrase", "verify your card",
             "social security number", "confirm your bank details")
_HOSTISH = re.compile(r"\b(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})", re.I)


def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == s or host.endswith("." + s) for s in _SHORTENERS)


def _same_site(shown: str, real: str) -> bool:
    return shown == real or real.endswith("." + shown) or shown.endswith("." + real)


class _EmailScan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.urls, self.anchors = set(), [], []
        self._href, self._text = None, []

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag.lower())
        self.urls += [v for k, v in attrs if k.lower() in ("href", "src") and v]
        if tag.lower() == "a":
            self._href = dict((k.lower(), v) for k, v in attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, "".join(self._text)))
            self._href, self._text = None, []


def _assert_safe_email(subject: str, html: str) -> None:
    scan = _EmailScan()
    scan.feed(html)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email (G2)")
    body = f"{subject}\n{html}".lower()
    for p in _CRED_ASK:
        if p in body:
            raise ValueError(f"Email asks the recipient for credentials: {p!r} (G2)")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://") and not low.startswith(("http://localhost", "http://127.0.0.1")):
            raise ValueError(f"Email links/assets must be absolute https: {url!r} (G3)")
        host = urlparse(low).hostname or ""
        if host not in ("localhost", "127.0.0.1") and (not _host_ok(host) or urlparse(low).username is not None):
            raise ValueError(f"Shortened, numeric-host or credential-bearing URL: {url!r} (G3)")
    for href, text in scan.anchors:
        real = urlparse(href.strip().lower()).hostname or ""
        if not real:
            continue
        for m in _HOSTISH.finditer(text):
            if not _same_site(m.group(1).lower(), real):
                raise ValueError(f"Anchor text {m.group(1)!r} ≠ real link host {real!r} (G3)")


async def send_email(*, to: str, subject: str, html: str, text: str = "", idempotency_key: str = "") -> str:
    """Send one email via SMTP (if configured) or Emergent Email API. Returns provider id."""
    if not email_configured():
        logger.warning("Email not configured: set SMTP_HOST/SMTP_USER/SMTP_PASS (or EMERGENT_EMAIL_KEY) in backend/.env")
        raise EmailNotConfigured()
    try:
        _assert_safe_email(subject, html)
    except ValueError as exc:
        logger.error("Email blocked by safety check: %s", exc)
        raise EmailSendFailed(str(exc)) from exc
    if _smtp_configured():
        try:
            email_id = await asyncio.to_thread(_send_smtp_sync, to, subject, html, text)
            logger.info("SMTP email sent id=%s to=%s subject=%s", email_id, to, subject)
            return email_id
        except Exception as exc:
            logger.error("SMTP email send failed to %s: %s", to, exc)
            if not _emergent_configured():
                raise EmailSendFailed(str(exc)) from exc
    payload = {"to": [to], "subject": subject, "html": html, "from_name": os.environ["EMAIL_FROM_NAME"].strip()}
    reply_to = os.environ.get("EMAIL_REPLY_TO", "").strip()
    if reply_to:
        payload["contact_email"] = reply_to
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(f"{EMAIL_BASE_URL}/api/v1/email/send",
                                     headers={"X-Email-Key": os.environ["EMERGENT_EMAIL_KEY"].strip()}, json=payload)
        resp.raise_for_status()
    except httpx.HTTPStatusError as exc:
        try:
            body = exc.response.json()
        except ValueError:
            body = {}
        if body.get("code") in ("insufficient_credits", "integration_disabled", "daily_limit_reached"):
            logger.warning("Email paused: %s (%s): %s", body.get("code"), exc.response.status_code, body.get("message", ""))
        else:
            logger.error("Email send failed to %s: %s %s", to, exc.response.status_code, exc.response.text[:300])
        raise EmailSendFailed(str(exc)) from exc
    except Exception as exc:
        logger.error("Email send error to %s: %s", to, exc)
        raise EmailSendFailed(str(exc)) from exc
    email_id = (resp.json() or {}).get("id")
    if not email_id:
        logger.error("Email provider returned no id for %s", to)
        raise EmailSendFailed("No id returned by provider")
    logger.info("Email accepted id=%s to=%s subject=%s", email_id, to, subject)
    return email_id


async def send_email_quietly(**kw) -> bool:
    """Best-effort notification email (status updates). Never raises."""
    try:
        await send_email(**kw)
        return True
    except Exception:
        return False
