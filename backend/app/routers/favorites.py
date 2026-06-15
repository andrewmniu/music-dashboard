from fastapi import APIRouter, Query
from pydantic import BaseModel

from ..db import pool

router = APIRouter(tags=["favorites"])

LOCAL_TZ = "America/Los_Angeles"


def _date_where(start: str | None, end: str | None, col: str) -> tuple[str, list]:
    """Return ('AND clause ...', params) for optional date filtering on a timestamptz col."""
    parts, params = [], []
    if start:
        parts.append(f"({col} AT TIME ZONE '{LOCAL_TZ}')::date >= %s")
        params.append(start)
    if end:
        parts.append(f"({col} AT TIME ZONE '{LOCAL_TZ}')::date <= %s")
        params.append(end)
    return (("AND " + " AND ".join(parts)) if parts else "", params)


class ArtistStat(BaseModel):
    name: str
    plays: int


class TrackStat(BaseModel):
    spotify_id: str
    name: str
    artist: str
    album_image_url: str | None
    plays: int


class AlbumStat(BaseModel):
    spotify_id: str
    name: str
    artist: str
    image_url: str | None
    listens: int      # coverage-based album-listen count
    track_plays: int  # raw individual track plays in range


class FavoritesData(BaseModel):
    top_artists: list[ArtistStat]
    top_tracks: list[TrackStat]
    top_albums: list[AlbumStat]


@router.get("/favorites", response_model=FavoritesData)
def favorites(
    start: str | None = Query(None, description="YYYY-MM-DD local start date"),
    end:   str | None = Query(None, description="YYYY-MM-DD local end date"),
    limit: int        = Query(10, ge=1, le=50),
):
    """
    Top artists (by plays), tracks (by plays), and albums (by album-listen count),
    all optionally date-filtered.
    """
    play_frag,   play_params   = _date_where(start, end, "h.played_at")
    listen_frag, listen_params = _date_where(start, end, "al2.started_at")

    with pool.connection() as conn:
        # ── Top artists ───────────────────────────────────────────────────────
        artist_rows = conn.execute(f"""
            SELECT ar.name, count(*) AS plays
            FROM v2.history h
            JOIN v2.tracks t         ON t.id  = h.track_id
            JOIN v2.track_artists ta ON ta.track_id = t.id AND ta.position = 0
            JOIN v2.artists ar       ON ar.id = ta.artist_id
            WHERE h.user_id = 1 {play_frag}
            GROUP BY ar.name
            ORDER BY plays DESC
            LIMIT %s
        """, play_params + [limit]).fetchall()

        # ── Top tracks ────────────────────────────────────────────────────────
        track_rows = conn.execute(f"""
            SELECT t.spotify_id, t.name, ar.name, al.image_url, count(*) AS plays
            FROM v2.history h
            JOIN v2.tracks  t  ON t.id  = h.track_id
            JOIN v2.albums  al ON al.id = t.album_id
            JOIN v2.artists ar ON ar.id = al.artist_id
            WHERE h.user_id = 1 {play_frag}
            GROUP BY t.spotify_id, t.name, ar.name, al.image_url
            ORDER BY plays DESC
            LIMIT %s
        """, play_params + [limit]).fetchall()

        # ── Top albums by listen count ────────────────────────────────────────
        # album_listens filtered by started_at; track_plays filtered by played_at.
        album_rows = conn.execute(f"""
            WITH ranked AS (
                SELECT al2.album_id, count(*) AS listens
                FROM v2.album_listens al2
                WHERE al2.user_id = 1 {listen_frag}
                GROUP BY al2.album_id
                ORDER BY listens DESC
                LIMIT %s
            ),
            tp AS (
                SELECT t.album_id, count(*) AS track_plays
                FROM v2.history h
                JOIN v2.tracks t ON t.id = h.track_id
                WHERE h.user_id = 1 {play_frag}
                  AND t.album_id IN (SELECT album_id FROM ranked)
                GROUP BY t.album_id
            )
            SELECT al.spotify_id, al.name, ar.name, al.image_url,
                   r.listens, coalesce(tp.track_plays, 0)
            FROM ranked r
            JOIN v2.albums  al ON al.id = r.album_id
            JOIN v2.artists ar ON ar.id = al.artist_id
            LEFT JOIN tp       ON tp.album_id = r.album_id
            ORDER BY r.listens DESC
        """, listen_params + [limit] + play_params).fetchall()

    return FavoritesData(
        top_artists=[ArtistStat(name=n, plays=p) for n, p in artist_rows],
        top_tracks=[TrackStat(spotify_id=sid, name=n, artist=ar, album_image_url=img, plays=p)
                    for sid, n, ar, img, p in track_rows],
        top_albums=[AlbumStat(spotify_id=sid, name=n, artist=ar, image_url=img,
                              listens=ls, track_plays=tp)
                    for sid, n, ar, img, ls, tp in album_rows],
    )
