from datetime import date

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..db import pool

router = APIRouter(tags=["album"])

LOCAL_TZ = "America/Los_Angeles"


def _bucket_for_span(days: int) -> str:
    if days <= 45:
        return "day"
    if days <= 300:
        return "week"
    return "month"


class PlayRef(BaseModel):
    played_at: date
    track: str


class PrimePeriod(BaseModel):
    bucket_start: date
    plays: int


class ListenPrime(BaseModel):
    bucket_start: date
    listens: int
    plays: int  # track plays in the same month, as secondary info


class AlbumTrack(BaseModel):
    spotify_id: str
    name: str
    plays: int


class SeriesPoint(BaseModel):
    date: date
    plays: int


class ListenPoint(BaseModel):
    date: date
    listens: int


class AlbumDetail(BaseModel):
    spotify_id: str
    name: str
    artist: str
    image_url: str | None
    release_date: date | None
    total_tracks: int          # the standard edition's length (core_tracks),
                               # so a deluxe reads as the album people mean
    total_plays: int           # individual track plays
    album_listens: int         # coverage-based listen count (0 below 3 tracks)
    first_play: PlayRef
    last_play: PlayRef
    prime: PrimePeriod
    bucket: str
    series: list[SeriesPoint]
    tracks: list[AlbumTrack]   # ordered by play count desc
    # Listen-based counterparts, all None/empty when the album has no detected
    # listens (singles, sub-floor albums); the UI falls back to the play stats.
    first_listen: date | None
    last_listen: date | None
    listen_prime: ListenPrime | None
    listen_series: list[ListenPoint]  # aligned to `series` buckets, 0-filled


@router.get("/album/{spotify_id}", response_model=AlbumDetail)
def album_detail(spotify_id: str):
    """Stats for a single album: track plays, coverage-based listen count, series."""
    with pool.connection() as conn:
        meta = conn.execute(
            """
            SELECT al.id, al.name, ar.name, al.image_url, al.release_date,
                   coalesce(al.core_tracks, al.total_tracks)
            FROM v2.albums al
            JOIN v2.artists ar ON ar.id = al.artist_id
            WHERE al.spotify_id = %s
            """,
            [spotify_id],
        ).fetchone()

        if not meta:
            raise HTTPException(404, f"Album not found: {spotify_id}")

        album_id, album_name, artist_name, image_url, release_date, total_tracks = meta

        total = conn.execute(
            """
            SELECT count(*)
            FROM v2.history h
            JOIN v2.tracks t ON t.id = h.track_id
            WHERE t.album_id = %s AND h.user_id = 1
            """,
            [album_id],
        ).fetchone()[0]

        if total == 0:
            raise HTTPException(404, f"Album not found in history: {spotify_id}")

        first_row = conn.execute(
            f"""
            SELECT (h.played_at AT TIME ZONE '{LOCAL_TZ}')::date, t.name
            FROM v2.history h
            JOIN v2.tracks t ON t.id = h.track_id
            WHERE t.album_id = %s AND h.user_id = 1
            ORDER BY h.played_at ASC LIMIT 1
            """,
            [album_id],
        ).fetchone()

        last_row = conn.execute(
            f"""
            SELECT (h.played_at AT TIME ZONE '{LOCAL_TZ}')::date, t.name
            FROM v2.history h
            JOIN v2.tracks t ON t.id = h.track_id
            WHERE t.album_id = %s AND h.user_id = 1
            ORDER BY h.played_at DESC LIMIT 1
            """,
            [album_id],
        ).fetchone()

        prime_row = conn.execute(
            f"""
            SELECT date_trunc('month', h.played_at AT TIME ZONE '{LOCAL_TZ}')::date AS bucket,
                   count(*) AS plays
            FROM v2.history h
            JOIN v2.tracks t ON t.id = h.track_id
            WHERE t.album_id = %s AND h.user_id = 1
            GROUP BY bucket ORDER BY plays DESC LIMIT 1
            """,
            [album_id],
        ).fetchone()

        span_days = (last_row[0] - first_row[0]).days + 1
        bucket = _bucket_for_span(span_days)

        series_rows = conn.execute(
            f"""
            SELECT date_trunc(%s, h.played_at AT TIME ZONE '{LOCAL_TZ}')::date AS b,
                   count(*) AS plays
            FROM v2.history h
            JOIN v2.tracks t ON t.id = h.track_id
            WHERE t.album_id = %s AND h.user_id = 1
            GROUP BY b ORDER BY b
            """,
            [bucket, album_id],
        ).fetchall()

        track_rows = conn.execute(
            """
            SELECT t.spotify_id, t.name, count(*) AS plays
            FROM v2.history h
            JOIN v2.tracks t ON t.id = h.track_id
            WHERE t.album_id = %s AND h.user_id = 1
            GROUP BY t.spotify_id, t.name
            ORDER BY plays DESC
            """,
            [album_id],
        ).fetchall()

        listen_count = conn.execute(
            "SELECT count(*) FROM v2.album_listens WHERE album_id = %s AND user_id = 1",
            [album_id],
        ).fetchone()[0]

        # ── Listen-based stats (the album-play algorithm's output) ────────────
        first_listen = last_listen = listen_prime = None
        listen_series: list[ListenPoint] = []

        if listen_count > 0:
            # A pass runs from the first to the last play of that listen, so
            # "first" reads off started_at and "last" off ended_at.
            first_listen, last_listen = conn.execute(
                f"""
                SELECT (min(started_at) AT TIME ZONE '{LOCAL_TZ}')::date,
                       (max(ended_at)   AT TIME ZONE '{LOCAL_TZ}')::date
                FROM v2.album_listens
                WHERE album_id = %s AND user_id = 1
                """,
                [album_id],
            ).fetchone()

            prime_listen_row = conn.execute(
                f"""
                WITH top AS (
                    SELECT date_trunc('month', started_at AT TIME ZONE '{LOCAL_TZ}')::date AS b,
                           count(*) AS listens
                    FROM v2.album_listens
                    WHERE album_id = %s AND user_id = 1
                    GROUP BY b ORDER BY listens DESC LIMIT 1
                )
                SELECT top.b, top.listens,
                       (SELECT count(*)
                        FROM v2.history h
                        JOIN v2.tracks t ON t.id = h.track_id
                        WHERE h.user_id = 1 AND t.album_id = %s
                          AND date_trunc('month', h.played_at AT TIME ZONE '{LOCAL_TZ}')::date = top.b)
                FROM top
                """,
                [album_id, album_id],
            ).fetchone()
            listen_prime = ListenPrime(
                bucket_start=prime_listen_row[0],
                listens=prime_listen_row[1],
                plays=prime_listen_row[2],
            )

            # Bucketed on the same grain as the play series. Every listen starts
            # on a play of this album, so its bucket is always present in
            # series_rows — aligning to those buckets drops nothing and keeps
            # both chart modes on an identical x-axis.
            counts = dict(conn.execute(
                f"""
                SELECT date_trunc(%s, started_at AT TIME ZONE '{LOCAL_TZ}')::date AS b,
                       count(*) AS listens
                FROM v2.album_listens
                WHERE album_id = %s AND user_id = 1
                GROUP BY b
                """,
                [bucket, album_id],
            ).fetchall())
            listen_series = [ListenPoint(date=d, listens=counts.get(d, 0))
                             for d, _ in series_rows]

    return AlbumDetail(
        spotify_id=spotify_id,
        name=album_name,
        artist=artist_name,
        image_url=image_url,
        release_date=release_date,
        total_tracks=total_tracks,
        total_plays=total,
        album_listens=listen_count,
        first_play=PlayRef(played_at=first_row[0], track=first_row[1]),
        last_play=PlayRef(played_at=last_row[0], track=last_row[1]),
        prime=PrimePeriod(bucket_start=prime_row[0], plays=prime_row[1]),
        bucket=bucket,
        series=[SeriesPoint(date=d, plays=p) for d, p in series_rows],
        tracks=[AlbumTrack(spotify_id=sid, name=n, plays=p) for sid, n, p in track_rows],
        first_listen=first_listen,
        last_listen=last_listen,
        listen_prime=listen_prime,
        listen_series=listen_series,
    )
