"""Station departures board and train reliability: PostgreSQL for what never changes (cached), Redis for what
changes every minute."""

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response

from app.repositories import network as network_repo
from app.routers.common import mark_cache
from app.schemas.common import NOT_FOUND, UNAVAILABLE
from app.schemas.history import DepartureBoard, Reliability
from app.services import history
from app.timeutil import DATA_START, LAST_MINUTE, check_window, madrid_date

router = APIRouter(tags=["history"], responses=UNAVAILABLE)


@router.get("/stations/{station_id}/departures", response_model=DepartureBoard, responses=NOT_FOUND)
async def departures(
    response: Response,
    station_id: str,
    at: Annotated[datetime | None, Query(description="Time travel: board at this minute (UTC). Omit for live")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 15,
) -> dict:
    """Next departures with their delay and estimated time ("El meu tren", step 1). Live (no `at`): the shared
    simulated clock and the current delay of each trip from Redis (503 if the replay is not running). With `at`:
    delays from `trip_delays` at that minute."""
    station = await network_repo.get_station(station_id)
    if station is None:
        raise HTTPException(404, f"Unknown station_id {station_id!r}")
    board, source = await history.departures(station_id, check_window(at, "at") if at else None, limit)
    mark_cache(response, source)  # X-Cache refers to the timetable; delays are always read fresh
    return {"station_id": station_id, "station_name": station["name"], **board}


@router.get("/trains/by-number/{train_number}/reliability", response_model=Reliability)
async def reliability(
    response: Response,
    train_number: str,
    days: Annotated[int, Query(ge=1, le=4, description="Days to analyse (the data has 5 days)")] = 4,
    ref_date: Annotated[
        date | None,
        Query(description="Last Madrid day counted. Default: the day before the simulated today (or the last data "
                          "day if the replay is stopped)"),
    ] = None,
) -> dict:
    """Share of the trips of a train number whose last reported delay was over 5 minutes (RENFE only: FGC trains
    have no number). A number with no trips gives `viatges = 0` and null percentages, not "0 % punctual"."""
    if ref_date is not None and not madrid_date(DATA_START) <= ref_date <= madrid_date(LAST_MINUTE):
        raise HTTPException(422, "ref_date must be one of the recorded days (2026-11-02 to 2026-11-06).")
    ref = ref_date if ref_date is not None else await history.default_reliability_ref()
    body, source = await history.reliability(train_number, days, ref)
    mark_cache(response, source)
    return body
