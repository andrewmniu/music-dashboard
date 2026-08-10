from datetime import date, timedelta

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..db import pool

router = APIRouter(tags=["track"])

LOCAL_TZ = "America/Los_Angeles"


def _bucket_for_span(days: int) -> str:
    if days <= 45:
        return "day"
    if days <= 300:
        return "week"
    return "month"


class PrimePeriod(BaseModel):
    bucket_start: date
    plays: int


class SeriesPoint(BaseModel):
    date: date
    plays: int


class TrackDetail(BaseModel):
    spotify_id: str
    name: str
    artist: str
    album: str
    album_spotify_id: str
    album_image_url: str | None
    album_listens: int        # full album listens that included this track
    album_total_listens: int  # full listens of the parent album, for context
    total_plays: int          # individual track plays
    first_play: date
    last_play: date
    prime: PrimePeriod
    bucket: str
    series: list[SeriesPoint]


@router.get("/track/{spotify_id}", response_model=TrackDetail)
def track_detail(spotify_id: str):
    """Stats for a single track: play counts, first/last play, prime month, history series."""
    with pool.connection() as conn:
        # Resolve track metadata and internal id in one shot.
        meta = conn.execute(
            """
            SELECT t.id, t.name, ar.name, al.id, al.name, al.spotify_id, al.image_url
            FROM v2.tracks t
            JOIN v2.albums al ON al.id = t.album_id
            JOIN v2.artists ar ON ar.id = al.artist_id
            WHERE t.spotify_id = %s
            """,
            [spotify_id],
        ).fetchone()

        if not meta:
            raise HTTPException(404, f"Track not found: {spotify_id}")

        track_id, track_name, artist_name, album_id, album_name, album_sid, album_img = meta

        total = conn.execute(
            "SELECT count(*) FROM v2.history WHERE track_id = %s AND user_id = 1",
            [track_id],
        ).fetchone()[0]

        if total == 0:
            raise HTTPException(404, f"Track not found in history: {spotify_id}")

        # A track has no album-listen count of its own, so the album-level count
        # for it is how many of the parent album's full listens (detected passes
        # in v2.album_listens) actually included this track.
        listen_row = conn.execute(
            """
            SELECT count(*) FILTER (WHERE EXISTS (
                       SELECT 1 FROM v2.history h
                       WHERE h.user_id = 1 AND h.track_id = %s
                         AND h.played_at BETWEEN l.started_at AND l.ended_at)),
                   count(*)
            FROM v2.album_listens l
            WHERE l.user_id = 1 AND l.album_id = %s
            """,
            [track_id, album_id],
        ).fetchone()
        album_listens, album_total_listens = listen_row

        bounds = conn.execute(
            """
            SELECT (min(played_at) AT TIME ZONE %s)::date,
                   (max(played_at) AT TIME ZONE %s)::date
            FROM v2.history WHERE track_id = %s AND user_id = 1
            """,
            [LOCAL_TZ, LOCAL_TZ, track_id],
        ).fetchone()
        first_play, last_play = bounds

        prime_row = conn.execute(
            f"""
            SELECT date_trunc('month', played_at AT TIME ZONE '{LOCAL_TZ}')::date AS bucket,
                   count(*) AS plays
            FROM v2.history
            WHERE track_id = %s AND user_id = 1
            GROUP BY bucket ORDER BY plays DESC LIMIT 1
            """,
            [track_id],
        ).fetchone()

        span_days = (last_play - first_play).days + 1
        bucket = _bucket_for_span(span_days)

        series_rows = conn.execute(
            f"""
            SELECT date_trunc(%s, played_at AT TIME ZONE '{LOCAL_TZ}')::date AS b,
                   count(*) AS plays
            FROM v2.history
            WHERE track_id = %s AND user_id = 1
            GROUP BY b ORDER BY b
            """,
            [bucket, track_id],
        ).fetchall()

    return TrackDetail(
        spotify_id=spotify_id,
        name=track_name,
        artist=artist_name,
        album=album_name,
        album_spotify_id=album_sid,
        album_image_url=album_img,
        album_listens=album_listens,
        album_total_listens=album_total_listens,
        total_plays=total,
        first_play=first_play,
        last_play=last_play,
        prime=PrimePeriod(bucket_start=prime_row[0], plays=prime_row[1]),
        bucket=bucket,
        series=[SeriesPoint(date=d, plays=p) for d, p in series_rows],
    )
