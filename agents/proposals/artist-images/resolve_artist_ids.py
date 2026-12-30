"""Recover name-only artists from primary track credits and fetch their Spotify portraits."""
import argparse
from collections import Counter
import re
import time
import unicodedata

import psycopg
import requests

from enrich_artist_images import Portraits, portrait
from pilot import local_pipeline

# Use two different recordings when available, not two plays of the same track.
SELECT = """
    SELECT a.id, a.name, (array_agg(DISTINCT t.spotify_id ORDER BY t.spotify_id))[1:2]
    FROM v2.artists a
    JOIN v2.track_artists ta ON ta.artist_id = a.id AND ta.position = 0
    JOIN v2.tracks t ON t.id = ta.track_id
    WHERE a.id > %s AND a.spotify_id IS NULL AND nullif(btrim(a.image_url), '') IS NULL
      AND t.spotify_id ~ '^[A-Za-z0-9]{22}$'
    GROUP BY a.id, a.name ORDER BY a.id LIMIT %s
"""
OWNER = "SELECT 1 FROM v2.artists WHERE spotify_id = %s"
UPDATE = """
    UPDATE v2.artists SET spotify_id = %s, image_url = %s,
           image_checked_at = now(), updated_at = now()
    WHERE id = %s AND name = %s AND spotify_id IS NULL
      AND nullif(btrim(image_url), '') IS NULL
      AND NOT EXISTS (SELECT 1 FROM v2.artists WHERE spotify_id = %s)
"""


def normalized(name):
    if not isinstance(name, str):
        return ""
    return " ".join(unicodedata.normalize("NFC", name).casefold().split())


class CreditLookup(Portraits):
    def get(self, collection, sid):
        # Pace calls even across artists. The shared client handles token refresh and throttles.
        if self.token:
            time.sleep(1)
        return super().get(collection, sid)


def resolve(db, client, row, apply):
    artist_id, name, tracks = row
    expected = normalized(name)
    if not expected or not tracks:
        return "missing"
    sid = None
    for tid in tracks:
        track = client.get("tracks", tid)
        if not track or track.get("id") != tid or not track.get("artists"):
            return "unverified_track"
        primary = track["artists"][0]
        candidate = primary.get("id")
        if not isinstance(candidate, str) or not re.fullmatch("[A-Za-z0-9]{22}", candidate):
            return "missing"
        if normalized(primary.get("name")) != expected:
            return "name_mismatch"
        if sid and sid != candidate:
            return "conflicting_ids"
        sid = candidate
    if db.execute(OWNER, (sid,)).fetchone():
        return "id_in_use"
    artist = client.get("artists", sid)
    if not artist or artist.get("id") != sid or normalized(artist.get("name")) != expected:
        return "unverified_artist"
    url = portrait(artist)
    if apply:
        try:
            if not db.execute(UPDATE, (sid, url, artist_id, name, sid)).rowcount:
                return "changed"
        except psycopg.errors.UniqueViolation:
            return "id_in_use"
    return "id_and_photo" if url else "id_only"


def run(db, client, limit=5, after_id=0, apply=False):
    # Materialize only IDs, names and sample track IDs, not the listening history.
    rows = db.execute(SELECT, (after_id, limit)).fetchall()
    mode = "Apply" if apply else "Dry run (Spotify requests, no writes)"
    print(f"{mode}: {len(rows)} candidates", flush=True)
    counts = Counter()
    for i, row in enumerate(rows, 1):
        counts[resolve(db, client, row, apply)] += 1
        if i % 25 == 0 or i == len(rows):
            print(f"{i}/{len(rows)} | {dict(counts)} | resume with --after-id {row[0]}", flush=True)
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    size = parser.add_mutually_exclusive_group()
    size.add_argument("--limit", type=int, help="Candidates to check (default 5; max 500)")
    size.add_argument("--all", action="store_true", help="Process all remaining candidates")
    parser.add_argument("--after-id", type=int, default=0, help="Resume after this local artist row ID")
    parser.add_argument("--apply", action="store_true", help="Commit each verified ID and photo URL")
    args = parser.parse_args()
    if args.after_id < 0 or (args.limit is not None and not 1 <= args.limit <= 500):
        parser.error("Use a nonnegative --after-id and --limit 1 to 500.")
    try:
        with local_pipeline() as (db, http):
            if not args.apply:
                db.execute("SET default_transaction_read_only = on")
            run(db, CreditLookup(http), None if args.all else args.limit or 5, args.after_id, args.apply)
    except KeyboardInterrupt:
        parser.exit(130, "\nInterrupted. Earlier applied results are committed.\n")
    except RuntimeError as exc:
        parser.exit(1, f"Stopped: {exc}\n")
    except (KeyError, ValueError, AttributeError, OSError, psycopg.Error, requests.RequestException) as exc:
        parser.exit(1, f"Stopped: {type(exc).__name__}. Check tunnel, migration and Spotify access.\n")


if __name__ == "__main__":
    main()
