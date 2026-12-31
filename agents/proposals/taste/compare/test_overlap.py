import unittest

import numpy as np

from check_overlap import matched, neighbors


class OverlapTests(unittest.TestCase):
    def test_filter_then_rank_by_id(self):
        data = dict(artist_ids=np.array(list("cabd")), counts=np.array([3, 4, 5, 7]),
                    valid=np.ones((4, 4), bool), similarity=np.array([
                        [1, .9, .8, .6], [.9, 1, .3, .2],
                        [.8, .3, 1, .2], [.6, .2, .2, 1]]))
        other = dict(artist_ids=np.array(list("dcba")), counts=np.array([5, 4, 4, 4]))
        cohort = matched(data, other)
        self.assertEqual(cohort, ["a", "b", "d"])
        self.assertEqual(neighbors(data, cohort, 1), {"a": {"b"}, "b": {"a"}})
        data["valid"][1, 2] = False
        self.assertEqual(neighbors(data, cohort, 1)["a"], {"d"})
        with self.assertRaises(ValueError):
            neighbors(data, ["unknown"], 1)

    def test_no_positional_join_or_duplicate_ids(self):
        data = dict(artist_ids=np.array(["a", "a"]), counts=np.array([4, 5]))
        with self.assertRaises(ValueError):
            matched(data, data)
