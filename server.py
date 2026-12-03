import hashlib
import hmac
import http.cookies
import http.server
import json
import os
import secrets
import threading
import time
import urllib.parse


DIR_PATH = os.path.dirname(os.path.abspath(__file__))


def load_dotenv(env_path):
    """Load KEY=VALUE pairs from .env without overriding existing environment variables."""
    if not os.path.exists(env_path):
        return
    try:
        with open(env_path, "r", encoding="utf-8") as f:
            for raw_line in f:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                key = key.strip()
                value = value.strip()
                if len(value) >= 2 and (
                    (value[0] == '"' and value[-1] == '"')
                    or (value[0] == "'" and value[-1] == "'")
                ):
                    value = value[1:-1]
                if key:
                    os.environ.setdefault(key, value)
    except OSError:
        pass


load_dotenv(os.path.join(DIR_PATH, ".env"))

HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "8080"))
DATA_DIR = os.environ.get("DATA_DIR", DIR_PATH)
os.makedirs(DATA_DIR, exist_ok=True)

DATA_FILE = os.path.join(DATA_DIR, "database.json")
BACKUP_FILE = os.path.join(DATA_DIR, "database.backup.json")
SECRET_FILE = os.path.join(DATA_DIR, ".session_secret")
MAX_BODY_BYTES = 16 * 1024 * 1024
COOKIE_NAME = "sms_session"
SESSION_MAX_AGE = 2592000  # 30 days

STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
    "/logo.png": ("logo.png", "image/png"),
}

EMPTY_DB = {"events": [], "sharaf": [], "khidmatguzaar": [], "allocations": []}

db_lock = threading.Lock()
secret_lock = threading.Lock()


def get_session_secret():
    """Return a persistent 32-byte hex secret stored in DATA_DIR."""
    with secret_lock:
        if os.path.exists(SECRET_FILE):
            try:
                with open(SECRET_FILE, "r", encoding="utf-8") as f:
                    existing = f.read().strip()
                if existing:
                    return existing
            except OSError:
                pass
        secret = secrets.token_hex(32)
        tmp_path = f"{SECRET_FILE}.tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            f.write(secret)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, SECRET_FILE)
        return secret


def get_app_password():
    """Return configured passcode from environment, or None if unset."""
    pw = os.environ.get("APP_PASSWORD", "").strip()
    return pw if pw else None


def expected_session_token():
    """Derive the active HMAC session token from the persistent secret and APP_PASSWORD."""
    pw = get_app_password()
    if not pw:
        return None
    secret = get_session_secret()
    pw_digest = hashlib.sha256(pw.encode("utf-8")).digest()
    return hmac.new(secret.encode("utf-8"), pw_digest, hashlib.sha256).hexdigest()


def is_valid_db_payload(obj):
    """Validate top-level structure of database.json."""
    if not isinstance(obj, dict):
        return False
    for key in ("events", "sharaf", "khidmatguzaar", "allocations"):
        if key not in obj or not isinstance(obj[key], list):
            return False
    return True


def atomic_write_bytes(target_path, raw_bytes):
    """Write bytes atomically via a temporary file and os.replace."""
    tmp_path = f"{target_path}.tmp.{os.getpid()}.{threading.get_ident()}"
    with open(tmp_path, "wb") as f:
        f.write(raw_bytes)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp_path, target_path)


class CustomHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        print(f"[{self.address_string()}] {format % args}")

    def send_common_headers(self, content_type, extra_headers=None):
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("X-Content-Type-Options", "nosniff")
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)

    def send_json(self, status_code, payload, extra_headers=None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_common_headers("application/json; charset=utf-8", extra_headers)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def read_json_body(self):
        raw_len = self.headers.get("Content-Length")
        if raw_len is None:
            return None, (400, "Missing Content-Length")
        try:
            content_length = int(raw_len)
        except ValueError:
            return None, (400, "Invalid Content-Length")
        if content_length < 0 or content_length > MAX_BODY_BYTES:
            return None, (413, "Payload too large")
        raw = self.rfile.read(content_length)
        try:
            return json.loads(raw.decode("utf-8")), None
        except (UnicodeDecodeError, json.JSONDecodeError):
            return None, (400, "Invalid JSON payload")

    def is_authenticated(self):
        expected = expected_session_token()
        if not expected:
            return False
        cookie_header = self.headers.get("Cookie", "")
        if not cookie_header:
            return False
        jar = http.cookies.SimpleCookie()
        try:
            jar.load(cookie_header)
        except http.cookies.CookieError:
            return False
        morsel = jar.get(COOKIE_NAME)
        if not morsel:
            return False
        return hmac.compare_digest(morsel.value, expected)

    def build_session_cookie(self, value, max_age):
        parts = [
            f"{COOKIE_NAME}={value}",
            "HttpOnly",
            "SameSite=Lax",
            "Path=/",
            f"Max-Age={max_age}",
        ]
        if self.headers.get("X-Forwarded-Proto", "").lower() == "https":
            parts.append("Secure")
        return "; ".join(parts)

    def serve_static(self, path):
        entry = STATIC_FILES.get(path)
        if not entry:
            self.send_json(404, {"error": "Not Found"})
            return
        filename, content_type = entry
        file_path = os.path.join(DIR_PATH, filename)
        if not os.path.isfile(file_path):
            self.send_json(404, {"error": "Not Found"})
            return
        with open(file_path, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_common_headers(content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def handle_get_data(self):
        if not self.is_authenticated():
            self.send_json(401, {"error": "Unauthorized"})
            return
        with db_lock:
            for candidate in (DATA_FILE, BACKUP_FILE):
                if os.path.exists(candidate):
                    try:
                        with open(candidate, "rb") as f:
                            raw = f.read()
                        parsed = json.loads(raw.decode("utf-8"))
                        if is_valid_db_payload(parsed):
                            self.send_response(200)
                            self.send_common_headers("application/json; charset=utf-8")
                            self.send_header("Content-Length", str(len(raw)))
                            self.end_headers()
                            if self.command != "HEAD":
                                self.wfile.write(raw)
                            return
                    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
                        continue
            self.send_json(200, EMPTY_DB)

    def do_HEAD(self):
        path = urllib.parse.urlsplit(self.path).path
        if path in STATIC_FILES:
            self.serve_static(path)
        elif path == "/api/health":
            self.send_json(200, {"ok": True})
        else:
            self.send_json(404, {"error": "Not Found"})

    def do_GET(self):
        path = urllib.parse.urlsplit(self.path).path
        if path == "/api/health":
            self.send_json(200, {"ok": True})
        elif path == "/api/auth/status":
            self.send_json(200, {"authenticated": self.is_authenticated()})
        elif path == "/api/data":
            self.handle_get_data()
        else:
            self.serve_static(path)

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if path == "/api/auth/login":
            pw = get_app_password()
            if not pw:
                self.send_json(503, {"error": "Server password not configured"})
                return
            payload, err = self.read_json_body()
            if err:
                self.send_json(err[0], {"error": err[1]})
                return
            submitted = payload.get("password", "") if isinstance(payload, dict) else ""
            if not isinstance(submitted, str):
                submitted = ""
            if hmac.compare_digest(submitted.encode("utf-8"), pw.encode("utf-8")):
                token = expected_session_token()
                cookie = self.build_session_cookie(token, SESSION_MAX_AGE)
                self.send_json(200, {"ok": True}, extra_headers=[("Set-Cookie", cookie)])
            else:
                time.sleep(0.25)
                self.send_json(401, {"error": "Incorrect passcode. Please try again."})
        elif path == "/api/auth/logout":
            cookie = self.build_session_cookie("", 0)
            self.send_json(200, {"ok": True}, extra_headers=[("Set-Cookie", cookie)])
        elif path == "/api/data":
            if not self.is_authenticated():
                self.send_json(401, {"error": "Unauthorized"})
                return
            payload, err = self.read_json_body()
            if err:
                self.send_json(err[0], {"error": err[1]})
                return
            if not is_valid_db_payload(payload):
                self.send_json(400, {"error": "Invalid database payload"})
                return
            serialized = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            with db_lock:
                if os.path.exists(DATA_FILE):
                    try:
                        with open(DATA_FILE, "rb") as f:
                            prev_raw = f.read()
                        prev_parsed = json.loads(prev_raw.decode("utf-8"))
                        if is_valid_db_payload(prev_parsed):
                            atomic_write_bytes(BACKUP_FILE, prev_raw)
                    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
                        pass
                atomic_write_bytes(DATA_FILE, serialized)
            self.send_json(200, {"success": True})
        else:
            self.send_json(404, {"error": "Not Found"})


class ReusableThreadingHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def start_optional_port80():
    """Listen on port 80 in production containers in case reverse proxy routes to 80."""
    try:
        srv80 = ReusableThreadingHTTPServer((HOST, 80), CustomHandler)
        print(f"Safar Mubarak Sharaf also listening on http://{HOST}:80")
        srv80.serve_forever()
    except OSError as exc:
        print(f"Optional port 80 listener skipped: {exc}")


if __name__ == "__main__":
    if os.environ.get("PRODUCTION") == "1" and PORT != 80:
        t = threading.Thread(target=start_optional_port80, daemon=True)
        t.start()

    with ReusableThreadingHTTPServer((HOST, PORT), CustomHandler) as httpd:
        print(f"Server starting at http://{HOST}:{PORT}")
        print(f"Data will be saved to: {DATA_FILE}")
        httpd.serve_forever()
