from datetime import date

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..artist_images import artist_image_urls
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
    album_image_url: str | None = None


class AlbumCount(BaseModel):
    spotify_id: str
    name: str
    image_url: str | None = None
    listens: int  # coverage-based album-listen count
    plays: int    # raw individual track plays


class ArtistDetail(BaseModel):
    name: str
    image_url: str | None = None
    album_listens: int  # coverage-based listens across this artist's albums
    total_plays: int    # individual track plays
    first_play: PlayRef
    last_play: PlayRef
    prime: PrimePeriod
    top_tracks: list[NameCount]
    top_albums: list[AlbumCount]  # ordered by listens desc, then plays desc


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
            SELECT t.spotify_id, t.name, count(*) AS plays, max(al.image_url) AS album_image_url
            {_FROM}{_WHERE}
            GROUP BY t.spotify_id, t.name
            ORDER BY plays DESC LIMIT 10
            """,
            [name],
        ).fetchall()

        # Album listens come from v2.album_listens (output of the album-play
        # algorithm), keyed by the album's own artist_id rather than the track
        # join — a listen belongs to the whole album, not to one artist's tracks
        # on it. Unfiltered, matching /favorites and /album so the numbers agree.
        listens = conn.execute(
            """
            SELECT count(*)
            FROM v2.album_listens l
            JOIN v2.albums al ON al.id = l.album_id
            JOIN v2.artists ar ON ar.id = al.artist_id
            WHERE ar.name = %s AND l.user_id = 1
            """,
            [name],
        ).fetchone()[0]

        album_rows = conn.execute(
            f"""
            WITH plays AS (
                SELECT al.id AS album_id, al.spotify_id, al.name, max(al.image_url) AS image_url, count(*) AS plays
                {_FROM}{_WHERE}
                GROUP BY al.id, al.spotify_id, al.name
            ),
            listens AS (
                SELECT l.album_id, count(*) AS listens
                FROM v2.album_listens l
                JOIN v2.albums al ON al.id = l.album_id
                JOIN v2.artists ar ON ar.id = al.artist_id
                WHERE ar.name = %s AND l.user_id = 1
                GROUP BY l.album_id
            )
            SELECT p.spotify_id, p.name, coalesce(l.listens, 0) AS listens, p.plays, p.image_url
            FROM plays p
            LEFT JOIN listens l ON l.album_id = p.album_id
            ORDER BY listens DESC, p.plays DESC LIMIT 5
            """,
            [name, name],
        ).fetchall()
        image_url = artist_image_urls(conn, [name]).get(name)

    return ArtistDetail(
        name=name,
        image_url=image_url,
        album_listens=listens,
        total_plays=total,
        first_play=PlayRef(played_at=first_row[0], track=first_row[1], album=first_row[2]),
        last_play=PlayRef(played_at=last_row[0], track=last_row[1], album=last_row[2]),
        prime=PrimePeriod(bucket_start=prime_row[0], plays=prime_row[1]),
        top_tracks=[NameCount(spotify_id=sid, name=n, plays=p, album_image_url=img) for sid, n, p, img in track_rows],
        top_albums=[AlbumCount(spotify_id=sid, name=n, listens=ls, plays=p, image_url=img)
                    for sid, n, ls, p, img in album_rows],
    )
