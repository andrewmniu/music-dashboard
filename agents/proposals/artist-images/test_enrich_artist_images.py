import os
import unittest
from unittest.mock import Mock, patch

import requests

from enrich_artist_images import run, SELECT, UPDATE

SID = "a" * 22
URL = "https://i.scdn.co/image/test"


def response(status=200, **data):
    return Mock(status_code=status, headers={}, json=Mock(return_value=data))


class Tests(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, SPOTIFY_CLIENT_ID="example", SPOTIFY_CLIENT_SECRET="test")
        env.start()
        self.addCleanup(env.stop)
        sleep = patch("enrich_artist_images.time.sleep")
        self.sleep = sleep.start()
        self.addCleanup(sleep.stop)
        self.db, self.session = Mock(), Mock()
        self.db.execute.return_value.fetchall.return_value = [(1, SID)]
        self.token = response(access_token="test")
        self.artist = response(id=SID, images=[{"url": URL}, {"url": URL + "small"}])
        self.limited = response(429)
        self.limited.headers = {"Retry-After": "7"}

    def apply(self, *events):
        self.session.request.side_effect = [self.token, *events]
        run(self.db, self.session, 25, True)

    def test_dry_run(self):
        run(self.db, self.session, 25, False)
        self.db.execute.assert_called_once_with(SELECT, (25,))
        self.session.request.assert_not_called()

    def test_refresh_and_widest(self):
        self.apply(response(401), response(access_token="new"), self.artist)
        self.assertEqual(self.session.request.call_args.kwargs["headers"]["Authorization"], "Bearer new")
        self.db.execute.assert_called_with(UPDATE, (URL, 1, SID))

    def test_empty_and_not_found(self):
        self.db.execute.return_value.fetchall.return_value = [(1, SID), (2, "b" * 22)]
        self.apply(response(id=SID, images=[]), response(404))
        self.db.execute.assert_any_call(UPDATE, (None, 1, SID))
        self.db.execute.assert_called_with(UPDATE, (None, 2, "b" * 22))
        self.sleep.assert_called_once_with(1)

    def test_retry_after(self):
        self.apply(self.limited, self.artist)
        self.sleep.assert_called_once_with(7)

    def test_stop_on_quota(self):
        self.limited.json.return_value = {"error": {"reason": "QUOTA_EXCEEDED"}}
        with self.assertRaisesRegex(RuntimeError, "7s"):
            self.apply(self.limited)
        self.sleep.assert_not_called()
        self.db.execute.assert_called_once()

    def test_bounded_retries(self):
        with self.assertRaises(RuntimeError):
            self.apply(requests.Timeout(), response(503), response(502), response(500))
        self.assertEqual(self.sleep.call_count, 3)
        self.db.execute.assert_called_once()

    def test_mismatch_stops_after_first_save(self):
        self.db.execute.return_value.fetchall.return_value = [(1, SID), (2, "b" * 22)]
        with self.assertRaises(RuntimeError):
            self.apply(self.artist, self.artist)
        self.assertEqual(self.db.execute.call_count, 2)
        self.db.execute.assert_called_with(UPDATE, (URL, 1, SID))
