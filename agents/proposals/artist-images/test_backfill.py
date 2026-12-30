import unittest
from contextlib import redirect_stdout
from io import StringIO
from unittest.mock import Mock, call, patch

from backfill import BATCH, SCOPE, backfill
from enrich_artist_images import UPDATE


class BackfillTests(unittest.TestCase):
    def setUp(self):
        self.db = Mock()
        self.session = Mock()
        self.output = StringIO()
        for name in ("backfill.Portraits", "backfill.time.sleep"):
            mock = patch(name)
            value = mock.start()
            self.addCleanup(mock.stop)
            if name.endswith("sleep"):
                self.sleep = value
            else:
                self.client = value.return_value

    def run_job(self):
        with redirect_stdout(self.output):
            backfill(self.db, self.session, batch_size=2)

    def test_empty_stops_without_spotify(self):
        self.db.execute.return_value.fetchone.return_value = (0, None)
        self.run_job()
        self.db.execute.assert_called_once_with(SCOPE)
        self.client.lookup.assert_not_called()
        self.assertIn("0 eligible", self.output.getvalue())

    def test_cursor_pacing_and_progress_across_batches(self):
        self.db.execute.side_effect = [
            Mock(fetchone=lambda: (3, 42)),
            Mock(fetchall=lambda: [(3, "a"), (11, "b")]),
            Mock(rowcount=1), Mock(rowcount=1),
            Mock(fetchall=lambda: [(42, "c")]), Mock(rowcount=0),
        ]
        self.client.lookup.side_effect = ["url", None, "other"]
        self.run_job()
        self.assertEqual(self.db.execute.call_args_list, [
            call(SCOPE), call(BATCH, (0, 42, 2)),
            call(UPDATE, ("url", 3, "a")), call(UPDATE, (None, 11, "b")),
            call(BATCH, (11, 42, 2)), call(UPDATE, ("other", 42, "c")),
        ])
        self.assertEqual(self.sleep.call_args_list, [call(1), call(1)])
        self.assertIn("2/3 processed", self.output.getvalue())
        self.assertIn("3/3 processed | 1 saved | 1 unavailable | 1 concurrent", self.output.getvalue())

    def test_quota_stop_and_resume_from_remaining_candidates(self):
        self.db.execute.side_effect = [
            Mock(fetchone=lambda: (2, 5)), Mock(fetchall=lambda: [(2, "a"), (5, "b")]),
            Mock(rowcount=1),
            Mock(fetchone=lambda: (1, 5)), Mock(fetchall=lambda: [(5, "b")]),
            Mock(rowcount=1),
        ]
        self.client.lookup.side_effect = ["url", RuntimeError("Spotify HTTP 429"), "other"]
        with self.assertRaisesRegex(RuntimeError, "429"):
            self.run_job()
        self.assertEqual(self.db.execute.call_count, 3)
        self.run_job()
        self.assertEqual(self.client.lookup.call_args_list, [call("a"), call("b"), call("b")])
        self.assertIn("1/1 processed | 1 saved", self.output.getvalue())


if __name__ == "__main__":
    unittest.main()
