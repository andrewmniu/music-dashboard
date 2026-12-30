from datetime import date
from typing import Literal

from fastapi import APIRouter, Query
from psycopg import Connection
from psycopg.rows import dict_row
from pydantic import BaseModel

from ..artist_images import artist_image_urls
from ..db import pool

router = APIRouter(tags=["favorites"])

LOCAL_TZ = "America/Los_Angeles"
Category = Literal["artists", "tracks", "albums"]


def _date_where(start: date | None, end: date | None, timestamp: str) -> tuple[str, list[date]]:
    """Filter on the indexed timestamp using Pacific midnight boundaries."""
    parts, params = [], []
    if start:
        parts.append(f"{timestamp} >= %s::date::timestamp AT TIME ZONE '{LOCAL_TZ}'")
        params.append(start)
    if end:
        parts.append(f"{timestamp} < (%s::date + 1)::timestamp AT TIME ZONE '{LOCAL_TZ}'")
        params.append(end)
    return "".join(f" AND {part}" for part in parts), params


class ArtistStat(BaseModel):
    name: str
    plays: int
    image_url: str | None = None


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
    listens: int
    track_plays: int


class FavoritesData(BaseModel):
    top_artists: list[ArtistStat]
    top_tracks: list[TrackStat]
    top_albums: list[AlbumStat]


class FavoritesPage(BaseModel):
    page: int
    pages: int
    total: int
    items: list[ArtistStat | TrackStat | AlbumStat]


def _ranking_select(category: Category, start: date | None, end: date | None):
    """Return the grouped query, parameters and deterministic ordering."""
    plays, play_params = _date_where(start, end, "h.played_at")
    if category == "artists":
        # Match artist details, whose URL and aggregation are keyed by name.
        return f"""
            SELECT ar.name, count(*) AS plays
            FROM v2.history h
            JOIN v2.track_artists ta ON ta.track_id = h.track_id AND ta.position = 0
            JOIN v2.artists ar ON ar.id = ta.artist_id
            WHERE h.user_id = 1 {plays}
            GROUP BY ar.name
        """, play_params, "plays DESC, name"
    if category == "tracks":
        return f"""
            SELECT t.spotify_id, t.name, ar.name AS artist,
                   al.image_url AS album_image_url, count(*) AS plays
            FROM v2.history h
            JOIN v2.tracks t ON t.id = h.track_id
            JOIN v2.albums al ON al.id = t.album_id
            JOIN v2.artists ar ON ar.id = al.artist_id
            WHERE h.user_id = 1 {plays}
            GROUP BY t.spotify_id, t.name, ar.name, al.image_url
        """, play_params, "plays DESC, name, spotify_id"

    listens, listen_params = _date_where(start, end, "l.started_at")
    return f"""
        SELECT al.id AS album_id, al.spotify_id, al.name, ar.name AS artist,
               al.image_url, count(*) AS listens
        FROM v2.album_listens l
        JOIN v2.albums al ON al.id = l.album_id
        JOIN v2.artists ar ON ar.id = al.artist_id
        WHERE l.user_id = 1 {listens}
        GROUP BY al.id, al.spotify_id, al.name, ar.name, al.image_url
    """, listen_params, "listens DESC, name, spotify_id"


def _ranking_rows(
    conn: Connection,
    category: Category,
    start: date | None,
    end: date | None,
    limit: int,
    *,
    offset: int = 0,
    include_total: bool = False,
):
    ranking, filters, order = _ranking_select(category, start, end)
    params: list = [*filters, limit, offset]
    query = f"""
        WITH ranked AS ({ranking}),
        requested AS (
            SELECT * FROM ranked ORDER BY {order} LIMIT %s OFFSET %s
        )
    """
    fields = "requested.*"
    source = "requested"
    if include_total:
        # Keep the total when a bookmark points past the final page.
        fields += ", totals.total"
        source = "(SELECT count(*) AS total FROM ranked) totals LEFT JOIN requested ON TRUE"
    if category == "albums":
        # Count track plays only on the albums visible on this page. Album
        # listens are dated by their Pacific start date and remain the rank key.
        plays, play_params = _date_where(start, end, "h.played_at")
        query += f"""
            , track_counts AS (
                SELECT t.album_id, count(*) AS track_plays
                FROM requested r
                JOIN v2.tracks t ON t.album_id = r.album_id
                JOIN v2.history h ON h.track_id = t.id
                WHERE h.user_id = 1 {plays}
                GROUP BY t.album_id
            )
        """
        params.extend(play_params)
        source += " LEFT JOIN track_counts USING (album_id)"
        fields += ", coalesce(track_counts.track_plays, 0) AS track_plays"

    with conn.cursor(row_factory=dict_row) as cursor:
        rows = cursor.execute(
            f"{query} SELECT {fields} FROM {source} ORDER BY {order}",
            params,
        ).fetchall()
    total = rows[0]["total"] if include_total else 0
    rows = [row for row in rows if row["name"] is not None]
    if category == "artists":
        images = artist_image_urls(conn, [row["name"] for row in rows])
        for row in rows:
            row["image_url"] = images.get(row["name"])
    return rows, total


@router.get("/favorites", response_model=FavoritesData)
def favorites(
    start: date | None = Query(None, description="Inclusive Pacific start date"),
    end: date | None = Query(None, description="Inclusive Pacific end date"),
    limit: int = Query(10, ge=1, le=50),
):
    """Return the requested top picks in each category."""
    with pool.connection() as conn:
        artists, _ = _ranking_rows(conn, "artists", start, end, limit)
        tracks, _ = _ranking_rows(conn, "tracks", start, end, limit)
        albums, _ = _ranking_rows(conn, "albums", start, end, limit)
    return FavoritesData(
        top_artists=[ArtistStat.model_validate(row) for row in artists],
        top_tracks=[TrackStat.model_validate(row) for row in tracks],
        top_albums=[AlbumStat.model_validate(row) for row in albums],
    )


@router.get("/favorites/{category}", response_model=FavoritesPage)
def favorites_page(
    category: Category,
    start: date | None = Query(None, description="Inclusive Pacific start date"),
    end: date | None = Query(None, description="Inclusive Pacific end date"),
    page: int = Query(1, ge=1),
    per_page: int = Query(25, ge=1, le=100),
):
    """Page through a single ranking using the same ordering as the summary."""
    with pool.connection() as conn:
        rows, total = _ranking_rows(
            conn, category, start, end, per_page,
            offset=(page - 1) * per_page, include_total=True,
        )
    item_type = {"artists": ArtistStat, "tracks": TrackStat, "albums": AlbumStat}[category]
    pages = max(1, (total + per_page - 1) // per_page)
    return FavoritesPage(page=page, pages=pages, total=total, items=[
        item_type.model_validate(row) for row in rows
    ])
