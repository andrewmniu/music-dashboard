from datetime import datetime

from fastapi import APIRouter, Query
from pydantic import BaseModel

from ..db import pool

router = APIRouter(tags=["history"])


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


@router.get("/history", response_model=HistoryPage)
def get_history(
    page: int = Query(1, ge=1),
    per_page: int = Query(50, ge=1, le=200),
):
    """Most recent plays, newest first, paginated."""
    offset = (page - 1) * per_page
    with pool.connection() as conn:
        total = conn.execute("SELECT count(*) FROM history").fetchone()[0]
        rows = conn.execute(
            """
            SELECT h.played_at, t.id, t.name, t.album, t.artist
            FROM history h
            JOIN tracks t ON t.id = h.track_id
            ORDER BY h.played_at DESC
            LIMIT %s OFFSET %s
            """,
            (per_page, offset),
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
