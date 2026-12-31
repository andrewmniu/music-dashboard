"""Build a provisional Unabridged inventory from the legacy single-user TSV dump.

Run from the dashboard root: python3 agents/proposals/taste/cohort/extract.py DUMP_DIR
The output contains private play history. Keep it local, outside the web root.
"""

import csv
import hashlib
import json
from collections import Counter
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

EAST = ZoneInfo("America/New_York")
WEST = ZoneInfo("America/Los_Angeles")
MIN_PLAYS = 10


def rows(path, width):
    # PostgreSQL text dump, not quoted CSV. Preserve punctuation in credits.
    with path.open(encoding="utf-8") as f:
        for i, line in enumerate(f, 1):
            fields = line.rstrip("\r\n").split("\t")
            if len(fields) != width or any(x in ("", r"\N") for x in fields):
                raise ValueError(f"{path.name}: invalid row {i}")
            yield fields


def release_key(artist, album):
    pair = json.dumps([artist, album], ensure_ascii=False).encode()
    return hashlib.sha256(pair).hexdigest()


def extract(source, dest):
    catalog = {}
    for key, _, album, artist in rows(source / "tracks.tsv", 4):
        if key in catalog:
            raise ValueError("Duplicate source track ID")
        catalog[key] = artist, release_key(artist, album)

    events = []
    seen = set()
    for stamp, key in rows(source / "history.tsv", 2):
        if key not in catalog:
            raise ValueError("Unknown source track ID")
        dt = datetime.fromisoformat(stamp)
        if dt.tzinfo is None:
            # Legacy migration 0002: naive Eastern. Prefer standard time on fall-back.
            dt = dt.replace(tzinfo=EAST, fold=1)
        if dt in seen:
            raise ValueError("Duplicate play instant")
        seen.add(dt)
        events.append((dt.astimezone(WEST).isoformat(), key))
    if not events:
        raise ValueError("Empty play history")
    events.sort(key=lambda e: datetime.fromisoformat(e[0]))
    counts = Counter(key for stamp, key in events)
    eligible = {key for key, n in counts.items() if n >= MIN_PLAYS}
    included = [(key, stamp) for stamp, key in events if key in eligible]
    metadata = {
        "snapshot_end": events[-1][0],
        "timezone": "America/Los_Angeles",
        "source": "Legacy TSV: assume naive Eastern wall time. No ISRC deduplication, "
                  "release type or separate co-credits. Artist IDs are full credits; "
                  "album IDs hash credit and release title, not canonical IDs.",
        "min_plays": MIN_PLAYS,
        "history_plays": len(events),
        "history_tracks": len(counts),
        "eligible_plays": len(included),
        "eligible_tracks": len(eligible),
        "history_by_year": Counter(t[:4] for t, _ in events),
        "eligible_by_year": Counter(t[:4] for _, t in included),
    }
    dest.mkdir(parents=True, exist_ok=False, mode=0o700)
    with (dest / "tracks.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["track_id", "artist_id", "album_id", "plays"])
        w.writerows((k, *catalog[k], counts[k]) for k in sorted(eligible))
    with (dest / "plays.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["track_id", "played_at"])
        w.writerows(included)
    (dest / "manifest.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    extract(args.source, Path("state/taste/pilot/cohort"))
