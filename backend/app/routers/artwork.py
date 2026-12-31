from fastapi import APIRouter, Query

from ..config import settings
from ..db import pool
from ..spotify import artwork

router = APIRouter(tags=["artwork"])


@router.get("/artwork")
def get_artwork(ids: str = Query(..., description="comma-separated Spotify track ids")):
    """Map each track id to a thumbnail album-art URL (or null).

    Served from v2.albums.image_url where available; private builds can fall back to the Spotify
    API for any track ids not found in the DB.
    """
    id_list = [i for i in ids.split(",") if i]
    if not id_list:
        return {}

    with pool.connection() as conn:
        rows = conn.execute(
            """
            SELECT t.spotify_id, al.image_url
            FROM v2.tracks t
            JOIN v2.albums al ON al.id = t.album_id
            WHERE t.spotify_id = ANY(%s)
              AND al.image_url IS NOT NULL
              AND al.image_url != ''
            """,
            [id_list],
        ).fetchall()
    result: dict[str, str | None] = {spotify_id: url for spotify_id, url in rows}

    missing = [i for i in id_list if i not in result]
    if (missing and not settings.public_dashboard and settings.spotify_client_id
            and settings.spotify_client_secret and settings.spotify_refresh_token):
        result.update(artwork.for_ids(missing))

    for i in id_list:
        result.setdefault(i, None)

    return result
