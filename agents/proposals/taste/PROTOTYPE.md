# Music Universe · full-stack prototype

One draft, [PR #7](https://github.com/andrewmniu/music-dashboard/pull/7). Branches below start from `taste/pilot` and return there for review. Do not target `main` or deploy. These are planned tasks, not completed features.

## First experience to review

Find an artist, zoom into their system, select an album, then pick a track.
Move the date range to a quieter period and back. Open the track's existing
dashboard page, then go Back. The same system, selection, date and camera
should still be there. Try this with a sparse artist and a crowded favorite.

**Stop for feedback here.** Can you find a familiar track without reading a
manual? Are the moons useful at system scale, or should they appear only on
album selection? Does scrubbing feel instant? Which details do you actually
need before clicking? Use those answers to decide how much data to fetch at
once, what to cache and whether to compute anything ahead of time.

## Assignments

Frontend ownership below is relative to `frontend/src/components/universe/`.
The lead owns the route, navigation, shared state, data adapter, synthetic
examples, router registration, preview configuration and integration. Only the
lead changes shared dependencies. Assign one worker per branch.

| Agent | Branch | Owns | Acceptance case |
| --- | --- | --- | --- |
| U-MAP · Map | `taste/ui-map` | `map/` | Pan, zoom and search across provisional galaxies. Select an artist by pointer or keyboard, including one without audio data. Keep the same stars in place when activity changes. |
| U-SYSTEM · Artist system | `taste/ui-system` | `system/` | Render the artist as a star, releases as planets and qualifying tracks as moons. Give each planet its own orbit. Test a standalone single and a crowded release; every moon must be selectable without hover. |
| U-EXPLORE · Time and details | `taste/ui-explore` | `explore/` | Build the time scrubber and object details. Compare period plays with lifetime totals, open an existing detail page and return without losing selection, date or zoom. Test a quiet period and a returning artist. |
| U-API · Read-only API | `taste/ui-api` | `backend/app/routers/universe.py`, `backend/app/universe/`, `backend/tests/test_universe*.py` | Serve a synthetic example through FastAPI first. Then use read-only v2 queries or a private local export with the same shape. Test 9/10/11 plays, shared credits, duplicate editions, missing metadata and inclusive Pacific date boundaries. No raw play history in the response. |
| U-QA · Independent review | `taste/ui-qa` | `agents/proposals/taste/qa/` | Run the integrated preview on desktop and phone widths, light/dark, keyboard, touch and reduced motion. Exercise Back, reload, loading, empty and error states. Reconcile counts independently and record request sizes and delays without personal data. |

## Order of work

1. **Lead:** agree on a tiny synthetic example with stable entity IDs, parent
   links, names, lifetime plays and period activity. Include an ungrouped artist,
   a single, a crowded system, a collaboration and a track with exactly ten plays.
   Hold artist positions fixed. No production schema or clustering decision.
2. **Parallel:** MAP, SYSTEM and EXPLORE work from those examples; API serves
   the same example over HTTP, then checks real read-only coverage locally.
   Workers share IDs and selection events, not a required rendering library.
3. **Lead:** connect React `/universe` to FastAPI through one replaceable
   adapter. Start with an overview and fetch one system on selection. Test
   locally with real counts where available; never silently substitute sample
   data on errors. Keep the prototype off the public dashboard. An HTTP demo
   with synthetic data is a fixture check, not proof of live database coverage.
4. **QA, then owner review:** verify the running preview and the return trip
   above before revising the payloads. Record what blocked the interaction.
   Leave clustering, persistent vector storage, ingestion jobs and backfill
   for a separate decision. The offline comparison is evidence, not a UI gate.

## Invariants

- A galaxy is a provisional artist group; each artist is a star. Use one
  primary home for a recording and preserve guest links without duplicating
  plays. Show artists with missing group evidence rather than hiding them.
- Keep the existing inclusive ten-lifetime-play rule for the first preview.
  Date selection changes activity, not eligibility, ownership or position.
  Label track plays separately from detected whole-album listens.
- Use synthetic inputs in Git. Keep private snapshots and reports out of the
  build, Git, PR descriptions and screenshots. No new public data endpoints,
  credentials, external audio fetches, database writes or migrations.
