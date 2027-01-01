"""Run a matched-neighbor diagnostic locally; no fitted groups or public output."""
import argparse
from itertools import combinations
from pathlib import Path

import numpy as np


def matched(audio, weeks):
    """Freeze support before looking at the neighborhoods."""
    def enough(data):
        ids, counts = data["artist_ids"], data["counts"]
        if ids.ndim != 1 or ids.shape != counts.shape or len(set(ids)) != len(ids):
            raise ValueError("Expected unique artist IDs aligned to support counts")
        return set(ids[counts >= 4])

    return sorted(enough(audio) & enough(weeks))


def neighbors(data, cohort, k=5):
    """Re-rank within the matched set, abstaining on ties at the cutoff."""
    ids = data["artist_ids"]
    index = {key: i for i, key in enumerate(ids)}
    if len(index) != len(ids) or not set(cohort) <= index.keys():
        raise ValueError("Repeated artist or incomplete inventory")
    subset = [index[key] for key in cohort]
    scores = data["discounted"] if "discounted" in data else data["similarity"]
    scores = scores[np.ix_(subset, subset)].copy()
    scores[~data["valid"][np.ix_(subset, subset)]] = np.nan
    np.fill_diagonal(scores, np.nan)
    result = {}
    for artist, row in zip(cohort, scores):
        order = np.argsort(-row, kind="stable")
        if len(order) <= k or not np.isfinite(row[order[k-1]]):
            continue
        if np.isclose(row[order[k-1]], row[order[k]]):
            continue
        result[artist] = {cohort[i] for i in order[:k]}
    return result


def run(root):
    methods = {}
    for name in ("audio", "audio_album", "weekly", "sessions", "sessions_15", "sessions_60"):
        folder = "audio" if name.startswith("audio") else "listening"
        with np.load(root / folder / (name + ".npz"), allow_pickle=False) as data:
            methods[name] = {key: data[key] for key in
                             ("artist_ids", "counts", "valid", "similarity", "discounted")
                             if key in data}
    cohort = matched(methods["audio"], methods["weekly"])
    if len(cohort) < 6:
        raise ValueError("Too few artists for five neighbors")
    print("Matched credits:", len(cohort))
    rankings = {name: neighbors(data, cohort) for name, data in methods.items()}
    for left, right in combinations(rankings, 2):
        a, b = rankings[left], rankings[right]
        common = sorted(a.keys() & b.keys())
        overlap = [len(a[key] & b[key]) for key in common]
        value = f"{np.mean(overlap):.2f}" if overlap else "unavailable"
        print(f"{left} vs {right}: {value} / 5 shared; {len(common)} usable rows")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run_dir", type=Path)
    run(parser.parse_args().run_dir)
