"""Time travel: any minute of the five recorded days, per user. Reads PostgreSQL (with the query cache), never the
shared replay clock. "Back to live" = stop sending `at` and follow `/live/events` again."""

from datetime import datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from app.geo import BBox, feature, feature_collection, optional_bbox, point
from app.live import snapshot
from app.routers.common import mark_cache
from app.routers.live import as_set
from app.schemas.common import NOT_FOUND, UNAVAILABLE
from app.schemas.history import HistoryPositions, HistoryTrainProperties, TrainPath
from app.services import history
from app.timeutil import DATA_END, check_window, to_minute

router = APIRouter(prefix="/history", tags=["history"], responses=UNAVAILABLE)

PROPERTY_FIELDS = tuple(HistoryTrainProperties.model_fields)
MAX_PATH = timedelta(hours=24)

AtParam = Annotated[datetime, Query(description="Minute to show, UTC (`2026-11-05T07:00:00Z`)")]


@router.get("/positions", response_model=HistoryPositions)
async def history_positions(
    response: Response,
    at: AtParam,
    bbox: Annotated[BBox | None, Depends(optional_bbox)],
    line: Annotated[str | None, Query(description="Line names, comma separated")] = None,
    service: Annotated[str | None, Query(description="`rodalies`, `regional`, `long_distance`, `fgc`")] = None,
    province: Annotated[str | None, Query(description="`BARCELONA`, `GIRONA`, `LLEIDA`, `TARRAGONA`")] = None,
    operator: Annotated[str | None, Query(description="`renfe`, `fgc`")] = None,
) -> dict:
    """The map at a past minute: same fields and filters as `/live/positions`, from `public.positions`.
    Seconds are dropped (the data is minute by minute); outside the recorded window = 422."""
    minute = check_window(at, "at")
    rows, source = await history.positions_at(minute)
    mark_cache(response, source)
    kept = snapshot.filter_positions(
        rows, bbox=bbox, lines=as_set(line), services=as_set(service),
        provinces=as_set(province, upper=True), operators=as_set(operator),
    )
    features = [
        feature(point(p["lon"], p["lat"]), {k: p.get(k) for k in PROPERTY_FIELDS}, p["train_id"]) for p in kept
    ]
    return feature_collection(features, at=minute, count=len(features), total=len(rows))


@router.get("/trains/{train_id}/path", response_model=TrainPath, responses=NOT_FOUND, response_model_by_alias=True)
async def train_path(
    response: Response,
    train_id: str,
    from_: Annotated[datetime, Query(alias="from", description="Start, UTC")],
    to: Annotated[datetime | None, Query(description="End, UTC (default: `from` + 3 h). At most 24 h after `from`")] = None,
) -> dict:
    """Where one train went between two moments, minute by minute (index `(train_id, time)`).
    Long-distance `train_id`s are train numbers and repeat every day: pick the window of the run you want."""
    start = check_window(from_, "from")
    end = check_window(to, "to", end_inclusive=True) if to else min(start + timedelta(hours=3), DATA_END)
    if end <= start:
        raise HTTPException(422, "`to` must be after `from`.")
    if end - start > MAX_PATH:
        raise HTTPException(422, "The window can be at most 24 hours.")
    body, source = await history.train_path(train_id, start, end)
    if body is None:
        raise HTTPException(404, f"Unknown train_id {train_id!r}")
    mark_cache(response, source)
    return body
