"""Compare weekly timing with session co-listening in a qualifying cohort.

Run: python listening.py --cohort <cohort dir> --out <state/taste/run/listening>
Input weeks start Monday in Pacific time. A session breaks only when elapsed
time between consecutive qualifying plays exceeds the gap. Filtered-out songs
can hide continuity; sessions do not reconstruct the original full history.
"""
import argparse
import csv
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np


PACIFIC = ZoneInfo("America/Los_Angeles")


def observations(cohort):
    with (cohort / "tracks.csv").open(encoding="utf-8", newline="") as f:
        credits = {row["track_id"]: row["artist_id"] for row in csv.DictReader(f)}
    artists = sorted(set(credits.values()))
    index = {artist: i for i, artist in enumerate(artists)}
    events = []
    with (cohort / "plays.csv").open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            at = datetime.fromisoformat(row["played_at"])
            if at.tzinfo is None:
                raise ValueError("played_at requires an explicit offset")
            at = at.astimezone(timezone.utc)
            if events and at < events[-1][0]:
                raise ValueError("plays must be in chronological order")
            events.append((at, index[credits[row["track_id"]]]))
    return np.asarray(artists, dtype=str), events


def profiles(artists, events, gap=None):
    """Weekly listening shares when gap is None, else binary session presence."""
    buckets = []
    previous = None
    for at, _ in events:
        if gap is None:
            local = at.astimezone(PACIFIC).date()
            bucket = (local - timedelta(days=local.weekday())).toordinal()
        else:
            if previous is None or at - previous > timedelta(minutes=gap):
                bucket = len(buckets)
        previous = at
        buckets.append(bucket)
    labels, cols = np.unique(buckets, return_inverse=True)
    features = np.zeros((len(artists), len(labels)), dtype=np.float32)
    rows = np.fromiter((i for _, i in events), dtype=np.intp)
    np.add.at(features, (rows, cols), 1)
    if gap is None:
        # sqrt(share) * sqrt(week_size / (week_size + 20)) dampens thin weeks
        # and limits the influence of one intense run of repeats.
        features = np.sqrt(features / (features.sum(axis=0) + 20))
    else:
        features = np.minimum(features, 1)
    return features, labels


def compare(features):
    """Shared periods, raw cosine and a separate pair-reliability adjustment."""
    active = (features > 0).astype(np.float32)
    support = (active @ active.T).astype(np.int32)
    counts = support.diagonal().copy()
    valid = (counts[:, None] >= 2) & (counts[None, :] >= 2)
    norms = np.linalg.norm(features, axis=1, keepdims=True)
    unit = features / np.where(norms > 0, norms, 1)
    similarity = np.clip(unit @ unit.T, 0, 1)
    # Keep true zeros for supported pairs that never co-occur; mask sparse rows.
    similarity[~valid] = np.nan
    discounted = similarity * (support / (support + 2))
    np.fill_diagonal(discounted, similarity.diagonal())
    return dict(similarity=similarity, support=support, valid=valid,
                counts=counts, discounted=discounted)


def run(cohort, out):
    out = out.resolve()
    if out.parts[-4:-2] != ("state", "taste") or out.name != "listening":
        raise ValueError("write only under state/taste/<run>/listening")
    artists, events = observations(cohort)
    out.mkdir(parents=True, exist_ok=True)
    for gap, name in [(None, "weekly"), (30, "sessions"), (15, "sessions_15"), (60, "sessions_60")]:
        features, labels = profiles(artists, events, gap)
        extra = dict(features=features, week_ordinals=labels) if gap is None else dict(gap_minutes=gap)
        np.savez_compressed(out / (name + ".npz"), artist_ids=artists,
                            **compare(features), **extra)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cohort", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    run(args.cohort, args.out)
