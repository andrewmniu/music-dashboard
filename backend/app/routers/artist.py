from datetime import date

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..db import pool

router = APIRouter(tags=["artist"])

LOCAL_TZ = "America/Los_Angeles"

_FROM = """
FROM v2.history h
JOIN v2.tracks t ON t.id = h.track_id
JOIN v2.albums al ON al.id = t.album_id
JOIN v2.track_artists ta ON ta.track_id = h.track_id AND ta.position = 0
JOIN v2.artists ar ON ar.id = ta.artist_id
"""
_WHERE = "WHERE ar.name = %s AND h.user_id = 1"


class PlayRef(BaseModel):
    played_at: date
    track: str
    album: str


class PrimePeriod(BaseModel):
    bucket_start: date  # first day of the prime month
    plays: int


class NameCount(BaseModel):
    spotify_id: str
    name: str
    plays: int


class ArtistDetail(BaseModel):
    name: str
    total_plays: int
    first_play: PlayRef
    last_play: PlayRef
    prime: PrimePeriod
    top_tracks: list[NameCount]
    top_albums: list[NameCount]


@router.get("/artist/{name}", response_model=ArtistDetail)
def artist_detail(name: str):
    """Summary stats for a single artist: play counts, first/last play, prime month, top tracks/albums."""
    with pool.connection() as conn:
        total = conn.execute(
            f"SELECT count(*) {_FROM}{_WHERE}", [name]
        ).fetchone()[0]

        if total == 0:
            raise HTTPException(404, f"Artist not found: {name}")

        first_row = conn.execute(
            f"""
            SELECT (h.played_at AT TIME ZONE '{LOCAL_TZ}')::date, t.name, al.name
            {_FROM}{_WHERE}
            ORDER BY h.played_at ASC LIMIT 1
            """,
            [name],
        ).fetchone()

        last_row = conn.execute(
            f"""
            SELECT (h.played_at AT TIME ZONE '{LOCAL_TZ}')::date, t.name, al.name
            {_FROM}{_WHERE}
            ORDER BY h.played_at DESC LIMIT 1
            """,
            [name],
        ).fetchone()

        prime_row = conn.execute(
            f"""
            SELECT date_trunc('month', h.played_at AT TIME ZONE '{LOCAL_TZ}')::date AS bucket,
                   count(*) AS plays
            {_FROM}{_WHERE}
            GROUP BY bucket
            ORDER BY plays DESC LIMIT 1
            """,
            [name],
        ).fetchone()

        track_rows = conn.execute(
            f"""
            SELECT t.spotify_id, t.name, count(*) AS plays
            {_FROM}{_WHERE}
            GROUP BY t.spotify_id, t.name
            ORDER BY plays DESC LIMIT 10
            """,
            [name],
        ).fetchall()

        album_rows = conn.execute(
            f"""
            SELECT al.spotify_id, al.name, count(*) AS plays
            {_FROM}{_WHERE}
            GROUP BY al.spotify_id, al.name
            ORDER BY plays DESC LIMIT 5
            """,
            [name],
        ).fetchall()

    return ArtistDetail(
        name=name,
        total_plays=total,
        first_play=PlayRef(played_at=first_row[0], track=first_row[1], album=first_row[2]),
        last_play=PlayRef(played_at=last_row[0], track=last_row[1], album=last_row[2]),
        prime=PrimePeriod(bucket_start=prime_row[0], plays=prime_row[1]),
        top_tracks=[NameCount(spotify_id=sid, name=n, plays=p) for sid, n, p in track_rows],
        top_albums=[NameCount(spotify_id=sid, name=n, plays=p) for sid, n, p in album_rows],
    )
