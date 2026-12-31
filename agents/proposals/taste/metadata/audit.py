"""Local-only audit. Never infer individual artists by parsing credit strings."""

import argparse
import csv
import json
from collections import Counter, defaultdict
from itertools import combinations
from pathlib import Path

import numpy as np


def read(path, *fields):
    with path.open(encoding="utf-8-sig", newline="") as f:
        rows = csv.DictReader(f)
        if not set(fields).issubset(rows.fieldnames or []):
            raise ValueError("Missing required column(s)")
        for row in rows:
            values = tuple(row[k] for k in fields)
            if not all(v and v.strip() for v in values):
                raise ValueError("Missing ID or feature")
            yield values


def audit(tracks, tags=None, credits=None):
    owners = {}
    for track, artist in read(tracks, "track_id", "artist_id"):
        if track in owners:
            raise ValueError("Duplicate cohort track")
        owners[track] = artist
    ids = sorted(set(owners.values()))
    index = {artist: i for i, artist in enumerate(ids)}
    n = len(ids)
    report = {"artists": n, "tracks": len(owners)}
    results = {}

    def record(key, counts, support, valid, similarity, **stats):
        report[key] = dict(covered_artists=int((counts > 0).sum()),
                           supported_pairs=int(np.triu(valid, 1).sum()), **stats)
        results[key] = dict(artist_ids=np.array(ids, dtype=str), counts=counts,
                            support=support, valid=valid,
                            similarity=np.where(valid, similarity, np.nan))

    if tags is None:
        report["tags"] = {"status": "unavailable", "need": "artist_id,tag"}
    else:
        by_tag = defaultdict(set)
        for artist, tag in read(tags, "artist_id", "tag"):
            if artist in index:
                by_tag[tag.strip().casefold()].add(index[artist])
        features = np.zeros((n, len(by_tag)))
        for j, artists in enumerate(by_tag.values()):
            # Universal tags have zero weight and cannot manufacture neighbors.
            features[list(artists), j] = np.log(n / len(artists))
        counts = (features > 0).sum(axis=1)
        support = (features > 0).astype(int) @ (features > 0).astype(int).T
        norms = np.linalg.norm(features, axis=1, keepdims=True)
        unit = features / np.where(norms > 0, norms, 1)
        valid = np.outer(counts > 0, counts > 0)
        record("tags", counts, support, valid, unit @ unit.T,
               status="provided", matched_tags=len(by_tag))

    if credits is None:
        report["credits"] = {"status": "unavailable", "need": "track_id,artist_id"}
    else:
        roster = defaultdict(set)
        for track, artist in read(credits, "track_id", "artist_id"):
            if track in owners:
                roster[track].add(artist)
        counts = np.zeros(n, dtype=int)
        support = np.zeros((n, n), dtype=int)
        for artists in roster.values():
            matched = [index[a] for a in artists if a in index]
            counts[matched] += 1
            for i, j in combinations(matched, 2):
                support[i, j] += 1
                support[j, i] += 1
        # A direct link is positive evidence, not a complete distance matrix.
        valid = support > 0
        np.fill_diagonal(valid, counts > 0)
        denom = np.sqrt(np.outer(counts, counts))
        score = support / np.maximum(denom, 1)
        np.fill_diagonal(score, 1)
        record("credits", counts, support, valid, score, status="provided",
               credited_tracks=len(roster), artists_without_links=int((~support.any(axis=1)).sum()))

    return report, results


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("tracks", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--tags", type=Path)
    p.add_argument("--credits", type=Path)
    args = p.parse_args()
    out = args.out.resolve()
    if out.name != "metadata" or out.parent.parent.parts[-2:] != ("state", "taste"):
        p.error("Use a fresh, ignored state/taste/<run>/metadata directory")
    report, results = audit(args.tracks, args.tags, args.credits)
    out.mkdir(mode=0o700, parents=True, exist_ok=False)
    for key, data in results.items():
        np.savez_compressed(out / f"{key}.npz", **data)
    (out / "report.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
