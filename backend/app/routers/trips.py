"""One run of a train (`trip_id` = `<operator>:<raw id>@<service date>`): timetable vs reality and its delays."""

from fastapi import APIRouter, HTTPException, Response

from app.routers.common import mark_cache
from app.schemas.common import NOT_FOUND, UNAVAILABLE
from app.schemas.history import Trip, TripDelays
from app.services import history

router = APIRouter(prefix="/trips", tags=["history"], responses={**UNAVAILABLE, **NOT_FOUND})


@router.get("/{trip_id}", response_model=Trip)
async def get_trip(trip_id: str, response: Response) -> dict:
    """The trip, its line and every stop: timetabled arrival/departure next to the observed arrival and its delay."""
    body, source = await history.trip(trip_id)
    if body is None:
        raise HTTPException(404, f"Unknown trip_id {trip_id!r}")
    mark_cache(response, source)
    return body


@router.get("/{trip_id}/delays", response_model=TripDelays)
async def get_trip_delays(trip_id: str, response: Response) -> dict:
    """Delay reported each minute while the feed followed the trip (for a chart)."""
    body, source = await history.trip_delays(trip_id)
    if body is None:
        raise HTTPException(404, f"Unknown trip_id {trip_id!r}")
    mark_cache(response, source)
    return body
