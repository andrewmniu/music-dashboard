# Artist metadata evidence

Run locally with Python 3.10+ and NumPy, using the same ignored run directory as
the cohort. No catalog requests or database connections are made.

```sh
python3 agents/proposals/taste/metadata/audit.py \
  state/taste/pilot/cohort/tracks.csv state/taste/pilot/metadata
python3 -m unittest discover -s agents/proposals/taste/metadata
```

The local file alone can audit inventory, not infer tags or split credit names.
Request **normalized** exports for a follow-up, using a fresh run directory:

- `--tags tags.csv`: one `artist_id,tag` per nonempty artist genre or tag.
- `--credits credits.csv`: one `track_id,artist_id` per credited artist,
  including the primary. Export the recording-to-source-ID mapping alongside
  it and use the cohort's exact track IDs.

Artist IDs in all inputs must use the same namespace. Prefer rebuilding the
inventory with primary artist IDs and credit roles from the normalized source.
Do not treat a display string as a canonical artist ID or split it at commas.

The private report distinguishes an absent source from an export with no matches.
Optional tags.npz and credits.npz contain ordered artist_ids, counts, support,
similarity and valid. Only use scores marked valid. Tag cosine uses binary tags
weighted by log(N/document frequency); universal tags carry no evidence. Credit
scores count distinct shared cohort recordings divided by the geometric mean of
the two artists' credited recording counts. Unlinked pairs are unknown, not
negative examples. Do not use this sparse graph as a dense distance matrix.
