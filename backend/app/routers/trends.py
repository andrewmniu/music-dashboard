from datetime import date, timedelta

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from ..artist_images import artist_image_urls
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
    # A forced daily bucket over arbitrary dates must never allocate millions of points.
    if (last - first).days > 36525 or last.year == 9999:
        raise HTTPException(422, "Choose a date range of at most 100 years")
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
    image_urls: dict[str, str] = Field(default_factory=dict)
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
        None, max_length=25, description="artists to plot (repeatable param; overrides top-N)"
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
        images = artist_image_urls(conn, names)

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
    return ArtistTrends(artists=names, image_urls=images, bucket=bucket, dates=dates, points=points)


class ArtistList(BaseModel):
    artists: list[str]
    image_urls: dict[str, str]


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
        names = [name for (name,) in rows]
        images = artist_image_urls(conn, names)
    return ArtistList(artists=names, image_urls=images)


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
        names = [name for (name,) in rows]
        images = artist_image_urls(conn, names)
    return ArtistList(artists=names, image_urls=images)


# Keep the filter on the timestamptz so Postgres can use the started_at index.
# Convert each boundary independently for Pacific daylight-saving changes.
_ALBUM_DAY = "(al.started_at AT TIME ZONE 'America/Los_Angeles')"


def _album_filters(start: date | None, end: date | None) -> tuple[str, list[date]]:
    if start and end and start > end:
        raise HTTPException(422, "start must be on or before end")
    clauses = ["al.user_id = 1"]
    params: list[date] = []
    if start:
        clauses.append(
            "al.started_at >= %s::date::timestamp AT TIME ZONE 'America/Los_Angeles'"
        )
        params.append(start)
    if end:
        clauses.append(
            "al.started_at < (%s::date + 1)::timestamp AT TIME ZONE 'America/Los_Angeles'"
        )
        params.append(end)
    return " AND ".join(clauses), params


def _bucket_start(day: date, bucket: str) -> date:
    if bucket == "month":
        return day.replace(day=1)
    if bucket == "week":
        return day - timedelta(days=day.weekday())
    return day


class AlbumTrendItem(BaseModel):
    spotify_id: str
    name: str
    artist: str
    image_url: str | None


class AlbumTrendPoint(BaseModel):
    date: str
    counts: dict[str, int]


class AlbumList(BaseModel):
    albums: list[AlbumTrendItem]


class AlbumTrends(AlbumList):
    bucket: str
    dates: list[str]
    points: list[AlbumTrendPoint]


def _album_items(rows) -> list[AlbumTrendItem]:
    return [
        AlbumTrendItem(spotify_id=spotify_id, name=name, artist=artist, image_url=image_url)
        for spotify_id, name, artist, image_url in rows
    ]


def _album_peak_ranking(conn, where, params, bucket, limit) -> list[AlbumTrendItem]:
    rows = conn.execute(
        f"""
        WITH bucketed AS (
            SELECT al.album_id,
                   date_trunc(%s, {_ALBUM_DAY})::date AS bucket_start,
                   count(*) AS listens
            FROM v2.album_listens al
            WHERE {where}
            GROUP BY al.album_id, bucket_start
        ),
        peaks AS (
            SELECT album_id, max(listens) AS peak
            FROM bucketed
            GROUP BY album_id
        )
        SELECT a.spotify_id, a.name, ar.name, a.image_url
        FROM peaks
        JOIN v2.albums a ON a.id = peaks.album_id
        JOIN v2.artists ar ON ar.id = a.artist_id
        WHERE a.spotify_id IS NOT NULL
        ORDER BY peaks.peak DESC, a.name, ar.name, a.spotify_id
        LIMIT %s
        """,
        [bucket, *params, limit],
    ).fetchall()
    return _album_items(rows)


@router.get("/albums/top", response_model=AlbumList)
def top_albums(
    start: date | None = Query(None, description="inclusive Pacific start date"),
    end: date | None = Query(None, description="inclusive Pacific end date"),
    limit: int = Query(5, ge=1, le=20),
    bucket: str | None = Query(None, description="day, week, or month"),
):
    """Rank albums by their largest per-bucket count of detected listens."""
    where, params = _album_filters(start, end)
    span_days = (end - start).days + 1 if start and end else 365
    chosen = bucket if bucket in ("day", "week", "month") else _bucket_for_span(span_days)
    with pool.connection() as conn:
        return AlbumList(albums=_album_peak_ranking(conn, where, params, chosen, limit))


@router.get("/albums/search", response_model=AlbumList)
def search_albums(
    q: str = Query(..., min_length=1, max_length=200),
    start: date | None = Query(None, description="inclusive Pacific start date"),
    end: date | None = Query(None, description="inclusive Pacific end date"),
    limit: int = Query(10, ge=1, le=25),
):
    """Find listened albums by title or artist in the requested date range."""
    where, params = _album_filters(start, end)
    term = f"%{q.strip()}%"
    with pool.connection() as conn:
        rows = conn.execute(
            f"""
            SELECT a.spotify_id, a.name, ar.name, a.image_url
            FROM v2.album_listens al
            JOIN v2.albums a ON a.id = al.album_id
            JOIN v2.artists ar ON ar.id = a.artist_id
            WHERE {where}
              AND a.spotify_id IS NOT NULL
              AND (a.name ILIKE %s OR ar.name ILIKE %s)
            GROUP BY a.id, ar.id
            ORDER BY count(*) DESC, a.name, ar.name, a.spotify_id
            LIMIT %s
            """,
            [*params, term, term, limit],
        ).fetchall()
    return AlbumList(albums=_album_items(rows))


@router.get("/albums/trends", response_model=AlbumTrends)
def album_trends(
    start: date | None = Query(None, description="inclusive Pacific start date"),
    end: date | None = Query(None, description="inclusive Pacific end date"),
    limit: int = Query(5, ge=1, le=20),
    albums: list[str] | None = Query(None, max_length=25, description="repeatable Spotify album ID"),
    bucket: str | None = Query(None, description="day, week, or month"),
):
    """Count coverage-based album listens by Pacific start date."""
    where, params = _album_filters(start, end)
    want = list(dict.fromkeys(a.strip() for a in albums or [] if a.strip()))
    with pool.connection() as conn:
        first, last = start, end
        if first is None or last is None:
            lo, hi = conn.execute(
                f"""
                SELECT (min(al.started_at) AT TIME ZONE 'America/Los_Angeles')::date,
                       (max(al.started_at) AT TIME ZONE 'America/Los_Angeles')::date
                FROM v2.album_listens al WHERE {where}
                """,
                params,
            ).fetchone()
            first, last = first or lo, last or hi

        span_days = (last - first).days + 1 if first and last else 365
        chosen = bucket if bucket in ("day", "week", "month") else _bucket_for_span(span_days)
        if want:
            metadata = conn.execute(
                """
                SELECT a.spotify_id, a.name, ar.name, a.image_url
                FROM v2.albums a
                JOIN v2.artists ar ON ar.id = a.artist_id
                WHERE a.spotify_id = ANY(%s)
                  AND EXISTS (
                      SELECT 1 FROM v2.album_listens al
                      WHERE al.user_id = 1 AND al.album_id = a.id
                  )
                """,
                [want],
            ).fetchall()
            by_id = {item.spotify_id: item for item in _album_items(metadata)}
            items = [by_id[album_id] for album_id in want if album_id in by_id]
        else:
            items = _album_peak_ranking(conn, where, params, chosen, limit)
        if not items or not first or not last:
            return AlbumTrends(albums=items, bucket=chosen, dates=[], points=[])

        rows = conn.execute(
            f"""
            SELECT date_trunc(%s, {_ALBUM_DAY})::date AS bucket_start,
                   a.spotify_id, count(*) AS listens
            FROM v2.album_listens al
            JOIN v2.albums a ON a.id = al.album_id
            WHERE {where} AND a.spotify_id = ANY(%s)
            GROUP BY bucket_start, a.spotify_id
            """,
            [chosen, *params, [item.spotify_id for item in items]],
        ).fetchall()

    by_bucket: dict[date, dict[str, int]] = {}
    for bucket_day, album_id, count in rows:
        by_bucket.setdefault(bucket_day, {})[album_id] = count

    points = []
    for day in _bucket_seq(_bucket_start(first, chosen), _bucket_start(last, chosen), chosen):
        counts = by_bucket.get(day, {})
        points.append(AlbumTrendPoint(
            date=day.isoformat(),
            counts={item.spotify_id: counts.get(item.spotify_id, 0) for item in items},
        ))
    return AlbumTrends(albums=items, bucket=chosen, dates=[p.date for p in points], points=points)
