"""Album-artwork lookups via the Spotify API.

Caches a short-lived access token and memoizes artwork URLs per track id so
repeated page views don't re-hit Spotify. Artwork is the smallest album image
(thumbnail-sized).
"""
import base64
import threading
import time

import requests

from .config import settings

TOKEN_URL = "https://accounts.spotify.com/api/token"
TRACKS_URL = "https://api.spotify.com/v1/tracks"


class SpotifyArtwork:
    def __init__(self):
        self._token = None
        self._token_expires = 0.0
        self._cache: dict[str, str | None] = {}  # track id -> thumbnail url (or None)
        self._lock = threading.Lock()

    def _access_token(self) -> str:
        if self._token and time.time() < self._token_expires - 60:
            return self._token
        auth = base64.b64encode(
            f"{settings.spotify_client_id}:{settings.spotify_client_secret}".encode()
        ).decode()
        resp = requests.post(
            TOKEN_URL,
            headers={"Authorization": f"Basic {auth}"},
            data={
                "grant_type": "refresh_token",
                "refresh_token": settings.spotify_refresh_token,
            },
            timeout=15,
        )
        resp.raise_for_status()
        body = resp.json()
        self._token = body["access_token"]
        self._token_expires = time.time() + body.get("expires_in", 3600)
        return self._token

    def for_ids(self, ids: list[str]) -> dict[str, str | None]:
        """Map each track id to a thumbnail artwork URL (or None), using cache."""
        with self._lock:
            missing = [i for i in dict.fromkeys(ids) if i not in self._cache]

        for start in range(0, len(missing), 50):
            chunk = missing[start : start + 50]
            resp = requests.get(
                TRACKS_URL,
                headers={"Authorization": f"Bearer {self._access_token()}"},
                params={"ids": ",".join(chunk)},
                timeout=15,
            )
            resp.raise_for_status()
            tracks = resp.json().get("tracks", [])
            with self._lock:
                for track in tracks:
                    if not track:
                        continue
                    images = track.get("album", {}).get("images", [])
                    self._cache[track["id"]] = images[-1]["url"] if images else None
                # mark anything Spotify didn't return so we don't refetch it
                for i in chunk:
                    self._cache.setdefault(i, None)

        with self._lock:
            return {i: self._cache.get(i) for i in ids}


artwork = SpotifyArtwork()
