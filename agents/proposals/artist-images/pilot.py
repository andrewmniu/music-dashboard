"""One five-artist pipeline trial through the existing local Postgres tunnel."""
import argparse
import os
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

import psycopg
import requests
from dotenv import dotenv_values

from enrich_artist_images import run

HERE = Path(__file__).resolve().parent
COVERAGE = """
    SELECT count(*) FILTER (WHERE nullif(btrim(image_url), '') IS NOT NULL),
           count(image_checked_at)
    FROM v2.artists
"""


@contextmanager
def local_pipeline():
    # Use the same local fallback as the playlists enrichment jobs. Never print secrets.
    config = dotenv_values(HERE.parents[2] / "backend" / ".env")
    dsn = config["DATABASE_URL"]
    target = urlsplit(dsn)
    if (target.hostname not in {"127.0.0.1", "localhost", "::1"} or target.port != 5433
            or not target.path.strip("/") or target.query):
        raise RuntimeError("Expected the dashboard's local database tunnel on port 5433.")
    for key in ("SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET"):
        if not config.get(key):
            raise RuntimeError(f"Missing {key} in backend/.env")
        os.environ[key] = config[key]

    with psycopg.connect(dsn, autocommit=True, connect_timeout=5) as db, requests.Session() as http:
        # Use the same session lock for the pilot and the full job.
        if not db.execute("SELECT pg_try_advisory_lock(hashtext('v2.artists.portrait-pilot'))").fetchone()[0]:
            raise RuntimeError("Another portrait job is running.")
        yield db, http


def pilot():
    with local_pipeline() as (db, http):
        migration = (HERE / "0008_artist_image_checks.sql").read_text()
        db.execute(migration)
        before = db.execute(COVERAGE).fetchone()
        run(db, http, 5, False)
        run(db, http, 5, True)
        after = db.execute(COVERAGE).fetchone()
        print(f"Portraits: {before[0]} -> {after[0]}; checked: {before[1]} -> {after[1]}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", required=True,
                        help="Apply migration 0008 and check up to five artists.")
    parser.parse_args()
    try:
        pilot()
    except RuntimeError as exc:
        parser.exit(1, f"Stopped: {exc}\n")
    except (KeyError, ValueError, OSError, psycopg.Error, requests.RequestException) as exc:
        parser.exit(1, f"Stopped: {type(exc).__name__}. Check tunnel, configuration and database permissions.\n")
