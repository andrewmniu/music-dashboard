import unittest
from unittest.mock import AsyncMock, patch

from app.public import PublicLimits
with patch.dict("os.environ", DATABASE_URL="postgresql:///unused"):
    from app.config import Settings
    from app.routers import artwork


class PublicTest(unittest.IsolatedAsyncioTestCase):
    async def test_public_limits(self):
        handler = AsyncMock()
        limits = PublicLimits(handler)

        async def request(ip="client", method="GET", query=b""):
            send = AsyncMock()
            scope = dict(type="http", method=method, client=(ip, 1234),
                         path="/api/history", query_string=query)
            await limits(scope, None, send)
            if send.await_count:
                return send.await_args_list[0].args[0]["status"]
            return 200

        with patch("app.public.monotonic", return_value=0) as clock:
            self.assertEqual(await request(method="POST"), 405)
            self.assertEqual(await request(query=b"x" * 8193), 414)
            for _ in range(60):
                self.assertEqual(await request(), 200)
            self.assertEqual(await request(), 429)
            self.assertEqual(await request(ip="other"), 200)
            clock.return_value = 1
            self.assertEqual(await request(), 200)
            self.assertEqual(handler.await_count, 62)

    def test_public_artwork_never_calls_spotify(self):
        with patch.object(artwork, "pool") as pool, patch.object(artwork, "artwork") as spotify, \
                patch.object(artwork.settings, "public_dashboard", True):
            db = pool.connection.return_value.__enter__.return_value
            db.execute.return_value.fetchall.return_value = [("found", "https://example.test/art")]
            self.assertEqual(artwork.get_artwork("found,unknown"),
                             {"found": "https://example.test/art", "unknown": None})
            spotify.for_ids.assert_not_called()

    def test_no_personal_credentials_needed(self):
        with patch.dict("os.environ", {"DATABASE_URL": "postgresql:///unused",
                                       "PUBLIC_DASHBOARD": "true"}, clear=True):
            config = Settings(_env_file=None)
            self.assertTrue(config.public_dashboard)
            self.assertFalse(config.spotify_refresh_token)
