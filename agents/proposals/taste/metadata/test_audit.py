import tempfile
import unittest
from pathlib import Path

import numpy as np

from audit import audit


class AuditTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.tracks = self.root / "tracks.csv"
        self.tracks.write_text('track_id,artist_id\n1,A\n2,B\n3,C\n4,"A, B"\n')

    def test_no_inputs_means_unknown_not_zero(self):
        report, matrices = audit(self.tracks)
        self.assertEqual(report["artists"], 4)
        self.assertEqual(report["tags"]["status"], "unavailable")
        self.assertEqual(report["credits"]["status"], "unavailable")
        self.assertFalse(matrices)

    def test_generic_tags_and_distinct_labels(self):
        tags = self.root / "tags.csv"
        tags.write_text('artist_id,tag\nA,music\nB,music\nC,music\n"A, B",music\n'
                        'A,Rock\nB,rock\nB,rock\nC,folk\n')
        _, data = audit(self.tracks, tags=tags)
        m = data["tags"]
        i, j, k, lone = map(m["artist_ids"].tolist().index, ["A", "B", "C", "A, B"])
        self.assertEqual(m["support"][i, j], 1)
        self.assertEqual(m["similarity"][i, j], 1)
        self.assertEqual(m["similarity"][i, k], 0)
        self.assertTrue(np.isnan(m["similarity"][i, lone]))
        self.assertFalse(m["valid"][lone].any())

    def test_multiple_credits_and_isolate(self):
        credits = self.root / "credits.csv"
        credits.write_text("track_id,artist_id\n1,A\n1,B\n1,B\n1,C\n2,B\n5,B\n")
        report, data = audit(self.tracks, credits=credits)
        m = data["credits"]
        self.assertEqual(report["credits"]["supported_pairs"], 3)
        self.assertEqual(report["credits"]["credited_tracks"], 2)
        i, j, k = map(m["artist_ids"].tolist().index, ["A", "B", "A, B"])
        self.assertAlmostEqual(m["similarity"][i, j], 1 / np.sqrt(2))
        self.assertFalse(m["valid"][k].any())
        self.assertTrue(np.isnan(m["similarity"][k, i]))
