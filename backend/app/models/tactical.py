"""Tactical data contract (schema_version 1.1).

Mirrors frontend/src/types/tactical.ts — keep both in sync.

Coordinates
- Video: pixels of the analysed (browser-playable) video, origin top-left.
- Pitch: metres, x in [0, 105] left→right goal line, y in [0, 68] top→bottom touchline.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

SCHEMA_VERSION = "1.1"

TeamId = Literal["A", "B", "referee", "unknown"]
PlayerRole = Literal["player", "goalkeeper", "referee", "unknown"]
CalibrationSource = Literal["manual", "propagated", "keypoint_model", "synthetic", "none"]


class PitchPosition(BaseModel):
    x: float
    y: float


class PlayerObservation(BaseModel):
    track_id: int
    team: TeamId = "unknown"
    role: PlayerRole = "player"
    bbox: Optional[tuple[float, float, float, float]] = None
    foot_point: Optional[tuple[float, float]] = None
    pitch_position: Optional[PitchPosition] = None
    confidence: float = 0.0
    observed: bool = True


class BallObservation(BaseModel):
    bbox: Optional[tuple[float, float, float, float]] = None
    pitch_position: Optional[PitchPosition] = None
    confidence: float = 0.0
    observed: bool = True
    assumes_ground_contact: bool = True


class FrameData(BaseModel):
    frame_index: int
    timestamp: float
    calibration_valid: bool = False
    calibration_source: CalibrationSource = "none"
    calibration_error: Optional[float] = None
    players: list[PlayerObservation] = Field(default_factory=list)
    ball: Optional[BallObservation] = None


class TeamInfo(BaseModel):
    name: str
    color: str


class Teams(BaseModel):
    A: TeamInfo = TeamInfo(name="Team A", color="#EF4444")
    B: TeamInfo = TeamInfo(name="Team B", color="#3B82F6")


class TrackSummary(BaseModel):
    track_id: int
    team: TeamId
    role: PlayerRole
    team_confidence: float
    first_seen: float
    last_seen: float
    frames_observed: int
    distance_m: Optional[float] = None
    manual_override: bool = False


class AnalysisSummary(BaseModel):
    frames_total: int = 0
    frames_calibrated: int = 0
    mean_visible_players: float = 0.0
    tracks_total: int = 0
    team_counts: dict[str, int] = Field(default_factory=lambda: {"A": 0, "B": 0, "referee": 0, "unknown": 0})
    notes: list[str] = Field(default_factory=list)


class PitchSpec(BaseModel):
    length: float = 105.0
    width: float = 68.0
    units: Literal["m"] = "m"


class VideoSize(BaseModel):
    width: int
    height: int


class ClipRange(BaseModel):
    start: float
    end: float


class TacticalData(BaseModel):
    schema_version: str = SCHEMA_VERSION
    video_id: str
    source: Literal["demo", "analysis"] = "analysis"
    fps: float
    frame_interval: float
    duration: float
    clip: ClipRange
    video_size: VideoSize
    pitch: PitchSpec = PitchSpec()
    teams: Teams = Teams()
    tracks: list[TrackSummary] = Field(default_factory=list)
    frames: list[FrameData] = Field(default_factory=list)
    summary: AnalysisSummary = AnalysisSummary()
    pipeline: dict[str, str | int | float | bool | None] = Field(default_factory=dict)
