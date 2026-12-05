"""Rail tracks from OpenStreetMap (public.tracks). Big: bbox required and geometry simplified."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.geo import BBox, required_bbox
from app.routers.common import mark_cache
from app.schemas.common import UNAVAILABLE
from app.services import network

router = APIRouter(tags=["network"], responses=UNAVAILABLE)

GEOJSON_RESPONSE = {
    200: {
        "description": "GeoJSON FeatureCollection of LineStrings; properties `way_id`, `name`, `railway`, `usage`, "
        "`gauge`, `electrified`, `maxspeed_kmh`",
        "content": {"application/geo+json": {}},
    }
}


@router.get("/tracks", response_class=Response, responses=GEOJSON_RESPONSE)
async def tracks(
    bbox: Annotated[BBox, Depends(required_bbox)],
    tolerance: Annotated[
        float, Query(ge=0, le=0.01, description="ST_Simplify tolerance in degrees (0.0002 ≈ 20 m; 0 = full detail)")
    ] = 0.0002,
) -> Response:
    """Track segments inside `bbox`. PostGIS builds the GeoJSON text and Redis keeps it for 24 h as is
    (the whole of Catalonia is ~2 MB)."""
    geojson, source = await network.tracks(bbox, tolerance)
    response = Response(geojson, media_type="application/geo+json")
    mark_cache(response, source)
    return response
