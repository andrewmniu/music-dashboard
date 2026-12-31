import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

from listening import compare, profiles, run


class TestListening(unittest.TestCase):
    def test_sparse_week_and_spike(self):
        start = datetime(2024, 1, 1, 12, tzinfo=timezone.utc)
        events = [(start, 0)] * 80 + [(start, 1)] * 20 + [(start + timedelta(weeks=1), 0)]
        features, labels = profiles(["a", "b"], events)
        self.assertEqual(labels[1] - labels[0], 7)
        np.testing.assert_allclose(features**2, [[80/120, 1/21], [20/120, 0]], rtol=1e-6)
        result = compare(features)
        self.assertFalse(result["valid"][0, 1])
        self.assertTrue(np.isnan(result["similarity"][0, 1]))

    def test_boundary_uses_elapsed_time(self):
        before = datetime.fromisoformat("2024-03-10T01:50:00-08:00")
        after = datetime.fromisoformat("2024-03-10T03:20:00-07:00")
        for gap, sessions in [(15, 2), (30, 1), (60, 1)]:
            x, _ = profiles(["a", "b"], [(before, 0), (after, 1)], gap)
            self.assertEqual(x.shape, (2, sessions))

    def test_same_week_not_same_session(self):
        with tempfile.TemporaryDirectory() as tmp:
            cohort = Path(tmp)
            out = cohort / "state/taste/example/listening"
            (cohort / "tracks.csv").write_text(
                "track_id,artist_id,album_id,plays\nx,b,x1,10\ny,a,y1,10\n")
            lines = ["track_id,played_at"]
            for day in ("07", "14"):
                for key, time in [("x", "23:00"), ("y", "23:45")]:
                    lines.extend(f"{key},2024-01-{day}T{time}:{i:02}-08:00" for i in range(5))
            (cohort / "plays.csv").write_text("\n".join(lines))
            run(cohort, out)
            for name, support in [("weekly", 2), ("sessions", 0), ("sessions_15", 0), ("sessions_60", 2)]:
                with np.load(out / f"{name}.npz", allow_pickle=False) as result:
                    self.assertEqual(result["artist_ids"].tolist(), ["a", "b"])
                    self.assertEqual(result["counts"].tolist(), [2, 2])
                    self.assertEqual(result["support"][0, 1], support)
                    self.assertTrue(result["valid"][0, 1])
                    self.assertAlmostEqual(result["similarity"][0, 1], float(bool(support)), places=6)
                    self.assertAlmostEqual(result["discounted"][0, 1], support / (support + 2), places=6)
            with self.assertRaises(ValueError):
                run(cohort, cohort / "public")


if __name__ == "__main__":
    unittest.main()
