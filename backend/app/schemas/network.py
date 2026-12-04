"""Reference data: lines, stations, line shapes and the meta information of the data set."""

from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.common import Feature, FeatureCollection


class Route(BaseModel):
    route_id: str = Field(examples=["renfe:51T0002R1"])
    operator: str | None = Field(examples=["renfe"])
    service: str | None = Field(description="`rodalies`, `regional`, `long_distance` or `fgc`", examples=["rodalies"])
    short_name: str | None = Field(description="Public line name", examples=["R1"])
    long_name: str | None
    color: str | None = Field(description="Hex colour without `#`", examples=["7DBCEC"])


class StationProperties(BaseModel):
    station_id: str = Field(examples=["renfe:71801"])
    operator: str | None
    code: str | None
    name: str | None = Field(examples=["Barcelona-Sants"])
    municipality: str | None
    province: str | None = Field(examples=["BARCELONA"])
    interchange_id: str | None = Field(description="Same value = stations of different operators that form one interchange")


StationCollection = FeatureCollection[StationProperties]


class ShapeProperties(BaseModel):
    shape_id: str
    route_id: str
    trips: int = Field(description="Recorded trips of the line that follow this shape")
    direction_ids: list[int] = Field(description="GTFS `direction_id` of those trips (0/1)")


ShapeCollection = FeatureCollection[ShapeProperties]
ShapeFeature = Feature[ShapeProperties]


class StationSuggestion(BaseModel):
    station_id: str = Field(examples=["renfe:71801"])
    name: str = Field(examples=["Barcelona-Sants"])
    operator: str | None = Field(examples=["renfe"])


class DataWindow(BaseModel):
    start: datetime = Field(description="First recorded minute (UTC)")
    end: datetime = Field(description="End of the data, exclusive (UTC)")
    timezone: str = Field(description="Time zone of the days and of `service_date`", examples=["Europe/Madrid"])
    days: list[str] = Field(description="Madrid days covered")


class Credit(BaseModel):
    source: str
    text: str = Field(description="Credit line that the web must show")
    licence: str
    url: str


class Meta(BaseModel):
    name: str
    version: str
    data_source: str = Field(description="`sim` = replay of the recorded days (the only source of the MVP)")
    data_window: DataWindow
    credits: list[Credit]
