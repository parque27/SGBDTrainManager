"""Incidents, alerts, trails and delay statistics."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class Incident(BaseModel):
    incident_id: str
    type: Literal["cancellation", "alert", "unexpected_stop"] | str
    operator: str | None
    route_id: str | None
    line: str | None
    trip_id: str | None
    train_id: str | None
    station_id: str | None
    station_name: str | None
    start: datetime | None
    end: datetime | None
    details: str | None


class HistoryIncident(Incident):
    evidence: str | None = Field(
        description="How it was inferred: `feed_canceled`, `stops_skipped` (cancellations), `live`/`not_live` "
        "(alerts), `positions` (unexpected stops)"
    )
    related_alert_id: str | None
    lon: float | None
    lat: float | None


class ActiveIncidents(BaseModel):
    simulated_at: datetime
    count: int
    incidents: list[Incident]


class IncidentList(BaseModel):
    from_: datetime = Field(alias="from")
    to: datetime
    count: int
    incidents: list[HistoryIncident]

    model_config = {"populate_by_name": True}


class DetectedEvent(BaseModel):
    id: str = Field(description="Stream entry id")
    type: str = Field(description="`delay`: a trip went over 15 min late")
    train: str | None
    trip: str | None
    line: str | None
    delay_s: int | None
    time: datetime


class DetectedEvents(BaseModel):
    simulated_at: datetime
    count: int
    events: list[DetectedEvent]


class AlertTarget(BaseModel):
    route_id: str | None
    line: str | None
    station_id: str | None
    station_name: str | None
    trip_id: str | None


class Alert(BaseModel):
    alert_id: str
    operator: str | None
    kind: Literal["incidence", "note"] = Field(
        description="`note` = FGC `OBSERVATIONS_*` timetable notes (connections, reserved cars): not disruptions"
    )
    header: str | None
    description: str | None
    language: str | None
    active_start: datetime | None
    active_end: datetime | None = Field(description="null = open")
    first_seen: datetime
    last_seen: datetime
    live: bool | None = Field(description="false = RENFE feed was frozen on an old snapshot (before 2026-11-04T16:49Z)")
    targets: list[AlertTarget]


class AlertList(BaseModel):
    at: datetime
    mode: Literal["live", "history"]
    count: int
    alerts: list[Alert]


class TrailPoint(BaseModel):
    lon: float
    lat: float
    time: datetime


class Trail(BaseModel):
    train_id: str
    count: int
    points: list[TrailPoint] = Field(description="Oldest first, up to 30 simulated minutes")


class DelayPoint(BaseModel):
    time: datetime = Field(description="Start of the bucket (UTC)")
    delay_s: int


class DelaySeries(BaseModel):
    simulated_at: datetime
    since: datetime = Field(description="Madrid midnight of the simulated day (UTC)")
    bucket_min: int
    filters: dict[str, str]
    avg_delay: list[DelayPoint]
    max_delay: list[DelayPoint]


class LineDelayNow(BaseModel):
    operator: str
    line: str
    trains: int
    avg_delay_s: float
    max_delay_s: int


class LinesNow(BaseModel):
    simulated_at: datetime
    lines: list[LineDelayNow]


class Today(BaseModel):
    simulated_at: datetime
    day: str = Field(description="Madrid day of the simulation")
    trains_now: int
    over_15_min_now: int
    distinct_trains_today: int = Field(description="HyperLogLog estimate (±0.8 %) of trains seen so far today")
    active_incidents: int
