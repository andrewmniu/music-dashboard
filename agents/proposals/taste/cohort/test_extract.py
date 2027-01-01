import csv
import json
import tempfile
import unittest
from pathlib import Path

from extract import extract


class CohortTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.dest = self.root / "result"
        self.tracks = self.root / "tracks.tsv"
        self.history = self.root / "history.tsv"
        self.tracks.write_text(
            "a\tTitle\tRelease\tArtist\n"
            "b\tTitle\tRelease\tArtist\n"
            "c\tTitle\tRelease (Deluxe)\tArtist\n"
            "d\tTitle\tSingle\tArtist, Guest\n"
            "e\tTitle\tRelease\tOther\n"
        )
        self.history.write_text("".join(
            f"2024-01-01 02:00:{s:02}\t{k}\n"
            for s, k in enumerate("a"*9 + "b"*10 + "c"*11 + "d"*10 + "e"*10)
        ))

    def test_boundary_credits_editions_and_totals(self):
        extract(self.root, self.dest)
        with (self.dest / "tracks.csv").open() as f:
            tracks = {row["track_id"]: row for row in csv.DictReader(f)}
        self.assertEqual({k: int(v["plays"]) for k, v in tracks.items()},
                         {"b": 10, "c": 11, "d": 10, "e": 10})
        self.assertEqual(tracks["d"]["artist_id"], "Artist, Guest")
        self.assertEqual(len({t["album_id"] for t in tracks.values()}), 4)
        with (self.dest / "plays.csv").open() as f:
            plays = list(csv.DictReader(f))
        self.assertEqual(plays[0]["played_at"], "2023-12-31T23:00:09-08:00")
        summary = json.loads((self.dest / "manifest.json").read_text())
        self.assertEqual(summary["history_by_year"], {"2023": 50})
        self.assertEqual(summary["eligible_by_year"], {"2023": len(plays)})
        self.assertEqual(len(plays), 41)
        with self.assertRaises(FileExistsError):
            extract(self.root, self.dest)

    def test_reject_duplicates_and_orphans(self):
        for path, extra in [(self.tracks, "b\tT\tA\tB\n"),
                            (self.history, "2024-01-01 02:00:00\tb\n"),
                            (self.history, "2024-01-01 04:00:00\tx\n")]:
            data = path.read_text()
            path.write_text(data + extra)
            with self.assertRaises(ValueError):
                extract(self.root, self.dest)
            self.assertFalse(self.dest.exists())
            path.write_text(data)
