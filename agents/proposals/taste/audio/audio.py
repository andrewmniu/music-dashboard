"""Offline CLAP comparison. Only supply the paired 512-D liked cache; see README."""
import argparse
import csv
from pathlib import Path

import numpy as np


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as src:
        yield from csv.DictReader(src)


def unit(x):
    norm = np.linalg.norm(x, axis=-1, keepdims=True)
    return x / np.where(norm > 1e-12, norm, 1.0)


def match(tracks, ids, vectors):
    """Align by exact ID only. Quarantine ambiguous cache entries, never guess."""
    if ids.ndim != 1 or ids.dtype.kind not in "SU" or vectors.shape != (len(ids), 512):
        raise ValueError("Expected aligned string IDs and an N x 512 CLAP matrix")
    if vectors.dtype.kind != "f":
        raise ValueError("Expected floating point embeddings")
    ids = ids.astype(str)
    if any(not k or k != k.strip() for k in ids):
        raise ValueError("Missing or malformed cache ID")
    vectors = vectors.astype(np.float64)
    unique, idx, freq = np.unique(ids, return_index=True, return_counts=True)
    lookup = dict(zip(unique, zip(idx, freq)))
    flags, artists = {}, {}
    for t in tracks:
        k, artist, album = (t[f] for f in ("track_id", "artist_id", "album_id"))
        if not k or not artist or not album or k in flags:
            raise ValueError("Cohort IDs must be populated and track IDs unique")
        groups = artists.setdefault(artist, {})
        if k not in lookup:
            flags[k] = "missing"
            continue
        i, count = lookup[k]
        x = vectors[i]
        if count != 1:
            flags[k] = "duplicate"
        elif not np.isfinite(x).all() or np.linalg.norm(x) <= 1e-12:
            flags[k] = "invalid"
        else:
            # Source ID is a cache key, not a verified cross-catalog recording match.
            flags[k] = "id_only_unverified"
            groups.setdefault(album, []).append(unit(x))
    return artists, flags


def summarize(artists, balanced=False):
    """By default each matched track counts once, not once per play."""
    ids = sorted(artists)
    counts, vectors, sensitivity = [], [], []
    for artist in ids:
        groups = artists[artist]
        parts = np.array([np.sum(groups[k], axis=0) for k in sorted(groups)]).reshape(-1, 512)
        if balanced:
            parts = unit(parts)
        total = parts.sum(axis=0)
        center = unit(total)
        counts.append(sum(map(len, groups.values())))
        vectors.append(center)
        # Lowest retained cosine after removing any one represented release.
        rest = unit(total - parts)
        keep = np.linalg.norm(rest, axis=1) > 0
        sensitivity.append(float((rest[keep] @ center).min())
                           if keep.any() and np.any(center) else np.nan)
    x = np.array(vectors).reshape(-1, 512)
    counts = np.array(counts, dtype=int)
    available = np.linalg.norm(x, axis=1) > 0
    valid = np.logical_and.outer(available, available)
    return dict(artist_ids=np.array(ids, dtype=str), vectors=x, counts=counts,
                valid=valid, similarity=np.where(valid, np.clip(x @ x.T, -1, 1), np.nan),
                support=np.minimum.outer(counts, counts),
                album_counts=np.array([len(artists[a]) for a in ids], dtype=int),
                min_drop_album_cosine=np.array(sensitivity))


def run(tracks, cache, output):
    output = output.resolve()
    if output.parts[-4:-2] != ("state", "taste") or output.name != "audio":
        raise ValueError("Use an ignored state/taste/<run>/audio directory")
    artists, audit = match(rows(tracks),
                           np.load(cache / "liked_track_ids.npy", allow_pickle=False),
                           np.load(cache / "liked_embeddings.npy", allow_pickle=False))
    output.mkdir(parents=True, exist_ok=True)
    with (output / "matches.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["track_id", "status"])
        writer.writerows(sorted(audit.items()))
    for name, balanced in [("audio", False), ("audio_album", True)]:
        result = summarize(artists, balanced)
        np.savez_compressed(output / (name + ".npz"), **result)
        ids = result["artist_ids"]
        with (output / (name + "_neighbors.csv")).open("w", newline="", encoding="utf-8") as f:
            writer = csv.writer(f)
            writer.writerow(["artist_id", "neighbor_id", "similarity", "support"])
            for i, scores in enumerate(result["similarity"]):
                order = np.argsort(-scores, kind="stable")
                neighbors = [j for j in order if j != i and result["valid"][i, j]]
                for j in neighbors[:5]:
                    writer.writerow([ids[i], ids[j], scores[j], result["support"][i, j]])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tracks", type=Path)
    parser.add_argument("cache", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    run(args.tracks, args.cache, args.output)
