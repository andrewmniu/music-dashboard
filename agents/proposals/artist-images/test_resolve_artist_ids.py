from contextlib import redirect_stdout
import io
import unittest
from unittest.mock import Mock, call, patch

import psycopg

from resolve_artist_ids import CreditLookup, OWNER, SELECT, UPDATE, resolve, run

SID = "a" * 22
TID = "b" * 22
OTHER = "c" * 22
URL = "https://i.scdn.co/image/example"
ROW = (7, "Example", [TID])


def track(tid=TID, sid=SID):
    return {"id": tid, "artists": [{"id": sid, "name": "EXAMPLE"}, {"name": "Guest"}]}


class ResolveTests(unittest.TestCase):
    def setUp(self):
        self.db, self.client = Mock(), Mock()
        self.db.execute.return_value.fetchone.return_value = None
        self.db.execute.return_value.rowcount = 1
        self.artist = {"id": SID, "name": "Example", "images": [{"url": URL}]}

    def test_dry_run_cursor(self):
        self.db.execute.return_value.fetchall.return_value = [ROW]
        self.client.get.side_effect = [track(), self.artist]
        with redirect_stdout(io.StringIO()) as log:
            counts = run(self.db, self.client, 1, 3)
        self.assertEqual(counts, {"id_and_photo": 1})
        self.assertEqual(self.db.execute.call_args_list, [call(SELECT, (3, 1)), call(OWNER, (SID,))])
        self.assertNotIn("Example", log.getvalue())

    def test_two_credits_confirmed(self):
        self.client.get.side_effect = [track(), track(OTHER), self.artist]
        self.assertEqual(resolve(self.db, self.client, (7, "Example", [TID, OTHER]), True), "id_and_photo")
        self.db.execute.assert_called_with(UPDATE, (SID, URL, 7, "Example", SID))
        self.assertEqual(self.client.get.call_args_list,
                         [call("tracks", TID), call("tracks", OTHER), call("artists", SID)])

    def test_photo_unavailable(self):
        self.client.get.side_effect = [track(), dict(self.artist, images=[])]
        self.assertEqual(resolve(self.db, self.client, ROW, True), "id_only")
        self.db.execute.assert_called_with(UPDATE, (SID, None, 7, "Example", SID))

    def test_missing_or_wrong_track_and_conflicting_credits(self):
        for response in [None, track(OTHER), {"id": TID, "artists": []}, track(sid="")]:
            self.client.get.return_value = response
            self.assertNotEqual(resolve(self.db, self.client, ROW, True), "id_and_photo")
        self.client.get.side_effect = [track(), track(OTHER, OTHER)]
        self.assertEqual(resolve(self.db, self.client, (7, "Example", [TID, OTHER]), True), "conflicting_ids")
        self.db.execute.assert_not_called()

    def test_do_not_take_another_artists_id(self):
        self.db.execute.return_value.fetchone.return_value = (1,)
        self.client.get.return_value = track()
        self.assertEqual(resolve(self.db, self.client, ROW, True), "id_in_use")
        self.db.execute.assert_called_once_with(OWNER, (SID,))

    def test_artist_identity(self):
        for other in [None, dict(self.artist, name="Other"), dict(self.artist, id=OTHER)]:
            self.client.get.side_effect = [track(), other]
            self.assertEqual(resolve(self.db, self.client, ROW, True), "unverified_artist")
        self.client.get.return_value = track()
        self.client.get.side_effect = None
        self.assertEqual(resolve(self.db, self.client, (7, "Guest", [TID]), True), "name_mismatch")
        self.db.execute.assert_called_with(OWNER, (SID,))

    def test_concurrent_change(self):
        self.client.get.side_effect = [track(), self.artist, track(), self.artist]
        self.db.execute.return_value.rowcount = 0
        self.assertEqual(resolve(self.db, self.client, ROW, True), "changed")
        self.db.execute.side_effect = [Mock(fetchone=lambda: None), psycopg.errors.UniqueViolation()]
        self.assertEqual(resolve(self.db, self.client, ROW, True), "id_in_use")

    @patch("resolve_artist_ids.time.sleep")
    def test_rate_limit(self, sleep):
        session = Mock()
        client = CreditLookup(session)
        client.token = "test"
        session.request.return_value.status_code = 429
        session.request.return_value.headers = {"Retry-After": "100"}
        with self.assertRaisesRegex(RuntimeError, "100s"):
            resolve(self.db, client, ROW, True)
        sleep.assert_called_once_with(1)
        self.db.execute.assert_not_called()
