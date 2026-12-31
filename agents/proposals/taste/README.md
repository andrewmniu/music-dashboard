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
