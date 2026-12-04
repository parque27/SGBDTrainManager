"""Shared response models. They are the contract with the web and appear in /docs."""

from typing import Any, Generic, Literal, TypeVar

from pydantic import BaseModel, Field

P = TypeVar("P")


class Geometry(BaseModel):
    type: str = Field(examples=["Point"])
    coordinates: Any = Field(examples=[[2.153728, 41.384972]], description="GeoJSON coordinates, `[lon, lat]`")


class Feature(BaseModel, Generic[P]):
    type: Literal["Feature"] = "Feature"
    id: str | None = None
    geometry: Geometry | None
    properties: P


class FeatureCollection(BaseModel, Generic[P]):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[Feature[P]]


class Message(BaseModel):
    detail: str


# Documented in /docs for every endpoint that can fail because of a data source
UNAVAILABLE = {503: {"model": Message, "description": "A data source is not available (PostgreSQL, Redis or the replay)"}}
NOT_FOUND = {404: {"model": Message, "description": "Unknown id"}}
