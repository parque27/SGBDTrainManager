"""Time travel and trips: any minute of the recorded days, from PostgreSQL (per user, never the shared clock)."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.common import Feature, FeatureCollection, Geometry
from app.schemas.live import TrainProperties


class HistoryTrainProperties(TrainProperties):
    carried_forward: bool | None = Field(None, description="True = the feed repeated the previous minute (not a stop)")


class HistoryPositions(FeatureCollection[HistoryTrainProperties]):
    at: datetime
    count: int = Field(description="Trains in this answer (after the filters)")
    total: int = Field(description="Trains recorded in that minute")


class PathPoint(BaseModel):
    time: datetime
    trip_id: str | None
    lon: float
    lat: float
    delay_s: int | None
    speed_kmh: float | None
    movement: str | None
    station_id: str | None
    carried_forward: bool | None


class TrainPath(BaseModel):
    train_id: str
    from_: datetime = Field(alias="from")
    to: datetime
    count: int
    path: Feature[dict] | None = Field(description="LineString of the positions (null with fewer than 2 points)")
    points: list[PathPoint]

    model_config = {"populate_by_name": True}


class TripStop(BaseModel):
    stop_sequence: int
    station_id: str | None
    station_name: str | None
    lon: float | None
    lat: float | None
    arrival_time: datetime | None = Field(description="Timetable (UTC)")
    departure_time: datetime | None = Field(description="Timetable (UTC)")
    observed_arrival: datetime | None = Field(description="When the train was seen at the stop (UTC)")
    delay_s: int | None = Field(description="observed − scheduled arrival, seconds")
    skipped: bool | None = Field(description="The train passed without stopping or the stop was not observed")


class Trip(BaseModel):
    trip_id: str
    operator: str | None
    route_id: str | None
    line: str | None
    service: str | None
    color: str | None
    service_date: date | None = Field(description="Madrid calendar date")
    train_number: str | None
    headsign: str | None
    direction_id: int | None
    shape_id: str | None
    stops: list[TripStop]
    stops_observed: int = Field(description="Stops with an observed arrival")
    last_delay_s: int | None = Field(description="Delay at the last observed stop")


class TripDelay(BaseModel):
    time: datetime
    delay_s: int | None
    source: str | None = Field(description="`renfe_trip`, `fgc_computed` or `fgc_flag`")
    on_time: bool | None = Field(description="FGC only: the feed's on-time flag")


class TripDelays(BaseModel):
    trip_id: str
    count: int
    delays: list[TripDelay]


class Departure(BaseModel):
    trip_id: str
    stop_sequence: int
    train_number: str | None
    headsign: str | None
    line: str | None
    color: str | None
    operator: str | None
    service: str | None
    departure_time: datetime = Field(description="Timetable (UTC)")
    delay_s: int | None = Field(description="Current delay of the trip; null = no data (not started or finished)")
    estimated: datetime = Field(description="departure_time + delay")


class DepartureBoard(BaseModel):
    station_id: str
    station_name: str | None
    at: datetime = Field(description="Moment of the board (UTC)")
    mode: Literal["live", "history"] = Field(
        description="`live` = shared simulated clock + live delays (Redis); `history` = the `at` you asked for, "
        "delays from PostgreSQL"
    )
    departures: list[Departure]


class Reliability(BaseModel):
    train_number: str
    dies_analitzats: int = Field(description="Days analysed (1–4)")
    viatges: int = Field(description="Trips of that train number in those days")
    viatges_amb_retard: int = Field(description="Trips whose last reported delay was over 5 min")
    percentatge_retard: float | None = Field(description="null when there are no trips (not 0 %)")
    percentatge_puntualitat: float | None
    ref_date: date | None = Field(description="Last day counted (Madrid). null = last days of the data")
