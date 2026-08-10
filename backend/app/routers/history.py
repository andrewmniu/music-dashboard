from datetime import date, datetime

from fastapi import APIRouter, Query
from pydantic import BaseModel

from ..db import pool

router = APIRouter(tags=["history"])

LOCAL_TZ = "America/Los_Angeles"

_FROM = """
FROM v2.history h
JOIN v2.tracks t ON t.id = h.track_id
JOIN v2.albums al ON al.id = t.album_id
JOIN v2.track_artists ta ON ta.track_id = t.id AND ta.position = 0
JOIN v2.artists ar ON ar.id = ta.artist_id
"""


class Track(BaseModel):
    id: str           # track spotify_id
    name: str | None
    album: str | None
    album_id: str | None  # album spotify_id, for linking to album detail page
    artist: str | None


class Play(BaseModel):
    played_at: datetime
    track: Track


class HistoryPage(BaseModel):
    page: int
    pages: int
    total: int
    items: list[Play]


def _filters(start: date | None, end: date | None, q: str | None):
    """Build a WHERE clause + params from the optional filters."""
    clauses = ["h.user_id = 1"]
    params: list = []
    if start:
        # The ::timestamp cast is load-bearing. Without it Postgres resolves
        # `date AT TIME ZONE tz` by casting the date to timestamptz in the session
        # zone (UTC) and converting *out* to local wall time -- so 2026-07-25 became
        # a naive 2026-07-24 17:00, shifting the whole window ~14h early. Casting to
        # timestamp first makes AT TIME ZONE read it as local midnight and return the
        # timestamptz we actually want.
        clauses.append(f"h.played_at >= (%s::date)::timestamp AT TIME ZONE '{LOCAL_TZ}'")
        params.append(start)
    if end:
        clauses.append(f"h.played_at < ((%s::date) + 1)::timestamp AT TIME ZONE '{LOCAL_TZ}'")
        params.append(end)
    if q:
        clauses.append("(t.name ILIKE %s OR ar.name ILIKE %s OR al.name ILIKE %s)")
        like = f"%{q}%"
        params += [like, like, like]
    return "WHERE " + " AND ".join(clauses), params


@router.get("/history", response_model=HistoryPage)
def get_history(
    page: int = Query(1, ge=1),
    per_page: int = Query(50, ge=1, le=200),
    start: date | None = Query(None, description="inclusive local start date"),
    end: date | None = Query(None, description="inclusive local end date"),
    q: str | None = Query(None, description="search track / artist / album"),
):
    """Plays newest-first, paginated, with optional date-range and text filters."""
    where, params = _filters(start, end, q)
    offset = (page - 1) * per_page
    with pool.connection() as conn:
        total = conn.execute(
            f"SELECT count(*) {_FROM}{where}",
            params,
        ).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT h.played_at, t.spotify_id, t.name, al.name, al.spotify_id, ar.name
            {_FROM}{where}
            ORDER BY h.played_at DESC
            LIMIT %s OFFSET %s
            """,
            params + [per_page, offset],
        ).fetchall()

    items = [
        Play(
            played_at=played_at,
            track=Track(id=tid, name=name, album=album, album_id=album_sid, artist=artist),
        )
        for played_at, tid, name, album, album_sid, artist in rows
    ]
    pages = max(1, (total + per_page - 1) // per_page)
    return HistoryPage(page=page, pages=pages, total=total, items=items)


class Bounds(BaseModel):
    earliest: date
    latest: date


@router.get("/history/bounds", response_model=Bounds)
def history_bounds():
    """Earliest and latest local play dates (for the date picker's range)."""
    with pool.connection() as conn:
        earliest, latest = conn.execute(
            f"""
            SELECT (min(played_at) AT TIME ZONE '{LOCAL_TZ}')::date,
                   (max(played_at) AT TIME ZONE '{LOCAL_TZ}')::date
            FROM v2.history
            WHERE user_id = 1
            """
        ).fetchone()
    return Bounds(earliest=earliest, latest=latest)
