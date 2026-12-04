"""Lines (public.routes) and their shapes. Cached in Redis (`cache:v1:...`); `X-Cache` says HIT or MISS."""

from fastapi import APIRouter, HTTPException, Response

from app.routers.common import mark_cache
from app.schemas.common import NOT_FOUND, UNAVAILABLE
from app.schemas.network import Route, ShapeCollection
from app.services import network

router = APIRouter(prefix="/routes", tags=["network"], responses=UNAVAILABLE)

ROUTES_KEY = network.ROUTES_KEY  # used by the tests


@router.get("", response_model=list[Route])
async def list_routes(response: Response) -> list[dict]:
    """Every line (one `route_id` per operator line, sometimes per direction), with its colour."""
    routes, source = await network.routes()
    mark_cache(response, source)
    return routes


@router.get("/{route_id}/shape", response_model=ShapeCollection, responses=NOT_FOUND)
async def route_shape(route_id: str, response: Response) -> dict:
    """Geometry of a line as GeoJSON: one feature per distinct shape of its trips (usually one per direction).
    Lines without shapes in the timetable (some RENFE ones) return an empty collection."""
    shape, source = await network.route_shape(route_id)
    if shape is None:
        raise HTTPException(404, f"Unknown route_id {route_id!r}")
    mark_cache(response, source)
    return shape
