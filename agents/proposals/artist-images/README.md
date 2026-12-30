# Spotify artist portraits for playlists

The local trial and the first pass over artists with known IDs have run.
The helper is not installed in the pipeline. For a future pipeline install,
copy the SQL into the pipeline's migrations folder
(check the next free migration number), and enrich_artist_images.py and test_enrich_artist_images.py into ingest/.
Use the pipeline environment with ingest/requirements.txt installed. Keep this
job separate from hourly ingestion. No dashboard database writes are needed.

Migration 0003 already provides nullable image_url and spotify_id. The new
timestamp records successful lookups, including 404s and artists without photos.
Artists without a valid Spotify ID stay untouched. Hourly ingestion can supply
an ID on a later play. Historical name-only rows might never receive one.
The original photo-only job never changes artist identity. For name-only rows, see below.

## Resolve missing Spotify IDs and portraits

Run from the dashboard root with the database tunnel on port 5433, the pilot
migration installed and Spotify client credentials configured in backend/.env.

```sh
# Five artists, real Spotify lookups, read-only database:
backend/venv/bin/python -B agents/proposals/artist-images/resolve_artist_ids.py
# Save up to five verified results:
backend/venv/bin/python -B agents/proposals/artist-images/resolve_artist_ids.py --limit 5 --apply
# Optional full pass (up to three Spotify lookups per candidate, one second apart):
backend/venv/bin/python -B agents/proposals/artist-images/resolve_artist_ids.py --all --apply
```

The script checks up to two distinct primary-credit tracks per artist, then the
artist profile. All sampled credits must agree on one ID and match the stored
name (case, spacing and Unicode normalization aside). No fuzzy search or merges.
This verifies the sample, not every track under a shared name. Unavailable
tracks, conflicting IDs, existing ID owners, changed profiles, populated rows
and missing track links are left alone. An artist with no photo receives a
verified ID and check timestamp only. Photos are Spotify CDN URLs, not files.

The limit counts candidates, including skipped rows. Use the printed
`--after-id` with the same mode to continue past skips. Do not carry a dry-run
cursor into the first apply. Every successful write commits separately; rerunning
without a cursor skips saved IDs. Respect quota stops. No change to ingestion,
no new schema migration, and no scheduled work. For the offline tests:

```sh
backend/venv/bin/python -B -m unittest discover -s agents/proposals/artist-images
```

## Full run after the pilot (dashboard checkout)

With the same SSH tunnel open, run from the dashboard root:

```sh
backend/venv/bin/python -B agents/proposals/artist-images/backfill.py --apply
```

No extra migration or export is needed. Keep the Mac awake and the terminal
open. The job prints the initial eligible count, cumulative progress every
25 artists and final database coverage. Allow at least one second per artist.
The starting count is an estimate if other jobs change the catalog during the run.
Only artists with valid Spotify IDs and blank URLs are considered; a no-photo
result is skipped for 30 days. It reuses the pilot lock and commits each row
separately. Stop with Ctrl+C and repeat the same command to resume. If a rate
limit stops the job, respect the reported wait or check the quota first.
The operator script does not install a scheduled task or change the web server.

## Operator steps for a separate pipeline install

From the pipeline root, run the offline tests first.

```sh
python -B -m unittest discover -s ingest -p test_enrich_artist_images.py -v
```

Use the normal migration role against the intended database. The SQL has a
five-second lock timeout. The following example assumes psql is configured
through the operator's usual PG environment.

```sh
psql -v ON_ERROR_STOP=1 -f migrations/0008_artist_image_checks.sql
```

Point DATABASE_URL at the same database using the pipeline role. A dry run
counts eligible rows up to the batch limit without making HTTP requests.
For writes, supply SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET via the pipeline
environment. Keep credentials out of command lines and source control.

```sh
python ingest/enrich_artist_images.py --limit 5
python ingest/enrich_artist_images.py --limit 5 --apply
```

Verify aggregate coverage before increasing the batch size.

```sql
SELECT count(*) AS artists,
       count(*) FILTER (WHERE spotify_id IS NULL) AS missing_id,
       count(*) FILTER (WHERE nullif(btrim(image_url), '') IS NOT NULL) AS portraits,
       count(image_checked_at) AS checked
FROM v2.artists;
```

Run one worker at a time. Repeat the apply command for more batches (default
25, maximum 500). Completed rows commit independently. Existing URLs are
preserved. Missing portraits become eligible again after 30 days. A broken
nonempty URL requires separate review. Stop by disabling the job. The nullable
timestamp can remain unused.

The client uses [client credentials](https://developer.spotify.com/documentation/web-api/tutorials/client-credentials-flow)
and [Get Artist](https://developer.spotify.com/documentation/web-api/reference/get-an-artist).
It saves the widest supported Spotify CDN URL, never image files. Use original
uncropped images, Spotify logo attribution and links back to Spotify when displaying
them. Requests are spaced one second apart between artists. Short throttles and
temporary errors get at most three retries. On a [quota error](https://developer.spotify.com/documentation/web-api/concepts/rate-limits)
or a long Retry-After, wait for the reported interval before resuming manually.
Avoid automatic restarts on errors.

## One-time five-artist trial from the dashboard checkout

With the normal local SSH tunnel running, from the dashboard root:

```sh
backend/venv/bin/python -B agents/proposals/artist-images/pilot.py --apply
```

This operator command uses the local pipeline fallback in backend/.env, not the
dashboard web process. It applies the timestamp migration before contacting
Spotify and reports aggregate coverage. If a lookup fails, the migration and
earlier successful updates remain committed. Each invocation can process five
additional candidates. Do not repeat automatically or run alongside another job.
