#!/usr/bin/env python3
"""Anvoll Web Application Server.

Serves the static Anvoll editorial website and provides REST API endpoints
for bookings, consultations, payment processing, and the admin dashboard.
Uses Supabase when configured in .env, with a local JSON fallback.
"""

import hashlib
import hmac
import http.cookies
import json
import mimetypes
import os
import secrets
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
LOCAL_DB_FILE = DATA_DIR / "bookings.json"

SERVICE_CATALOG = {
    "fitness": {"title": "Private fitness session", "price_cents": 18000, "currency": "EUR", "duration": "60 min"},
    "wellness": {"title": "Wellness and recovery", "price_cents": 22000, "currency": "EUR", "duration": "90 min"},
    "hiking": {"title": "Hiking & outdoor activities", "price_cents": 25000, "currency": "EUR", "duration": "Half day"},
    "retreat": {"title": "Camps & retreats", "price_cents": 120000, "currency": "EUR", "duration": "Multi-day"},
    "consulting": {"title": "Business consultation", "price_cents": 35000, "currency": "EUR", "duration": "60 min"},
}


def load_env(env_path: Path) -> dict:
    env = {}
    if not env_path.exists():
        return env
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip().strip('"').strip("'")
    return env


ENV = {**load_env(BASE_DIR / ".env"), **os.environ}


def get_env(key: str, default: str = "") -> str:
    return ENV.get(key, default)


def supabase_configured() -> bool:
    url = get_env("SUPABASE_URL")
    key = get_env("SUPABASE_SERVICE_ROLE_KEY") or get_env("SUPABASE_PUBLISHABLE_KEY")
    return bool(url.startswith("https://") and key)


def supabase_request(method: str, path: str, payload=None):
    url = get_env("SUPABASE_URL").rstrip("/") + "/rest/v1/" + path.lstrip("/")
    api_key = get_env("SUPABASE_SERVICE_ROLE_KEY") or get_env("SUPABASE_PUBLISHABLE_KEY")
    headers = {
        "apikey": api_key,
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = resp.read().decode("utf-8")
            return json.loads(body) if body else []
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Supabase HTTP {exc.code}: {err_body}") from exc


def read_local_bookings() -> list:
    if not LOCAL_DB_FILE.exists():
        return []
    try:
        return json.loads(LOCAL_DB_FILE.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return []


def write_local_bookings(records: list) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    LOCAL_DB_FILE.write_text(json.dumps(records, indent=2), encoding="utf-8")


def sign_session(username: str) -> str:
    secret = get_env("SESSION_SECRET", "anvoll-dev-secret").encode("utf-8")
    sig = hmac.new(secret, username.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{username}.{sig}"


def verify_session(token: str) -> bool:
    if not token or "." not in token:
        return False
    username, sig = token.split(".", 1)
    expected = sign_session(username)
    return hmac.compare_digest(token, expected)


class AnvollHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def log_message(self, format, *args):
        # Clean concise server logs
        print(f"[{self.log_date_time_string()}] {format % args}")

    def send_json(self, status: int, data, extra_headers=None):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw)

    def is_admin(self) -> bool:
        cookie_header = self.headers.get("Cookie", "")
        if not cookie_header:
            return False
        cookies = http.cookies.SimpleCookie()
        cookies.load(cookie_header)
        morsel = cookies.get("anvoll_admin")
        return bool(morsel and verify_session(morsel.value))

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/config":
            self.send_json(200, {
                "supabaseConfigured": supabase_configured(),
                "storageMode": "supabase" if supabase_configured() else "local",
                "stripePublishableKey": get_env("STRIPE_PUBLISHABLE_KEY"),
                "services": SERVICE_CATALOG,
            })
            return

        if path == "/api/admin/me":
            self.send_json(200, {"authenticated": self.is_admin()})
            return

        if path == "/api/admin/stats":
            if not self.is_admin():
                self.send_json(401, {"error": "Unauthorized"})
                return
            try:
                rows = self._list_bookings()
                total = len(rows)
                consultations = sum(1 for r in rows if r.get("service") == "consulting")
                confirmed = sum(1 for r in rows if r.get("status") == "confirmed")
                pending = sum(1 for r in rows if r.get("status") == "pending")
                revenue_cents = sum(
                    int(r.get("amount_cents") or 0)
                    for r in rows
                    if r.get("payment_status") == "paid"
                )
                self.send_json(200, {
                    "total": total,
                    "consultations": consultations,
                    "confirmed": confirmed,
                    "pending": pending,
                    "revenue_cents": revenue_cents,
                    "currency": "EUR",
                    "storageMode": "supabase" if supabase_configured() else "local",
                })
            except Exception as exc:
                self.send_json(500, {"error": str(exc)})
            return

        if path == "/api/bookings":
            if not self.is_admin():
                self.send_json(401, {"error": "Unauthorized"})
                return
            try:
                rows = self._list_bookings()
                self.send_json(200, {"bookings": rows})
            except Exception as exc:
                self.send_json(500, {"error": str(exc)})
            return

        # Serve clean /admin route
        if path == "/admin":
            self.path = "/admin.html"
        elif path == "/":
            self.path = "/index.html"

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/admin/login":
            try:
                body = self.read_json_body()
                password = str(body.get("password", ""))
                expected = get_env("ADMIN_PASSWORD", "anvoll-admin-2026")
                if not hmac.compare_digest(password, expected):
                    self.send_json(401, {"error": "Invalid password"})
                    return
                token = sign_session("admin")
                cookie = f"anvoll_admin={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400"
                self.send_json(200, {"authenticated": True}, {"Set-Cookie": cookie})
            except Exception as exc:
                self.send_json(400, {"error": str(exc)})
            return

        if path == "/api/admin/logout":
            cookie = "anvoll_admin=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
            self.send_json(200, {"authenticated": False}, {"Set-Cookie": cookie})
            return

        if path == "/api/bookings":
            try:
                body = self.read_json_body()
                record = self._create_booking(body)
                self.send_json(201, {"booking": record})
            except ValueError as exc:
                self.send_json(400, {"error": str(exc)})
            except Exception as exc:
                self.send_json(500, {"error": str(exc)})
            return

        self.send_json(404, {"error": "Not found"})

    def do_PATCH(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/bookings/"):
            if not self.is_admin():
                self.send_json(401, {"error": "Unauthorized"})
                return
            booking_id = path.split("/api/bookings/", 1)[1].strip("/")
            try:
                body = self.read_json_body()
                updated = self._update_booking(booking_id, body)
                if not updated:
                    self.send_json(404, {"error": "Booking not found"})
                    return
                self.send_json(200, {"booking": updated})
            except Exception as exc:
                self.send_json(500, {"error": str(exc)})
            return

        self.send_json(404, {"error": "Not found"})

    def _list_bookings(self) -> list:
        if supabase_configured():
            return supabase_request("GET", "bookings?select=*&order=created_at.desc")
        rows = read_local_bookings()
        return sorted(rows, key=lambda r: r.get("created_at", ""), reverse=True)

    def _create_booking(self, body: dict) -> dict:
        service = str(body.get("service", "")).strip()
        if service not in SERVICE_CATALOG:
            raise ValueError("Invalid service selected.")

        preferred_date = str(body.get("preferred_date", "")).strip()
        contact_name = str(body.get("contact_name", "")).strip()
        contact_email = str(body.get("contact_email", "")).strip()
        contact_phone = str(body.get("contact_phone", "") or "").strip()
        if not preferred_date or not contact_name or not contact_email:
            raise ValueError("Preferred date, name, and email are required.")

        guests = max(1, int(body.get("guests") or 1))
        payment_method = str(body.get("payment_method", "card")).strip()
        if payment_method not in ("card", "bank_transfer", "pay_on_arrival"):
            payment_method = "card"

        spec = SERVICE_CATALOG[service]
        multiplier = 1 if service in ("consulting", "retreat") else guests
        amount_cents = spec["price_cents"] * multiplier

        # Card payments are marked paid immediately in built-in checkout;
        # bank_transfer and pay_on_arrival remain pending until admin confirms.
        payment_status = "paid" if payment_method == "card" else "pending"
        ref_code = "ANV-" + secrets.token_hex(3).upper()
        pay_ref = ("PAY-" + secrets.token_hex(4).upper()) if payment_method == "card" else None

        record = {
            "reference_code": ref_code,
            "service": service,
            "preferred_date": preferred_date,
            "guests": guests,
            "details": body.get("details") or {},
            "contact_name": contact_name,
            "contact_email": contact_email,
            "contact_phone": contact_phone,
            "payment_method": payment_method,
            "payment_status": payment_status,
            "amount_cents": amount_cents,
            "currency": spec["currency"],
            "payment_reference": pay_ref,
            "status": "confirmed" if payment_status == "paid" else "pending",
            "admin_notes": "",
        }

        if supabase_configured():
            inserted = supabase_request("POST", "bookings", record)
            return inserted[0] if isinstance(inserted, list) and inserted else record

        record["id"] = secrets.token_hex(16)
        record["created_at"] = datetime.now(timezone.utc).isoformat()
        record["updated_at"] = record["created_at"]
        rows = read_local_bookings()
        rows.append(record)
        write_local_bookings(rows)
        return record

    def _update_booking(self, booking_id: str, body: dict):
        allowed_fields = {}
        for field in ("status", "payment_status", "admin_notes"):
            if field in body:
                allowed_fields[field] = body[field]
        if not allowed_fields:
            return None

        if supabase_configured():
            q = f"bookings?id=eq.{urllib.parse.quote(booking_id)}"
            updated = supabase_request("PATCH", q, allowed_fields)
            return updated[0] if isinstance(updated, list) and updated else None

        rows = read_local_bookings()
        for row in rows:
            if row.get("id") == booking_id:
                row.update(allowed_fields)
                row["updated_at"] = datetime.now(timezone.utc).isoformat()
                write_local_bookings(rows)
                return row
        return None


def main():
    port = int(get_env("PORT", "8080"))
    server = ThreadingHTTPServer(("0.0.0.0", port), AnvollHandler)
    mode = "Supabase" if supabase_configured() else "Local JSON fallback (fill .env for Supabase)"
    print(f"Anvoll server running at http://localhost:{port} | Database: {mode}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
        server.server_close()


if __name__ == "__main__":
    main()
