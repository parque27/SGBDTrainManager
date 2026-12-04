"""Live view: the shared simulated clock and the trains of the current minute (Redis, written by the replay)."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.common import FeatureCollection


class Range(BaseModel):
    first: datetime = Field(description="First minute with data (UTC)")
    last: datetime = Field(description="Last minute with data (UTC)")


class Clock(BaseModel):
    simulated_at: datetime = Field(description="Simulated minute of every live answer (UTC). It is not today.")
    status: Literal["playing", "paused", "finished"]
    speed: float = Field(description="Simulated minutes per real minute: 30 = one minute every 2 s")
    range: Range
    snapshot_id: int = Field(description="Changes on every publication: compare it to know if there is a new map")
    published_at: datetime | None = Field(None, description="Real time when the replay wrote the minute (UTC)")


class ClockControl(BaseModel):
    """Admin only. Any combination; at least one field."""

    status: Literal["playing", "paused"] | None = None
    speed: float | None = Field(None, ge=1, le=600, description="1 = real time, 30 = one minute every 2 s, 600 max")
    seek: datetime | None = Field(
        None, description="Jump to this whole minute, UTC (`2026-11-05T07:00:00Z`). Keeps the pause if paused."
    )

    @model_validator(mode="after")
    def at_least_one(self):
        if self.status is None and self.speed is None and self.seek is None:
            raise ValueError("send at least one of status, speed or seek")
        return self


class ControlAccepted(BaseModel):
    accepted: dict = Field(description="What was written to sim:control")
    detail: str


class LiveTrain(BaseModel):
    """One train in the current minute. FGC trains have no `train_number`."""

    train_id: str = Field(examples=["renfe:5108J25500R2S"])
    trip_id: str | None = Field(None, examples=["renfe:5108J25500R2S@2026-11-05"])
    train_number: str | None = Field(None, examples=["25500"])
    headsign: str | None = Field(None, description="Destination", examples=["Vilanova i la Geltrú"])
    line: str | None = Field(None, examples=["R2S"])
    operator: str | None = Field(None, examples=["renfe"])
    service: str | None = Field(None, description="`rodalies`, `regional`, `long_distance` or `fgc`")
    color: str | None = None
    lat: float | None = None
    lon: float | None = None
    delay_s: int | None = Field(None, description="Delay in seconds (negative = early); null = unknown")
    speed_kmh: float | None = None
    movement: str | None = Field(None, description="`moving`, `stopped_station` or `stopped_line`")
    station: str | None = Field(None, description="Station where it is stopped")
    station_name: str | None = None
    next_station: str | None = None
    next_station_name: str | None = None
    province: str | None = Field(None, examples=["BARCELONA"])


class TrainProperties(LiveTrain):
    pass


class LivePositions(FeatureCollection[TrainProperties]):
    simulated_at: datetime
    snapshot_id: int
    count: int = Field(description="Trains in this answer (after the filters)")
    total: int = Field(description="Trains running in this minute")


class LiveTrainDetail(LiveTrain):
    time: datetime | None = Field(None, description="Minute of this position (= simulated_at)")


class NearTrain(LiveTrain):
    distance_km: float


class TrainList(BaseModel):
    simulated_at: datetime | None
    trains: list[LiveTrain]


class NearTrains(BaseModel):
    simulated_at: datetime | None
    trains: list[NearTrain]


class DelayedTrains(BaseModel):
    simulated_at: datetime | None
    over_15_min: int = Field(description="Trains running more than 15 minutes late")
    trains: list[LiveTrain]


class TrainSearch(BaseModel):
    simulated_at: datetime | None
    total: int = Field(description="Matches in this minute (the list is limited by `limit`)")
    trains: list[LiveTrain]
