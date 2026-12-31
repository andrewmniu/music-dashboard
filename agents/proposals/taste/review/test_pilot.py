"""Synthetic cross-method check; run from the checkout root with unittest."""
import unittest
from datetime import datetime, timedelta, timezone

import numpy as np

from agents.proposals.taste.audio.audio import summarize
from agents.proposals.taste.compare.check_overlap import matched, neighbors
from agents.proposals.taste.listening.listening import compare, profiles


class PilotReview(unittest.TestCase):
    def test_crossover_return_and_missing_evidence(self):
        # An artist returns after a long break and connects two listening eras.
        weeks = {"early": range(4), "late": range(80, 84),
                 "return": [0, 1, 2, 3, 80, 81, 82, 83],
                 "sparse": range(3), "uncached": range(4), "other": range(10, 14)}
        ids = np.array(list(weeks))
        start = datetime(2024, 1, 1, 12, tzinfo=timezone.utc)
        events = sorted((start + timedelta(weeks=w), i)
                        for i, active in enumerate(weeks.values()) for w in active)
        features, _ = profiles(ids, events)
        timing = dict(compare(features), artist_ids=ids)
        # Keep the sparse and uncached credits in the inventory. Give the sparse
        # one a perfect audio match so it would win if ranked before filtering.
        x, y, z = np.eye(3, 512)
        vectors = [x, y, z, z, None, x + z]
        audio = summarize({a: {} if v is None else {"album": [v] * 4}
                           for a, v in zip(ids, vectors)})
        cohort = matched(audio, timing)
        self.assertEqual(cohort, ["early", "late", "other", "return"])
        self.assertEqual(neighbors(timing, cohort, 2)["return"], {"early", "late"})
        self.assertEqual(neighbors(audio, cohort, 1)["return"], {"other"})
        self.assertFalse(audio["valid"][list(audio["artist_ids"]).index("uncached")].any())
        self.assertNotIn("other", neighbors(timing, cohort, 2))  # tied at cutoff
