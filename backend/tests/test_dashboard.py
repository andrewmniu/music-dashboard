import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI

with patch.dict("os.environ", DATABASE_URL="postgresql://localhost/unused", SPOTIFY_CLIENT_ID="test",
                SPOTIFY_CLIENT_SECRET="test", SPOTIFY_REFRESH_TOKEN="test"):
    from app.main import serve_dashboard


class DashboardTest(unittest.IsolatedAsyncioTestCase):
    async def test_static_and_api(self):
        app = FastAPI()

        @app.get("/api/health")
        def health():
            return {"status": "ok"}

        with tempfile.TemporaryDirectory() as tmp:
            dist = Path(tmp)
            (dist / "index.html").write_text("dashboard")
            (dist / "assets").mkdir()
            (dist / "assets/app.js").write_text("bundle")
            serve_dashboard(app, dist)
            for path, status, body in [
                ("/", 200, b"dashboard"), ("/artist/Test", 200, b"dashboard"),
                ("/favorites/albums", 200, b"dashboard"), ("/assets/app.js", 200, b"bundle"),
                ("/api/health", 200, b'{"status":"ok"}'), ("/api/not-real", 404, None),
                ("/assets/not-real", 404, None), ("/../app/main.py", 404, None),
            ]:
                with self.subTest(path=path):
                    # An empty GET has one request event. Further reads wait for
                    # disconnect rather than falsely signalling one during file transfer.
                    incoming = asyncio.Queue()
                    incoming.put_nowait({"type": "http.request", "body": b"", "more_body": False})
                    events = []

                    async def send(message):
                        events.append(message)

                    await app({"type": "http", "method": "GET", "path": path, "headers": [],
                               "query_string": b"", "root_path": ""}, incoming.get, send)
                    self.assertEqual(events[0]["status"], status)
                    if body:
                        self.assertEqual(events[1]["body"], body)
