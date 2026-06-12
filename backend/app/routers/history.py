from datetime import date, datetime

from fastapi import APIRouter, Query
from pydantic import BaseModel

from ..db import pool

router = APIRouter(tags=["history"])

LOCAL_TZ = "America/Los_Angeles"


class Track(BaseModel):
    id: str
    name: str | None
    album: str | None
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
    clauses: list[str] = []
    params: list = []
    if start:
        clauses.append(f"h.played_at >= (%s::date) AT TIME ZONE '{LOCAL_TZ}'")
        params.append(start)
    if end:
        clauses.append(f"h.played_at < ((%s::date) + 1) AT TIME ZONE '{LOCAL_TZ}'")
        params.append(end)
    if q:
        clauses.append("(t.name ILIKE %s OR t.artist ILIKE %s OR t.album ILIKE %s)")
        like = f"%{q}%"
        params += [like, like, like]
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
    return where, params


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
            f"SELECT count(*) FROM history h JOIN tracks t ON t.id = h.track_id{where}",
            params,
        ).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT h.played_at, t.id, t.name, t.album, t.artist
            FROM history h
            JOIN tracks t ON t.id = h.track_id
            {where}
            ORDER BY h.played_at DESC
            LIMIT %s OFFSET %s
            """,
            params + [per_page, offset],
        ).fetchall()

    items = [
        Play(
            played_at=played_at,
            track=Track(id=tid, name=name, album=album, artist=artist),
        )
        for played_at, tid, name, album, artist in rows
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
            FROM history
            """
        ).fetchone()
    return Bounds(earliest=earliest, latest=latest)
