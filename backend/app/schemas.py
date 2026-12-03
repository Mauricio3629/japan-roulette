"""Request/response models. Everything that crosses the API boundary is validated here."""

import re
from datetime import datetime
from enum import StrEnum
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, model_validator
from pydantic.alias_generators import to_camel

from app.domain.japan import detect_prefecture, prefecture_names

PHOTO_NAME_RE = re.compile(r"^places/[A-Za-z0-9_-]{1,300}/photos/[A-Za-z0-9_-]{1,1000}$")

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=600)]
PhotoName = Annotated[str, StringConstraints(pattern=PHOTO_NAME_RE.pattern)]


class Vibe(StrEnum):
    FOOD = "Food & Ramen"
    CAFES = "Cafes & Sweets"
    NATURE = "Parks & Nature"
    TEMPLES = "Temples & Shrines"
    SHOPPING = "Shopping & Retro"
    SCENIC = "Scenic & Views"


def _check_prefecture(value: str) -> str:
    if value not in prefecture_names():
        raise ValueError(f"Unknown prefecture: {value!r}")
    return value


Prefecture = Annotated[str, AfterValidator(_check_prefecture)]


class ApiModel(BaseModel):
    """camelCase on the wire (friendly for the React client), snake_case in Python."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


def _check_city_matches(city: str | None, prefecture: str) -> None:
    detected = detect_prefecture(city)
    if detected and detected != prefecture:
        raise ValueError(f'"{city}" is in {detected}, not {prefecture}')


# --------------------------------------------------------------------------- spots


class SpotBase(ApiModel):
    name: ShortText
    city: ShortText
    prefecture: Prefecture
    vibe: Vibe
    description: LongText = ""
    lat: float | None = Field(default=None, ge=20, le=46)
    lng: float | None = Field(default=None, ge=122, le=154)

    @model_validator(mode="after")
    def _city_in_prefecture(self) -> "SpotBase":
        _check_city_matches(self.city, self.prefecture)
        return self


class ManualSpotCreate(SpotBase):
    pass


class SpotUpdate(ApiModel):
    favorite: bool | None = None
    visited: bool | None = None
    description: LongText | None = None


class Spot(SpotBase):
    model_config = ConfigDict(extra="ignore")

    id: str
    place_id: str = ""
    rating: float | None = Field(default=None, ge=0, le=5)
    review_count: int = Field(default=0, ge=0)
    photo_names: list[PhotoName] = Field(default_factory=list, max_length=8)
    favorite: bool = False
    visited: bool = False
    source: Literal["places", "manual", "import"] = "manual"
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @model_validator(mode="after")
    def _city_in_prefecture(self) -> "Spot":
        # Stored data (e.g. Google results) may legitimately disagree with our heuristic table.
        return self


class DiscoverRequest(ApiModel):
    prefecture: Prefecture
    area: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] | None = None
    category: Vibe | Literal["ALL"] = "ALL"
    count: Literal[3, 5, 8, 10] = 5

    @model_validator(mode="after")
    def _area_in_prefecture(self) -> "DiscoverRequest":
        if self.area:
            _check_city_matches(self.area, self.prefecture)
        return self


class DiscoverResponse(ApiModel):
    added: list[Spot]
    searched_areas: list[str]
    exhausted: bool


class ImportRequest(ApiModel):
    model_config = ConfigDict(extra="ignore")

    spots: list[Any] = Field(default_factory=list, max_length=1000)  # bad items are skipped, not fatal
    visited_ids: dict[str, bool] = Field(default_factory=dict)
    favorite_ids: dict[str, bool] = Field(default_factory=dict)


class ImportResponse(ApiModel):
    imported: int
    skipped: int


# --------------------------------------------------------------------------- settings


class CustomStation(ApiModel):
    id: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")]
    name: ShortText
    jp: Annotated[str, StringConstraints(max_length=40)] = ""
    prefecture: Prefecture
    lat: float = Field(ge=20, le=46)
    lng: float = Field(ge=122, le=154)


class RecentArea(ApiModel):
    city: ShortText
    prefecture: Prefecture


class UserSettings(ApiModel):
    custom_stations: list[CustomStation] = Field(default_factory=list, max_length=30)
    active_station_id: Annotated[str, StringConstraints(max_length=64)] = "tokyo-station"
    recent_areas: list[RecentArea] = Field(default_factory=list, max_length=4)
    recent_winner_ids: list[Annotated[str, StringConstraints(max_length=80)]] = Field(
        default_factory=list, max_length=200
    )


# --------------------------------------------------------------------------- misc


class PhotoResolveResponse(ApiModel):
    photo_uri: str


class MigrationResponse(ApiModel):
    found: bool
    imported: int
    skipped: int
