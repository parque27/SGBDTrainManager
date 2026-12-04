"""Stations: GeoJSON layer (PostgreSQL + cache) and autocomplete (Redis Query Engine)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.geo import BBox, optional_bbox
from app.live import search
from app.routers.common import mark_cache
from app.schemas.common import UNAVAILABLE
from app.schemas.network import StationCollection, StationSuggestion
from app.services import network

router = APIRouter(prefix="/stations", tags=["network"], responses=UNAVAILABLE)


@router.get("", response_model=StationCollection)
async def list_stations(response: Response, bbox: Annotated[BBox | None, Depends(optional_bbox)]) -> dict:
    """The 412 stations as GeoJSON points, optionally only those inside `bbox`."""
    stations, source = await network.stations(bbox)
    mark_cache(response, source)
    return stations


@router.get("/autocomplete", response_model=list[StationSuggestion])
async def autocomplete(
    q: Annotated[str, Query(min_length=2, max_length=100, description="Words or prefixes: `barc sants`, `pl cat`")],
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> list[dict]:
    """Prefix search on station names (`FT.SEARCH idx:stations`, Redis). No cache needed: ~1 ms."""
    return await search.stations_autocomplete(q, limit)
