"""Coach board: drawings on the 2D pitch and key moments on the timeline.

Coordinates are pitch metres (same convention as the tactical data), times are video seconds.
Limits keep one board small enough to load and save whole on every change.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

AnnotationKind = Literal["arrow", "line", "zone", "pen", "text"]

# a little room outside the 105 x 68 pitch (drawings near the lines)
Coord = float
Point = tuple[Coord, Coord]

MAX_ANNOTATIONS = 500
MAX_MOMENTS = 200
MAX_PEN_POINTS = 2000


class BoardAnnotation(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(min_length=1, max_length=64)
    t: float = Field(ge=0)
    kind: AnnotationKind = "arrow"
    from_: Point = Field(alias="from")
    to: Point
    points: Optional[list[Point]] = Field(default=None, max_length=MAX_PEN_POINTS)
    text: Optional[str] = Field(default=None, max_length=60)
    color: str = Field(pattern=r"^#[0-9A-Fa-f]{3,8}$")
    pinned: bool = False


class KeyMoment(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    t: float = Field(ge=0)
    title: str = Field(min_length=1, max_length=80)


class CoachBoardData(BaseModel):
    annotations: list[BoardAnnotation] = Field(default_factory=list, max_length=MAX_ANNOTATIONS)
    moments: list[KeyMoment] = Field(default_factory=list, max_length=MAX_MOMENTS)
