"""Trains of the current minute ("El meu tren", near me, most delayed, search). Redis only: 503 if the replay
is not running. A train that is not running in this minute is a 404 (it has not left yet or has arrived)."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from app.live import snapshot, stats, trains
from app.schemas.common import NOT_FOUND, UNAVAILABLE
from app.schemas.events import Trail
from app.schemas.live import DelayedTrains, LiveTrainDetail, NearTrains, TrainSearch

router = APIRouter(prefix="/trains", tags=["live"], responses=UNAVAILABLE)


async def _ensure_live() -> None:
    """The geo/ranking/index keys can be empty for two reasons: no trains, or no replay. Tell them apart."""
    await snapshot.get_clock()


@router.get("/near", response_model=NearTrains)
async def trains_near(
    lon: Annotated[float, Query(ge=-180, le=180, examples=[2.17])],
    lat: Annotated[float, Query(ge=-90, le=90, examples=[41.387])],
    radius_km: Annotated[float, Query(gt=0, le=200)] = 5,
    limit: Annotated[int, Query(ge=1, le=100)] = 10,
) -> dict:
    """Trains within `radius_km` of a point, nearest first (`GEOSEARCH trains:geo`)."""
    await _ensure_live()
    now, found = await trains.near(lon, lat, radius_km, limit)
    return {"simulated_at": now, "trains": found}


@router.get("/delayed", response_model=DelayedTrains)
async def trains_delayed(limit: Annotated[int, Query(ge=1, le=100)] = 10) -> dict:
    """The most delayed trains right now (`ZRANGE trains:by_delay … REV`) and how many run over 15 min late."""
    await _ensure_live()
    now, over_15, found = await trains.most_delayed(limit)
    return {"simulated_at": now, "over_15_min": over_15, "trains": found}


@router.get("/search", response_model=TrainSearch)
async def trains_search(
    q: Annotated[str | None, Query(max_length=100, description="Destination words or prefixes: `girona`, `vilanova`")] = None,
    line: Annotated[str | None, Query(description="Line names, comma separated: `R2S,R2N`")] = None,
    operator: Annotated[str | None, Query(description="`renfe` or `fgc`")] = None,
    service: Annotated[str | None, Query(description="`rodalies`, `regional`, `long_distance`, `fgc`")] = None,
    province: Annotated[str | None, Query(description="`BARCELONA`, `GIRONA`, `LLEIDA`, `TARRAGONA`")] = None,
    movement: Annotated[str | None, Query(description="`moving`, `stopped_station`, `stopped_line`")] = None,
    next_station: Annotated[str | None, Query(description="Station id: trains approaching it (`renfe:71801`)")] = None,
    train_number: Annotated[str | None, Query(description="Number shown on the station boards (RENFE only)")] = None,
    trip_id: Annotated[str | None, Query(description="One run, e.g. from the departures board (FGC trains have no number)")] = None,
    min_delay_s: Annotated[int | None, Query(description="Only trains at least this late (seconds)")] = None,
    limit: Annotated[int, Query(ge=1, le=300)] = 20,
    offset: Annotated[int, Query(ge=0, le=10_000)] = 0,
) -> dict:
    """Search and filters over the trains running now (`FT.SEARCH idx:trains`), most delayed first.
    "El meu tren": `train_number` or `trip_id`."""
    await _ensure_live()
    query = trains.build_query(
        q=q, line=line, operator=operator, service=service, province=province.upper() if province else None,
        movement=movement, next_station=next_station, train_number=train_number, trip_id=trip_id,
        min_delay_s=min_delay_s,
    )
    now, total, found = await trains.search(query, limit, offset)
    return {"simulated_at": now, "total": total, "trains": found}


@router.get("/{train_id}/trail", response_model=Trail, responses=NOT_FOUND)
async def get_trail(train_id: str) -> dict:
    """Last positions of a train, oldest first, up to 30 simulated minutes (`LRANGE trail:{id}`). Empty right after
    the train appears or after a jump (seek, new lap): points of different hours are never joined."""
    await _ensure_live()
    running, points = await stats.trail(train_id)
    if not running:
        raise HTTPException(404, f"Train {train_id!r} is not running in the current simulated minute.")
    return {"train_id": train_id, "count": len(points), "points": points}


@router.get("/{train_id}", response_model=LiveTrainDetail, responses=NOT_FOUND)
async def get_train(train_id: str) -> dict:
    """One train now (`HGETALL train:{id}`): position, line, destination, delay, next station."""
    await _ensure_live()
    train = await trains.get_train(train_id)
    if train is None:
        raise HTTPException(404, f"Train {train_id!r} is not running in the current simulated minute.")
    return train
