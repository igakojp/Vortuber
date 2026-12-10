#!/usr/bin/env python3
"""VorTuber launcher.

Double-click this file (or start.bat on Windows) to start VorTuber.

What it does:
  1. Downloads the browser libraries and tracking models once into ./vendor
     and checks every file against a pinned SHA-256 hash.
  2. Starts a small web server on 127.0.0.1 only (not reachable from other PCs).
  3. Opens the VorTuber control window.

Camera and microphone data never leave your PC: tracking runs inside the
control window, and only the avatar pose numbers are passed to the OBS page
through this local server.

Uses only the Python standard library (Python 3.9+).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

APP_NAME = "VorTuber"
VERSION = "0.1.0"

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "web"
VENDOR_DIR = ROOT / "vendor"
AVATAR_DIR = ROOT / "avatars"
USER_DIR = ROOT / "user-data"
SETTINGS_FILE = USER_DIR / "settings.json"

HOST = "127.0.0.1"
DEFAULT_PORT = 8787

MAX_BODY = 256 * 1024  # bytes; pose and settings messages are small

# Official Vortex API. Only public data is read; no login, cookies or tokens are ever sent.
VORTEX_API = "https://playvortex.io/api"
CACHE_DIR = USER_DIR / "cache"

_NPM = "https://cdn.jsdelivr.net/npm"
_MODELS = "https://storage.googleapis.com/mediapipe-models"

# (download URL, path under ./vendor, sha256)
VENDOR_FILES = [
    (f"{_NPM}/three@0.170.0/build/three.module.min.js",
     "three/three.module.min.js",
     "08fd7545d13d2c7fb65ab691530a802dafefd638596501854f267d0fb13c39e7"),
    (f"{_NPM}/three@0.170.0/examples/jsm/loaders/GLTFLoader.js",
     "three/addons/loaders/GLTFLoader.js",
     "45139faddd5aaf48ed2d62203d976e5cbd703db1a592de40527f9f6cf58abd44"),
    (f"{_NPM}/three@0.170.0/examples/jsm/utils/BufferGeometryUtils.js",
     "three/addons/utils/BufferGeometryUtils.js",
     "c25b7930e570e9ec56173cd3b866ec8d2e10016630db3937efb439daf1cedbf6"),
    (f"{_NPM}/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs",
     "mediapipe/vision_bundle.mjs",
     "92ba6016fd0fc8bbce237086dec6212f72a03b06d0a5ecfdc71ddc724ccdbabb"),
    (f"{_NPM}/@mediapipe/tasks-vision@0.10.18/wasm/vision_wasm_internal.js",
     "mediapipe/wasm/vision_wasm_internal.js",
     "2b120e1c7272905719f7893e5f09e033ead468b46b510e6b490d93e3d94ec69c"),
    (f"{_NPM}/@mediapipe/tasks-vision@0.10.18/wasm/vision_wasm_internal.wasm",
     "mediapipe/wasm/vision_wasm_internal.wasm",
     "35d67ac01df034a04a38cb0533d6438595bcc65c485aed61dd47c86c6c3839cd"),
    (f"{_NPM}/@mediapipe/tasks-vision@0.10.18/wasm/vision_wasm_nosimd_internal.js",
     "mediapipe/wasm/vision_wasm_nosimd_internal.js",
     "d206ba4e27c42a5863b4001c6d9366345f4507979cd6efd087a149ef7781ccd3"),
    (f"{_NPM}/@mediapipe/tasks-vision@0.10.18/wasm/vision_wasm_nosimd_internal.wasm",
     "mediapipe/wasm/vision_wasm_nosimd_internal.wasm",
     "17c2bff095305fcae98faa0817cbf72f13df9baf76f2067992a8624ef54d18cb"),
    (f"{_MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
     "models/face_landmarker.task",
     "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"),
    (f"{_MODELS}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
     "models/pose_landmarker_lite.task",
     "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a"),
]

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".wasm": "application/wasm",
    ".task": "application/octet-stream",
    ".glb": "model/gltf-binary",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
}


def log(msg: str) -> None:
    print(f"[{APP_NAME}] {msg}", flush=True)


# --------------------------------------------------------------------------
# Vendor files (offline cache with integrity check)
# --------------------------------------------------------------------------

def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_vendor_files() -> bool:
    """Download missing vendor files. Returns True when all files are valid."""
    ok = True
    for url, rel, expected in VENDOR_FILES:
        dest = VENDOR_DIR / rel
        if dest.is_file() and sha256_of(dest) == expected:
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(dest.suffix + ".part")
        log(f"Downloading {rel} ...")
        try:
            req = urllib.request.Request(url, headers={"User-Agent": f"{APP_NAME}/{VERSION}"})
            with urllib.request.urlopen(req, timeout=60) as resp, tmp.open("wb") as out:
                shutil.copyfileobj(resp, out)
        except OSError as exc:
            log(f"  Could not download {rel}: {exc}")
            tmp.unlink(missing_ok=True)
            ok = False
            continue
        actual = sha256_of(tmp)
        if actual != expected:
            log(f"  Integrity check FAILED for {rel} (got {actual[:12]}...). File discarded.")
            tmp.unlink(missing_ok=True)
            ok = False
            continue
        os.replace(tmp, dest)
    return ok


# --------------------------------------------------------------------------
# Shared state between the control page and OBS pages
# --------------------------------------------------------------------------

class Hub:
    """Holds the latest settings and fans pose frames out to OBS pages."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.clients: set[queue.Queue] = set()
        self.settings: dict = self._load_settings()
        self.last_pose: str | None = None

    @staticmethod
    def _load_settings() -> dict:
        try:
            data = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    def save_settings(self, data: dict) -> None:
        with self.lock:
            self.settings = data
        USER_DIR.mkdir(parents=True, exist_ok=True)
        tmp = SETTINGS_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
        os.replace(tmp, SETTINGS_FILE)
        self.broadcast("settings", json.dumps(data))

    def subscribe(self) -> queue.Queue:
        q: queue.Queue = queue.Queue(maxsize=8)
        with self.lock:
            self.clients.add(q)
        return q

    def unsubscribe(self, q: queue.Queue) -> None:
        with self.lock:
            self.clients.discard(q)

    def broadcast(self, event: str, data: str) -> None:
        if event == "pose":
            self.last_pose = data
        with self.lock:
            clients = list(self.clients)
        for q in clients:
            try:
                q.put_nowait((event, data))
            except queue.Full:
                # Slow client: drop its oldest frame so it always gets fresh data.
                try:
                    q.get_nowait()
                    q.put_nowait((event, data))
                except (queue.Empty, queue.Full):
                    pass


HUB = Hub()


# --------------------------------------------------------------------------
# Vortex outfits (fetched by user ID, cached for offline use)
# --------------------------------------------------------------------------

_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
_TYPE = re.compile(r"^[a-z_]{1,32}$")


def _int_id(v) -> int | None:
    return v if isinstance(v, int) and not isinstance(v, bool) and 0 < v < 10**15 else None


def clean_outfit(data) -> dict:
    """Keep only the known outfit fields, with checked types (the page trusts this)."""
    if not isinstance(data, dict):
        raise ValueError("outfit is not a JSON object")
    items = []
    for it in data.get("items") or []:
        if isinstance(it, dict) and _int_id(it.get("id")) and isinstance(it.get("type"), str) \
                and _TYPE.match(it["type"]):
            name = it.get("name") if isinstance(it.get("name"), str) else ""
            items.append({"id": it["id"], "name": name[:100], "type": it["type"]})
    colors = [c for c in data.get("body_colors") or [] if isinstance(c, str) and _COLOR.match(c)]
    body = data.get("body_type")
    return {
        "shirt_id": _int_id(data.get("shirt_id")),
        "pant_id": _int_id(data.get("pant_id")),
        "face_id": _int_id(data.get("face_id")),
        "body_type": body if body in ("male", "female") else "male",
        "body_colors": colors[:6],
        "accessory_ids": [i for i in (data.get("accessory_ids") or []) if _int_id(i)][:50],
        "items": items[:60],
    }


def fetch_outfit(user_id: str, api: str) -> dict:
    """Fetch a user's outfit from Vortex; fall back to the offline cache."""
    cache = CACHE_DIR / f"outfit-{user_id}.json"
    try:
        req = urllib.request.Request(
            f"{api}/users/{user_id}/outfit",
            headers={"User-Agent": f"{APP_NAME}/{VERSION}", "Accept": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read(MAX_BODY + 1)
        if len(raw) > MAX_BODY:
            raise ValueError("response too large")
        outfit = clean_outfit(json.loads(raw))
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(outfit), encoding="utf-8")
        return {"ok": True, "cached": False, "outfit": outfit}
    except (OSError, ValueError) as exc:
        if cache.is_file():
            try:
                outfit = clean_outfit(json.loads(cache.read_text(encoding="utf-8")))
                return {"ok": True, "cached": True, "outfit": outfit, "error": str(exc)}
            except ValueError:
                pass
        return {"ok": False, "error": str(exc)}


MAX_IMAGE = 4 * 1024 * 1024
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


def fetch_item_image(item_id: str, api: str) -> bytes | None:
    """Shirt, pants or face picture for an item ID (PNG), cached for offline use."""
    cache = CACHE_DIR / "items" / f"{item_id}.png"
    if cache.is_file():
        return cache.read_bytes()
    try:
        req = urllib.request.Request(
            f"{api}/clothing/image/{item_id}",
            headers={"User-Agent": f"{APP_NAME}/{VERSION}", "Accept": "image/png"},
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = resp.read(MAX_IMAGE + 1)
    except OSError:
        return None
    if len(data) > MAX_IMAGE or not data.startswith(PNG_MAGIC):
        return None
    cache.parent.mkdir(parents=True, exist_ok=True)
    tmp = cache.with_suffix(".part")
    tmp.write_bytes(data)
    os.replace(tmp, cache)
    return data


# --------------------------------------------------------------------------
# HTTP server
# --------------------------------------------------------------------------

def safe_join(base: Path, rel: str) -> Path | None:
    """Join a URL path onto base, refusing anything that escapes base."""
    target = (base / rel.lstrip("/")).resolve()
    try:
        target.relative_to(base.resolve())
    except ValueError:
        return None
    return target


class Handler(BaseHTTPRequestHandler):
    server_version = f"{APP_NAME}/{VERSION}"
    protocol_version = "HTTP/1.1"

    # Quiet logging: pose frames arrive 30 times a second, so log errors only.
    def log_request(self, code="-", size="-") -> None:
        try:
            if int(code) < 400:
                return
        except (TypeError, ValueError):
            pass
        super().log_request(code, size)

    # ---- helpers ---------------------------------------------------------

    def _host_ok(self) -> bool:
        """Block DNS-rebinding: only accept our own host names."""
        host = (self.headers.get("Host") or "").lower()
        port = self.server.server_address[1]
        return host in {f"127.0.0.1:{port}", f"localhost:{port}"}

    def _origin_ok(self) -> bool:
        """Writes must come from our own pages (or OBS, which sends no Origin)."""
        origin = self.headers.get("Origin")
        if origin is None:
            return True
        port = self.server.server_address[1]
        return origin.lower() in {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}

    def _send(self, status: int, body: bytes, ctype: str, extra: dict | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, status: int, data) -> None:
        self._send(status, json.dumps(data).encode(), CONTENT_TYPES[".json"])

    def _file(self, path: Path | None) -> None:
        if path is None or not path.is_file():
            self._send(HTTPStatus.NOT_FOUND, b"Not found", "text/plain")
            return
        ctype = CONTENT_TYPES.get(path.suffix.lower(), "application/octet-stream")
        self._send(HTTPStatus.OK, path.read_bytes(), ctype)

    def _read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            return None
        try:
            return json.loads(self.rfile.read(length))
        except ValueError:
            return None

    # ---- routes ----------------------------------------------------------

    def do_HEAD(self) -> None:
        self.do_GET()

    def do_GET(self) -> None:
        if not self._host_ok():
            self._send(HTTPStatus.FORBIDDEN, b"Forbidden", "text/plain")
            return
        path = unquote(urlparse(self.path).path)

        if path in ("/", "/index.html"):
            self._file(WEB_DIR / "index.html")
        elif path in ("/obs", "/obs/", "/obs.html"):
            self._file(WEB_DIR / "obs.html")
        elif path == "/api/settings":
            with HUB.lock:
                data = dict(HUB.settings)
            self._json(HTTPStatus.OK, data)
        elif path == "/api/info":
            self._json(HTTPStatus.OK, {"name": APP_NAME, "version": VERSION})
        elif path.startswith("/api/vortex/outfit/"):
            user_id = path[len("/api/vortex/outfit/"):]
            if not re.fullmatch(r"[0-9]{1,15}", user_id):
                self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "user ID must be a number"})
            else:
                result = fetch_outfit(user_id, self.server.vortex_api)
                self._json(HTTPStatus.OK if result["ok"] else HTTPStatus.BAD_GATEWAY, result)
        elif path.startswith("/api/vortex/image/"):
            item_id = path[len("/api/vortex/image/"):]
            data = fetch_item_image(item_id, self.server.vortex_api) \
                if re.fullmatch(r"[0-9]{1,15}", item_id) else None
            if data is None:
                self._send(HTTPStatus.NOT_FOUND, b"No image", "text/plain")
            else:
                self._send(HTTPStatus.OK, data, "image/png")
        elif path == "/api/avatars":
            files = sorted(p.name for p in AVATAR_DIR.glob("*.glb")) if AVATAR_DIR.is_dir() else []
            rig_map = None
            rm = AVATAR_DIR / "rig-map.json"
            if rm.is_file():
                try:
                    rig_map = json.loads(rm.read_text(encoding="utf-8"))
                except ValueError:
                    rig_map = None
            self._json(HTTPStatus.OK, {"models": files, "rigMap": rig_map})
        elif path == "/api/stream":
            self._stream()
        elif path.startswith("/vendor/"):
            self._file(safe_join(VENDOR_DIR, path[len("/vendor/"):]))
        elif path.startswith("/avatars/"):
            target = safe_join(AVATAR_DIR, path[len("/avatars/"):])
            self._file(target if target and target.suffix.lower() == ".glb" else None)
        else:
            self._file(safe_join(WEB_DIR, path))

    def do_POST(self) -> None:
        if not (self._host_ok() and self._origin_ok()):
            self._send(HTTPStatus.FORBIDDEN, b"Forbidden", "text/plain")
            return
        path = urlparse(self.path).path
        data = self._read_json()
        if not isinstance(data, dict):
            self._json(HTTPStatus.BAD_REQUEST, {"error": "expected a JSON object"})
            return
        if path == "/api/pose":
            HUB.broadcast("pose", json.dumps(data, separators=(",", ":")))
            self._send(HTTPStatus.NO_CONTENT, b"", "text/plain")
        elif path == "/api/settings":
            HUB.save_settings(data)
            self._json(HTTPStatus.OK, {"ok": True})
        else:
            self._send(HTTPStatus.NOT_FOUND, b"Not found", "text/plain")

    def _stream(self) -> None:
        """Server-Sent Events: settings once, then every pose frame."""
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        q = HUB.subscribe()
        try:
            with HUB.lock:
                settings = json.dumps(HUB.settings)
            self._event("settings", settings)
            while True:
                try:
                    event, data = q.get(timeout=10)
                    self._event(event, data)
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass
        finally:
            HUB.unsubscribe(q)
            self.close_connection = True

    def _event(self, event: str, data: str) -> None:
        self.wfile.write(f"event: {event}\ndata: {data}\n\n".encode())
        self.wfile.flush()


class Server(ThreadingHTTPServer):
    daemon_threads = True
    vortex_api = VORTEX_API

    def handle_error(self, request, client_address) -> None:
        # A browser closing a connection early is normal; only report real errors.
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionError, TimeoutError)):
            return
        super().handle_error(request, client_address)


# --------------------------------------------------------------------------
# Control window
# --------------------------------------------------------------------------

def find_chromium_browser() -> str | None:
    """Find Edge or Chrome so the control window can run as its own app window."""
    candidates: list[str] = []
    if sys.platform.startswith("win"):
        for env in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
            base = os.environ.get(env)
            if base:
                candidates += [
                    os.path.join(base, "Microsoft", "Edge", "Application", "msedge.exe"),
                    os.path.join(base, "Google", "Chrome", "Application", "chrome.exe"),
                ]
    elif sys.platform == "darwin":
        candidates += [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ]
    else:
        for name in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge"):
            found = shutil.which(name)
            if found:
                candidates.append(found)
    return next((c for c in candidates if os.path.isfile(c)), None)


def open_control_window(url: str) -> None:
    browser = find_chromium_browser()
    if browser:
        profile = USER_DIR / "browser-profile"
        profile.mkdir(parents=True, exist_ok=True)
        # A separate profile lets these flags apply. They stop the browser from
        # slowing tracking down when the window is behind other windows.
        args = [
            browser,
            f"--app={url}",
            f"--user-data-dir={profile}",
            "--no-first-run",
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
            "--window-size=1280,820",
        ]
        try:
            subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
        except OSError:
            pass
    webbrowser.open(url)


# --------------------------------------------------------------------------

def main() -> int:
    parser = argparse.ArgumentParser(description=f"{APP_NAME} launcher")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--no-browser", action="store_true", help="do not open the control window")
    parser.add_argument("--skip-download", action="store_true", help="do not download vendor files")
    parser.add_argument("--vortex-api", default=VORTEX_API, help=argparse.SUPPRESS)  # for tests
    args = parser.parse_args()

    log(f"{APP_NAME} {VERSION}")
    if not args.skip_download and not ensure_vendor_files():
        log("Some files are missing. Check your internet connection and start again.")
        log("(They are only needed once; after that VorTuber works offline.)")

    AVATAR_DIR.mkdir(exist_ok=True)
    try:
        server = Server((HOST, args.port), Handler)
    except OSError as exc:
        log(f"Could not use port {args.port}: {exc}")
        log("Is VorTuber already running? Close it or start with --port 8788.")
        if not sys.stdin or not sys.stdin.isatty():
            time.sleep(10)
        return 1

    server.vortex_api = args.vortex_api.rstrip("/")
    url = f"http://{HOST}:{args.port}/"
    log(f"Control window: {url}")
    log(f"OBS Browser Source URL: {url}obs")
    log("Close this window to stop VorTuber.")
    if not args.no_browser:
        threading.Timer(0.5, open_control_window, args=(url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
