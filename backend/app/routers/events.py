"""Incidents (official: cancellations, alerts, unexpected stops; detected: big delays) and service alerts."""

from datetime import datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Response

from app.errors import LiveUnavailable
from app.live import snapshot, stats
from app.routers.common import mark_cache
from app.schemas.common import UNAVAILABLE
from app.schemas.events import ActiveIncidents, AlertList, DetectedEvents, IncidentList
from app.services import events
from app.timeutil import DATA_END, as_dt, check_window

router = APIRouter(tags=["events"], responses=UNAVAILABLE)

IncidentType = Literal["cancellation", "alert", "unexpected_stop"]


@router.get("/incidents/active", response_model=ActiveIncidents)
async def active_incidents(type: Annotated[IncidentType | None, Query()] = None) -> dict:  # noqa: A002
    """Official incidents active in the current simulated minute (`JSON.GET sim:incidents`, same minute as the map).
    With the incidents toggle off the web simply does not call it."""
    doc = await stats.active_incidents(type)
    if doc is None:
        raise LiveUnavailable("The replay is not running: there is no sim:incidents.")
    return doc


@router.get("/incidents/detected", response_model=DetectedEvents)
async def detected_incidents(limit: Annotated[int, Query(ge=1, le=200)] = 20) -> dict:
    """Trips that went over 15 minutes late today, newest first, detected by the replay (`XREVRANGE events:trains`)."""
    now = as_dt((await snapshot.get_clock())["simulated_at"])
    found = await stats.detected_events(now, limit)
    return {"simulated_at": now, "count": len(found), "events": found}


@router.get("/incidents", response_model=IncidentList, response_model_by_alias=True)
async def incidents(
    response: Response,
    from_: Annotated[datetime, Query(alias="from", description="Start, UTC")],
    to: Annotated[datetime | None, Query(description="End, UTC (default: `from` + 24 h)")] = None,
    type: Annotated[IncidentType | None, Query()] = None,  # noqa: A002
    route_id: Annotated[str | None, Query()] = None,
    operator: Annotated[Literal["renfe", "fgc"] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 500,
) -> dict:
    """Incidents whose period overlaps [`from`, `to`) (`public.incidents`). Each one says how it was inferred
    (`evidence`): `stops_skipped` cancellations and `not_live` alerts are less certain."""
    start = check_window(from_, "from")
    end = check_window(to, "to", end_inclusive=True) if to else min(start + timedelta(hours=24), DATA_END)
    if end <= start:
        raise HTTPException(422, "`to` must be after `from`.")
    rows, source = await events.incidents(start, end, type, route_id, operator, limit)
    mark_cache(response, source)
    return {"from": start, "to": end, "count": len(rows), "incidents": rows}


@router.get("/alerts", response_model=AlertList)
async def alerts(
    response: Response,
    at: Annotated[datetime | None, Query(description="Minute (UTC). Omit for the simulated now")] = None,
    operator: Annotated[Literal["renfe", "fgc"] | None, Query()] = None,
    route_id: Annotated[str | None, Query(description="Only alerts that target this line")] = None,
    station_id: Annotated[str | None, Query(description="Only alerts that target this station")] = None,
    include_notes: Annotated[bool, Query(description="Also FGC timetable notes (`OBSERVATIONS_*`)")] = False,
    include_not_live: Annotated[bool, Query(description="Also RENFE alerts from the frozen feed (`live = false`)")] = False,
) -> dict:
    """Service alerts in force at a minute: published in the feed then and inside their own period. By default
    without FGC timetable notes and without RENFE alerts from the frozen feed (data README)."""
    if at is not None:
        moment, mode = check_window(at, "at"), "history"
    else:
        moment, mode = as_dt((await snapshot.get_clock())["simulated_at"]), "live"
    found, source = await events.alerts_at(
        moment, operator=operator, route_id=route_id, station_id=station_id,
        include_notes=include_notes, include_not_live=include_not_live,
    )
    mark_cache(response, source)
    return {"at": moment, "mode": mode, "count": len(found), "alerts": found}
