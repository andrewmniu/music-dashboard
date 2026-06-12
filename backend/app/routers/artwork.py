from fastapi import APIRouter, Query

from ..spotify import artwork

router = APIRouter(tags=["artwork"])


@router.get("/artwork")
def get_artwork(ids: str = Query(..., description="comma-separated Spotify track ids")):
    """Map each track id to a thumbnail album-art URL (or null)."""
    id_list = [i for i in ids.split(",") if i]
    return artwork.for_ids(id_list)
