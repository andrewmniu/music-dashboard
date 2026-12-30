"""Bounded Spotify artist portrait backfill. See README.md before applying."""
import argparse
import os
import time

import psycopg
import requests

ELIGIBLE = """
    spotify_id ~ '^[A-Za-z0-9]{22}$'
      AND nullif(btrim(image_url), '') IS NULL
      AND (image_checked_at IS NULL OR image_checked_at < now() - interval '30 days')
"""
SELECT = f"""
    SELECT id, spotify_id FROM v2.artists
    WHERE {ELIGIBLE}
    ORDER BY image_checked_at NULLS FIRST, id
    LIMIT %s
"""
UPDATE = f"""
    UPDATE v2.artists
    SET image_url = %s, image_checked_at = now(), updated_at = now()
    WHERE id = %s AND spotify_id = %s AND {ELIGIBLE}
"""


def request(session, method, url, **kwargs):
    for attempt in range(4):
        delay = 2 ** attempt
        try:
            response = session.request(method, url, timeout=15, allow_redirects=False, **kwargs)
        except (requests.Timeout, requests.ConnectionError):
            if attempt == 3:
                raise RuntimeError("Spotify connection failed") from None
        else:
            if response.status_code == 429:
                raw = response.headers.get("Retry-After", "")
                if raw.isdecimal():
                    delay = max(1, int(raw))
                try:
                    error = response.json().get("error", {})
                except ValueError:
                    error = {}
                if (isinstance(error, dict) and error.get("reason") == "QUOTA_EXCEEDED"
                        or delay > 60 or attempt == 3):
                    wait = f"wait at least {delay}s" if raw.isdecimal() else "check quota before retry"
                    raise RuntimeError(f"Spotify HTTP 429, {wait}")
            elif response.status_code < 500:
                return response
            elif attempt == 3:
                raise RuntimeError(f"Spotify HTTP {response.status_code}")
        time.sleep(delay)


class Portraits:
    def __init__(self, session):
        self.session = session
        self.token = None

    def get(self, collection, sid):
        for attempt in range(2):
            if not self.token:
                auth = (os.environ["SPOTIFY_CLIENT_ID"], os.environ["SPOTIFY_CLIENT_SECRET"])
                token = request(self.session, "POST", "https://accounts.spotify.com/api/token",
                                auth=auth, data={"grant_type": "client_credentials"})
                if token.status_code != 200:
                    raise RuntimeError(f"Spotify authentication HTTP {token.status_code}")
                self.token = token.json()["access_token"]
            result = request(self.session, "GET", f"https://api.spotify.com/v1/{collection}/{sid}",
                             headers={"Authorization": f"Bearer {self.token}"})
            if result.status_code == 401 and attempt == 0:
                self.token = None
                continue
            if result.status_code == 404:
                return None
            if result.status_code != 200:
                raise RuntimeError(f"Spotify {collection} HTTP {result.status_code}")
            return result.json()

    def lookup(self, sid):
        artist = self.get("artists", sid)
        if artist is None:
            return None
        if artist.get("id") != sid:
            raise RuntimeError("Unexpected Spotify artist response")
        return portrait(artist)


def portrait(artist):
    if not isinstance(artist.get("images"), list):
        raise RuntimeError("Unexpected Spotify artist response")
    for image in artist["images"]:  # widest first
        url = image.get("url")
        if isinstance(url, str) and url.startswith("https://i.scdn.co/image/"):
            return url
    if artist["images"]:
        raise RuntimeError("Unexpected Spotify image format")
    return None


def run(conn, session, limit, apply):
    rows = conn.execute(SELECT, (limit,)).fetchall()
    if not apply:
        print(f"Dry run: {len(rows)} candidates in this batch")
        return
    saved, missing, skipped = save_batch(conn, Portraits(session), rows)
    print(f"Saved {saved}, unavailable {missing}, concurrent changes {skipped}")


def save_batch(conn, client, rows):
    saved = missing = 0
    for index, (artist_id, sid) in enumerate(rows):
        if index:
            time.sleep(1)
        url = client.lookup(sid)
        if conn.execute(UPDATE, (url, artist_id, sid)).rowcount:
            if url:
                saved += 1
            else:
                missing += 1
    return saved, missing, len(rows) - saved - missing


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=25)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.limit <= 500:
        parser.error("--limit must be 1 to 500")
    try:
        with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as db, requests.Session() as http:
            run(db, http, args.limit, args.apply)
    except RuntimeError as exc:
        parser.exit(1, f"Stopped: {exc}\n")
    except (KeyError, ValueError, AttributeError, psycopg.Error, requests.RequestException) as exc:
        parser.exit(1, f"Stopped: {type(exc).__name__}. Check configuration, database and Spotify response.\n")
