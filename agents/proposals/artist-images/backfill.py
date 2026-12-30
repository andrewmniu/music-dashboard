"""Fill remaining artist portraits after the five-artist pilot. Run once, not on a schedule."""
import argparse
import time

import psycopg
import requests

from enrich_artist_images import ELIGIBLE, Portraits, save_batch
from pilot import COVERAGE, local_pipeline

# Bound this run to the existing catalog. Advance even if a concurrent edit skips a row.
SCOPE = f"SELECT count(*), max(id) FROM v2.artists WHERE {ELIGIBLE}"
BATCH = f"""
    SELECT id, spotify_id FROM v2.artists
    WHERE id > %s AND id <= %s AND {ELIGIBLE}
    ORDER BY id LIMIT %s
"""


def backfill(db, http, batch_size=25):
    total, last_id = db.execute(SCOPE).fetchone()
    print(f"{total} eligible at start; batches of {batch_size}.", flush=True)
    if not total:
        return

    client = Portraits(http)
    cursor = processed = saved = unavailable = skipped = 0
    while cursor < last_id:
        rows = db.execute(BATCH, (cursor, last_id, batch_size)).fetchall()
        if not rows:
            break
        if processed:
            time.sleep(1)  # Keep the same spacing across batch boundaries.
        added, missing, changed = save_batch(db, client, rows)
        cursor = rows[-1][0]
        processed += len(rows)
        saved += added
        unavailable += missing
        skipped += changed
        print(f"{processed}/{total} processed | {saved} saved | {unavailable} unavailable | "
              f"{skipped} concurrent changes", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", required=True,
                        help="Look up all remaining eligible artists and store results.")
    parser.parse_args()
    try:
        with local_pipeline() as (db, http):
            before = db.execute(COVERAGE).fetchone()
            backfill(db, http)
            after = db.execute(COVERAGE).fetchone()
            print(f"Portraits: {before[0]} -> {after[0]}; checked: {before[1]} -> {after[1]}")
    except KeyboardInterrupt:
        parser.exit(130, "\nInterrupted. Completed updates are committed; rerun to resume.\n")
    except RuntimeError as exc:
        parser.exit(1, f"Stopped: {exc}\n")
    except (KeyError, ValueError, AttributeError, OSError, psycopg.Error, requests.RequestException) as exc:
        parser.exit(1, f"Stopped: {type(exc).__name__}. Check tunnel, pilot schema and Spotify access.\n")


if __name__ == "__main__":
    main()
