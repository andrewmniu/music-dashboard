from datetime import date, timedelta

from fastapi import APIRouter, Query
from pydantic import BaseModel

from ..db import pool

router = APIRouter(tags=["trends"])


def _bucket_for_span(days: int) -> str:
    """Pick a time-bucket granularity that keeps the x-axis readable.

    Short ranges get daily resolution, medium ranges (a few weeks up to ~10
    months, e.g. a 3-month window) weekly, and long ranges monthly.
    """
    if days <= 45:
        return "day"
    if days <= 300:
        return "week"
    return "month"


def _bucket_seq(first: date, last: date, bucket: str) -> list[date]:
    """Continuous bucket-start dates from first..last for the given unit."""
    out: list[date] = []
    if bucket == "month":
        y, m = first.year, first.month
        while (y, m) <= (last.year, last.month):
            out.append(date(y, m, 1))
            m += 1
            if m > 12:
                y, m = y + 1, 1
    else:
        step = timedelta(days=1 if bucket == "day" else 7)
        cur = first
        while cur <= last:
            out.append(cur)
            cur += step
    return out


def _day_filters(start: date | None, end: date | None):
    """Date-range WHERE clauses on adp.day (already local Pacific date from matview).

    Always includes user_id = 1 so the returned string is always a complete WHERE clause.
    """
    clauses = ["adp.user_id = 1"]
    params: list = []
    if start:
        clauses.append("adp.day >= %s")
        params.append(start)
    if end:
        clauses.append("adp.day <= %s")
        params.append(end)
    return "WHERE " + " AND ".join(clauses), params


class ArtistTrends(BaseModel):
    artists: list[str]  # series shown, ranked by total plays in range (desc)
    bucket: str  # "day" | "week" | "month"
    dates: list[str]  # continuous bucket-start dates (YYYY-MM-DD)
    points: list[dict]  # [{ "date": "2024-01-01", "<artist>": <plays>, ... }]


def _resolve_artists(conn, where, params, artists, limit):
    """Either the caller's explicit artist list, or the top-N within range."""
    if artists:
        rows = conn.execute(
            f"""
            SELECT ar.name
            FROM v2.artist_daily_plays adp
            JOIN v2.artists ar ON ar.id = adp.artist_id
            {where} AND ar.name = ANY(%s)
            GROUP BY ar.name
            ORDER BY sum(adp.plays) DESC, ar.name
            """,
            params + [artists],
        ).fetchall()
        return [a for (a,) in rows]
    rows = conn.execute(
        f"""
        SELECT ar.name
        FROM v2.artist_daily_plays adp
        JOIN v2.artists ar ON ar.id = adp.artist_id
        {where}
        GROUP BY ar.name
        ORDER BY sum(adp.plays) DESC, ar.name
        LIMIT %s
        """,
        params + [limit],
    ).fetchall()
    return [a for (a,) in rows]


@router.get("/artists/trends", response_model=ArtistTrends)
def artist_trends(
    start: date | None = Query(None, description="inclusive local start date"),
    end: date | None = Query(None, description="inclusive local end date"),
    limit: int = Query(8, ge=1, le=20, description="top-N count when no artists given"),
    artists: list[str] | None = Query(
        None, description="artists to plot (repeatable param; overrides top-N)"
    ),
    bucket: str | None = Query(
        None, description="force 'day'|'week'|'month' (else auto from span)"
    ),
):
    """Per-artist play counts over time, bucketed by day/week/month to fit the range.

    With ``artists`` it plots exactly those; otherwise it seeds with the top-N
    artists in the range. Shaped for a Tremor line chart: ``points`` is one row
    per bucket with an integer key per artist (0-filled).
    """
    want = [a.strip() for a in artists if a.strip()] if artists else None
    where, params = _day_filters(start, end)

    with pool.connection() as conn:
        names = _resolve_artists(conn, where, params, want, limit)
        if not names:
            return ArtistTrends(artists=[], bucket="month", dates=[], points=[])

        if bucket in ("day", "week", "month"):
            chosen = bucket
        else:
            if start and end:
                span_days = (end - start).days + 1
            else:
                lo, hi = conn.execute(
                    f"""
                    SELECT min(adp.day), max(adp.day)
                    FROM v2.artist_daily_plays adp
                    JOIN v2.artists ar ON ar.id = adp.artist_id
                    {where} AND ar.name = ANY(%s)
                    """,
                    params + [names],
                ).fetchone()
                span_days = (hi - lo).days + 1 if lo and hi else 0
            chosen = _bucket_for_span(span_days)
        bucket = chosen

        rows = conn.execute(
            f"""
            SELECT date_trunc(%s, adp.day::timestamp)::date AS b,
                   ar.name,
                   sum(adp.plays) AS plays
            FROM v2.artist_daily_plays adp
            JOIN v2.artists ar ON ar.id = adp.artist_id
            {where} AND ar.name = ANY(%s)
            GROUP BY 1, 2
            ORDER BY 1
            """,
            [bucket] + params + [names],
        ).fetchall()

    by_bucket: dict[date, dict[str, int]] = {}
    for b, artist, plays in rows:
        by_bucket.setdefault(b, {})[artist] = plays

    present = sorted(by_bucket)
    seq = _bucket_seq(present[0], present[-1], bucket) if present else []
    dates = [d.isoformat() for d in seq]
    points = [
        {
            "date": d.isoformat(),
            **{a: by_bucket.get(d, {}).get(a, 0) for a in names},
        }
        for d in seq
    ]
    return ArtistTrends(artists=names, bucket=bucket, dates=dates, points=points)


class ArtistList(BaseModel):
    artists: list[str]


@router.get("/artists/top", response_model=ArtistList)
def top_artists(
    start: date | None = Query(None, description="inclusive local start date"),
    end: date | None = Query(None, description="inclusive local end date"),
    limit: int = Query(5, ge=1, le=20),
    bucket: str | None = Query(None, description="time bucket for sup-norm ranking ('day'|'week'|'month')"),
):
    """Top artists by peak bucket count (sup norm) in the range."""
    where, params = _day_filters(start, end)

    if bucket in ("day", "week", "month"):
        chosen = bucket
    else:
        span_days = (end - start).days + 1 if start and end else 365
        chosen = _bucket_for_span(span_days)

    with pool.connection() as conn:
        rows = conn.execute(
            f"""
            SELECT ar.name
            FROM (
                SELECT artist_id, MAX(period_plays) AS peak
                FROM (
                    SELECT adp.artist_id,
                           date_trunc(%s, adp.day::timestamp)::date AS b,
                           sum(adp.plays) AS period_plays
                    FROM v2.artist_daily_plays adp
                    {where}
                    GROUP BY adp.artist_id, b
                ) bucketed
                GROUP BY artist_id
            ) peaked
            JOIN v2.artists ar ON ar.id = peaked.artist_id
            ORDER BY peak DESC, ar.name
            LIMIT %s
            """,
            [chosen] + params + [limit],
        ).fetchall()
    return ArtistList(artists=[a for (a,) in rows])


@router.get("/artists/search", response_model=ArtistList)
def search_artists(
    q: str = Query(..., min_length=1, description="artist name substring"),
    limit: int = Query(10, ge=1, le=25),
):
    """Artists whose name matches ``q``, most-played first (for the add-artist box)."""
    with pool.connection() as conn:
        rows = conn.execute(
            """
            SELECT ar.name
            FROM v2.artist_daily_plays adp
            JOIN v2.artists ar ON ar.id = adp.artist_id
            WHERE adp.user_id = 1
              AND ar.name ILIKE %s
            GROUP BY ar.name
            ORDER BY sum(adp.plays) DESC, ar.name
            LIMIT %s
            """,
            [f"%{q}%", limit],
        ).fetchall()
    return ArtistList(artists=[a for (a,) in rows])
