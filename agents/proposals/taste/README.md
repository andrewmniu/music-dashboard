# Music universe: offline comparison

This draft compares ways to group artists before choosing a layout. A galaxy is
an artist group, a star an artist, a planet a release and a moon a recording
with at least ten lifetime plays. Lack of an audio vector must not hide a moon.

## Branches and handoffs

One draft PR targets `main` from `taste/pilot`. Review the following topic
branches into the pilot, not directly into main. Each worker owns the matching
subdirectory here. The lead owns integration and `compare/`.

| Branch | Output | Prerequisite |
| --- | --- | --- |
| `taste/a-cohort` | Stable track IDs, ownership, release references, dated play counts and snapshot provenance | Read-only input |
| `taste/b-audio` | Cached audio similarity, match confidence, album weighting sensitivity | Accepted cohort |
| `taste/c-listening` | Weekly and session similarities, with support counts | Accepted cohort |
| `taste/d-metadata` | Tag and co-credit coverage, with missing evidence explicit | Accepted cohort |
| `taste/q-review` | Independent reconciliation, reproducibility and privacy checks | Integrated comparison |

Use a frozen inventory and align artist IDs across methods. Report coverage and
missing links separately. Compare matched artists, inspect several hierarchy
cuts and test stability under subsampling. Review the groups and their nearest
alternatives before proposing a visual map or obtaining further audio.

## Data boundary

Run locally. The tools here are not dashboard endpoints. Do not change ingestion,
deploy, fetch audio, or contact external catalogs. Keep all real inputs, vectors,
reports and generated outputs under the checkout's ignored `state/taste/`, outside
the web root. Only publish code, documentation and synthetic tests. Do not include
listening examples, identifiers, secrets or local paths in commits or PR comments.

## Reproduce the first diagnostic

Use Python 3.10+ with NumPy. Run all commands from the checkout root. Point
`DUMP` to a legacy TSV directory (history: naive Eastern timestamp and track ID;
tracks: source ID, title, release and credit), and `CACHE` to an existing,
aligned [audio cache](audio/README.md). Use a fresh private working directory:
the cohort and metadata tools refuse to overwrite previous results.

```sh
set -e
src=agents/proposals/taste
run=state/taste/pilot
umask 077
python3 "$src/cohort/extract.py" "$DUMP"
python3 "$src/audio/audio.py" "$run/cohort/tracks.csv" "$CACHE" "$run/audio"
python3 "$src/listening/listening.py" --cohort "$run/cohort" --out "$run/listening"
python3 "$src/metadata/audit.py" "$run/cohort/tracks.csv" "$run/metadata"
python3 "$src/compare/check_overlap.py" "$run"
```

The TSV path is provisional: no ISRC deduplication, normalized credits, genre
tags or release types. Session gaps only measure consecutive qualifying plays.
The [metadata audit](metadata/README.md) reports absent sources as unavailable.
The comparison requires four cached tracks and four active weeks per credit,
aligns by ID, and compares top-five neighbors *within* that same population.
Weekly and session scores are discounted for sparse overlap. Missing support
or ties at fifth place prevent ranking a row. Shared neighbors measure agreement,
not correctness. A final hierarchy, coverage by year and owner review are pending.

To run just the synthetic tests without personal files:

```sh
set -e
for method in cohort audio listening metadata compare review; do
  python3 -m unittest discover -s "agents/proposals/taste/$method"
done
```
