# Cached audio comparison

Use Python 3.10+ with NumPy. Run locally from the repository root after accepting
the frozen cohort. Supply an existing, **paired** liked-track ID and CLAP cache,
not the generic or candidate arrays. Set `CACHE` to that directory.

```sh
python3 -m unittest discover -s agents/proposals/taste/audio -v
python3 agents/proposals/taste/audio/audio.py \
  state/taste/pilot/cohort/tracks.csv "$CACHE" state/taste/pilot/audio
```

The tool joins on exact track ID, not CSV position or title. The cache pair
must already be in corresponding row order; shapes cannot prove row provenance.
`matches.csv` records missing, invalid, duplicated and ID-only matches. All
usable matches are **unverified**: a source ID does not establish that a preview
search found the correct recording. Do not interpret a match as proof of edition
or mix. No fetches or listening-history weighting.

For `audio.npz`, normalize each track, sum per artist and normalize again.
For `audio_album.npz`, normalize each release sum before adding it to the artist
sum so each nonzero release has equal weight. Both contain the same sorted
`artist_ids`, matched-track `counts`, `album_counts`, unit `vectors`, cosine
`similarity`, pairwise minimum track `support` and a boolean `valid` mask.
Unusable centers have zero vectors and missing similarities (NaN), not zero
similarity. `min_drop_album_cosine` is the smallest cosine to a nonzero center
after removing one represented release, NaN if undefined. Neighbor CSVs list up
to five supported alternatives **before** the matched-pilot cut; recompute
neighbors on common IDs for comparisons. Keep all outputs private.
