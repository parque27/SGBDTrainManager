"""Live map: every train of the current minute from `sim:snapshot` (one JSON.GET, ~2 ms)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.geo import BBox, feature, feature_collection, optional_bbox, point
from app.live import snapshot
from app.schemas.common import UNAVAILABLE
from app.schemas.live import LivePositions, TrainProperties

router = APIRouter(prefix="/live", tags=["live"], responses=UNAVAILABLE)

PROPERTY_FIELDS = tuple(TrainProperties.model_fields)


def as_set(value: str | None, upper: bool = False) -> set[str] | None:
    """`"R1,R2"` -> {"R1", "R2"}. Line names can have spaces (`AVANT EXP`), so only commas split."""
    if not value:
        return None
    items = {v.strip() for v in value.split(",") if v.strip()}
    return {v.upper() for v in items} if upper else items


@router.get("/positions", response_model=LivePositions)
async def live_positions(
    bbox: Annotated[BBox | None, Depends(optional_bbox)],
    line: Annotated[str | None, Query(description="Line names, comma separated: `R1,R2,S1`")] = None,
    service: Annotated[str | None, Query(description="`rodalies`, `regional`, `long_distance`, `fgc` (comma separated)")] = None,
    province: Annotated[str | None, Query(description="`BARCELONA`, `GIRONA`, `LLEIDA`, `TARRAGONA` (comma separated)")] = None,
    operator: Annotated[str | None, Query(description="`renfe`, `fgc`")] = None,
) -> dict:
    """GeoJSON of the trains running in the simulated minute, optionally filtered (route selection, service and
    province user stories). Without filters it is the whole map (~200 trains). Fetch it again when `/live/events`
    announces a new `simulated_at`."""
    snap = await snapshot.get_snapshot()
    positions = snapshot.filter_positions(
        snap.get("positions", []),
        bbox=bbox,
        lines=as_set(line),
        services=as_set(service),
        provinces=as_set(province, upper=True),
        operators=as_set(operator),
    )
    features = [
        feature(point(p.get("lon"), p.get("lat")), {k: p.get(k) for k in PROPERTY_FIELDS}, p.get("train_id"))
        for p in positions
    ]
    return feature_collection(
        features,
        simulated_at=snap["simulated_at"],
        snapshot_id=snap["snapshot_id"],
        count=len(features),
        total=snap.get("count", len(snap.get("positions", []))),
    )
