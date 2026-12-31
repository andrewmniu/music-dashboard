import csv
import tempfile
import unittest
from pathlib import Path

import numpy as np

from audio import match, run, summarize


def track(k, a, release):
    return dict(track_id=k, artist_id=a, album_id=release, plays=10)


class AudioTest(unittest.TestCase):
    def setUp(self):
        self.x, self.y = np.eye(2, 512)
        self.tracks = [track("t1", "a", "r"), track("t2", "a", "r"),
                       track("t3", "a", "s"), track("t4", "β", "u"),
                       track("t5", "c", "x")]
        self.ids = np.array(["t4", "t2", "t3", "t1"])
        self.vectors = np.array([self.y, self.x, self.y, 7 * self.x])

    def test_artist_weights_and_support(self):
        artists, audit = match(self.tracks, self.ids, self.vectors)
        tracks = summarize(artists)
        albums = summarize(artists, balanced=True)
        self.assertEqual(audit["t1"], "id_only_unverified")
        self.assertEqual(audit["t5"], "missing")
        np.testing.assert_array_equal(tracks["artist_ids"], ["a", "c", "β"])
        np.testing.assert_array_equal(tracks["counts"], [3, 0, 1])
        np.testing.assert_array_equal(tracks["support"][0], [3, 0, 1])
        self.assertFalse(tracks["valid"][1].any())
        self.assertTrue(np.isnan(tracks["similarity"][1]).all())
        self.assertAlmostEqual(tracks["similarity"][0, 2], 1 / np.sqrt(5))
        self.assertAlmostEqual(albums["similarity"][0, 2], 1 / np.sqrt(2))
        self.assertAlmostEqual(tracks["min_drop_album_cosine"][0], 1 / np.sqrt(5))
        self.assertTrue(np.isnan(albums["min_drop_album_cosine"][2]))
        np.testing.assert_allclose(np.linalg.norm(tracks["vectors"], axis=1), [1, 0, 1])

    def test_reject_bad_contract(self):
        for ids, x in [(self.ids, np.zeros((4, 768))), (self.ids, self.vectors[:3]),
                       (np.array([""]), self.vectors[:1])]:
            with self.assertRaises(ValueError):
                match(self.tracks, ids, x)
        with self.assertRaises(ValueError):
            match(self.tracks * 2, self.ids, self.vectors)

    def test_quarantine_duplicate_and_unusable(self):
        self.vectors[0, 0] = np.inf
        self.vectors[1] = 0
        self.ids[3] = "t3"
        artists, flags = match(self.tracks, self.ids, self.vectors)
        self.assertEqual(flags["t3"], "duplicate")
        self.assertEqual(flags["t4"], flags["t2"])
        self.assertEqual(flags["t2"], "invalid")
        self.assertFalse(summarize(artists)["valid"].any())

    def test_private_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            out = root / "state/taste/test/audio"
            with (root / "tracks.csv").open("w", newline="") as f:
                writer = csv.DictWriter(f, fieldnames=self.tracks[0])
                writer.writeheader()
                writer.writerows(self.tracks)
            np.save(root / "liked_track_ids.npy", self.ids)
            np.save(root / "liked_embeddings.npy", self.vectors)
            with self.assertRaises(ValueError):
                run(root / "tracks.csv", root, root / "public")
            run(root / "tracks.csv", root, out)
            with np.load(out / "audio.npz", allow_pickle=False) as result:
                self.assertEqual(result["artist_ids"].dtype.kind, "U")
                self.assertEqual(result["vectors"].shape, (3, 512))
            with (out / "audio_neighbors.csv").open(encoding="utf-8") as f:
                self.assertEqual([(r["artist_id"], r["neighbor_id"])
                                  for r in csv.DictReader(f)], [("a", "β"), ("β", "a")])


if __name__ == "__main__":
    unittest.main()
