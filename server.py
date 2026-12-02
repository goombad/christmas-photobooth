import base64
import binascii
from contextlib import closing
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
DATABASE = os.environ.get("BOOTH_DATABASE", str(ROOT / "rooms.sqlite3"))
LIFETIME = 24 * 60 * 60
MAX_BODY = 5_000_000
TOKEN = re.compile(r"[a-f0-9]{32}")
ROOM_ROUTE = re.compile(r"/api/rooms/([a-f0-9]{32})(?:/(join|photos))?")
STATIC = {
    "/": ("index.html", "text/html"),
    "/index.html": ("index.html", "text/html"),
    "/style.css": ("style.css", "text/css"),
    "/booth.js": ("booth.js", "text/javascript"),
}


class RequestError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


def open_database():
    connection = sqlite3.connect(DATABASE)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database():
    with closing(open_database()) as db, db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS rooms (
                id TEXT PRIMARY KEY, expires INTEGER NOT NULL,
                host TEXT NOT NULL, guest TEXT,
                host_photos TEXT, guest_photos TEXT, revision INTEGER DEFAULT 0
            )
        """)
        db.execute("DELETE FROM rooms WHERE expires <= ?", (int(time.time()),))


def valid_photos(photos):
    prefix = "data:image/jpeg;base64,"
    if not isinstance(photos, list) or len(photos) != 4:
        return False
    for photo in photos:
        if not isinstance(photo, str) or not photo.startswith(prefix):
            return False
        try:
            raw = base64.b64decode(photo[len(prefix):], validate=True)
        except (ValueError, binascii.Error):
            return False
        if not raw.startswith(b"\xff\xd8\xff") or not raw.endswith(b"\xff\xd9"):
            return False
    return True


class BoothHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Room links are invitations, so keep their IDs out of access logs.
        pass

    def send_content(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, value):
        self.send_content(status, json.dumps(value).encode(), "application/json")

    def read_photos(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length > MAX_BODY:
            raise RequestError(413, "The photos are too large. Try taking them again.")
        if length < 1 or self.headers.get_content_type() != "application/json":
            raise RequestError(400, "Send four JPEG photos.")
        try:
            data = json.loads(self.rfile.read(length))
        except (ValueError, RecursionError):
            raise RequestError(400, "The photos could not be read.") from None
        if not valid_photos(data):
            raise RequestError(400, "Send four JPEG photos.")
        return json.dumps(data)

    def do_GET(self):
        self.dispatch()

    def do_POST(self):
        self.dispatch()

    def do_PUT(self):
        self.dispatch()

    def dispatch(self):
        path = urlsplit(self.path).path
        try:
            if self.command == "GET" and path in STATIC:
                filename, media_type = STATIC[path]
                self.send_content(200, (ROOT / filename).read_bytes(), media_type)
                return
            token = self.headers.get("X-Booth-Token", "")
            if self.command == "POST" and path == "/api/rooms" and TOKEN.fullmatch(token):
                room_id = secrets.token_hex(16)
                now = int(time.time())
                with closing(open_database()) as db, db:
                    db.execute("DELETE FROM rooms WHERE expires <= ?", (now,))
                    db.execute("INSERT INTO rooms (id, expires, host) VALUES (?, ?, ?)",
                               (room_id, now + LIFETIME, token))
                self.send_json(201, {"id": room_id})
                return
            route = ROOM_ROUTE.fullmatch(path)
            if not route:
                raise RequestError(404, "Page or room not found.")
            if not TOKEN.fullmatch(token):
                raise RequestError(403, "Open the invitation to join this room.")
            self.handle_room(*route.groups(), token)
        except RequestError as error:
            self.send_json(error.status, {"error": error.message})
        except (BrokenPipeError, ConnectionResetError):
            return
        except sqlite3.Error:
            self.send_json(503, {"error": "The booth server is busy. Try again."})

    def handle_room(self, room_id, action, token):
        joining = self.command == "POST" and action == "join"
        uploading = self.command == "PUT" and action == "photos"
        reading = self.command == "GET" and action is None
        if not (joining or uploading or reading):
            raise RequestError(HTTPStatus.METHOD_NOT_ALLOWED, "This action is unavailable.")
        photos = self.read_photos() if uploading else None
        with closing(open_database()) as db, db:
            if joining or uploading:
                db.execute("BEGIN IMMEDIATE")
            room = db.execute("SELECT * FROM rooms WHERE id = ?", (room_id,)).fetchone()
            if room is None or room["expires"] <= int(time.time()):
                raise RequestError(404, "This room has expired or is unavailable.")
            if token == room["host"]:
                role = "host"
            elif token == room["guest"]:
                role = "guest"
            elif joining and room["guest"] is None:
                db.execute("UPDATE rooms SET guest = ?, revision = revision + 1 WHERE id = ?",
                           (token, room_id))
                role = "guest"
            else:
                raise RequestError(409 if joining else 403,
                                   "This room already has two devices." if joining
                                   else "This device has not joined the room.")
            if uploading:
                column = "host_photos" if role == "host" else "guest_photos"
                db.execute(f"UPDATE rooms SET {column} = ?, revision = revision + 1 WHERE id = ?",
                           (photos, room_id))
            if joining or uploading:
                room = db.execute("SELECT * FROM rooms WHERE id = ?", (room_id,)).fetchone()
        revision = str(room["revision"])
        if reading and self.headers.get("X-Booth-Revision") == revision:
            self.send_json(200, {"revision": revision})
            return
        other = "guest" if role == "host" else "host"
        self.send_json(200, {
            "role": role,
            "revision": revision,
            "joined": room["guest"] is not None,
            "mine": json.loads(room[role + "_photos"] or "[]"),
            "other": json.loads(room[other + "_photos"] or "[]"),
        })


if __name__ == "__main__":
    initialize_database()
    address = os.environ.get("BOOTH_HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    with ThreadingHTTPServer((address, port), BoothHandler) as server:
        print(f"Photo booth listening on http://{address}:{port}", flush=True)
        server.serve_forever()

