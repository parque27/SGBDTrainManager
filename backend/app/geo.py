"""Bounding boxes and GeoJSON helpers."""

import math
from typing import Annotated, Any, NamedTuple

from fastapi import HTTPException, Query


class BBox(NamedTuple):
    min_lon: float
    min_lat: float
    max_lon: float
    max_lat: float

    @property
    def key(self) -> str:
        """Normalised text for cache keys: `min_lon,min_lat,max_lon,max_lat`."""
        return ",".join(f"{v:.2f}" for v in self)

    def contains(self, lon: float | None, lat: float | None) -> bool:
        if lon is None or lat is None:
            return False
        return self.min_lon <= lon <= self.max_lon and self.min_lat <= lat <= self.max_lat

    def as_params(self) -> dict[str, float]:
        return self._asdict()


BBOX_DESCRIPTION = "`min_lon,min_lat,max_lon,max_lat` in WGS84 degrees, e.g. `2.10,41.30,2.25,41.45`."


def parse_bbox(text: str, *, round_out: bool = True) -> BBox:
    """Parse and check a bbox. 422 if it is malformed.

    With `round_out` the box grows to whole hundredths of a degree (~1 km): it still covers what was asked
    and limits the number of distinct cache keys (design §6).
    """
    try:
        values = [float(v) for v in text.split(",")]
    except ValueError:
        values = []
    if len(values) != 4 or not all(math.isfinite(v) for v in values):
        raise HTTPException(422, f"bbox must be four numbers: {BBOX_DESCRIPTION}")
    min_lon, min_lat, max_lon, max_lat = values
    if not (-180 <= min_lon < max_lon <= 180 and -90 <= min_lat < max_lat <= 90):
        raise HTTPException(422, "bbox must be min_lon < max_lon and min_lat < max_lat, inside -180..180 / -90..90.")
    if round_out:
        min_lon, min_lat = math.floor(min_lon * 100) / 100, math.floor(min_lat * 100) / 100
        max_lon, max_lat = math.ceil(max_lon * 100) / 100, math.ceil(max_lat * 100) / 100
    return BBox(min_lon, min_lat, max_lon, max_lat)


def optional_bbox(
    bbox: Annotated[str | None, Query(description=BBOX_DESCRIPTION, examples=["2.10,41.30,2.25,41.45"])] = None,
) -> BBox | None:
    return parse_bbox(bbox) if bbox else None


def exact_bbox(
    bbox: Annotated[str | None, Query(description=BBOX_DESCRIPTION, examples=["2.10,41.30,2.25,41.45"])] = None,
) -> BBox | None:
    """For endpoints that filter in Python and have no cache key per bbox (live and history maps): not rounded,
    so no train outside the requested box is returned."""
    return parse_bbox(bbox, round_out=False) if bbox else None


def required_bbox(
    bbox: Annotated[str, Query(description=BBOX_DESCRIPTION, examples=["2.10,41.30,2.25,41.45"])],
) -> BBox:
    return parse_bbox(bbox)


def feature(geometry: Any, properties: dict, feature_id: str | None = None) -> dict:
    return {"type": "Feature", "id": feature_id, "geometry": geometry, "properties": properties}


def point(lon: float | None, lat: float | None) -> dict | None:
    if lon is None or lat is None:
        return None
    return {"type": "Point", "coordinates": [lon, lat]}


def feature_collection(features: list[dict], **extra: Any) -> dict:
    return {"type": "FeatureCollection", **extra, "features": features}
