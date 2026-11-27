from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

from .tactical import TeamId

VideoStatus = Literal["uploaded", "queued", "processing", "completed", "failed"]


class VideoMetadata(BaseModel):
    width: int
    height: int
    fps: float
    frame_count: int
    duration: float
    codec: Optional[str] = None
    size_bytes: int = 0


class JobInfo(BaseModel):
    status: VideoStatus = "uploaded"
    progress: float = 0.0
    stage: Optional[str] = None
    message: Optional[str] = None
    error: Optional[str] = None
    started_at: Optional[str] = None
    finished_at: Optional[str] = None


class CalibrationPoint(BaseModel):
    image: tuple[float, float]
    pitch: tuple[float, float]
    label: Optional[str] = None


class CalibrationAnchor(BaseModel):
    timestamp: float
    points: list[CalibrationPoint]
    reprojection_error_m: Optional[float] = None


class ClipRange(BaseModel):
    start: float
    end: float


class VideoRecord(BaseModel):
    id: str
    title: str
    original_filename: str
    created_at: str
    metadata: VideoMetadata
    job: JobInfo = Field(default_factory=JobInfo)
    clip: Optional[ClipRange] = None
    calibration: list[CalibrationAnchor] = Field(default_factory=list)
    has_thumbnail: bool = False
    has_tactical_data: bool = False


class ProcessRequest(BaseModel):
    start: float = Field(0.0, ge=0)
    end: float = Field(..., gt=0)
    stride: int = Field(1, ge=1, le=10, description="Analyse every Nth frame")
    detection_confidence: float = Field(0.3, ge=0.05, le=0.95)

    @field_validator("end")
    @classmethod
    def _end_after_start(cls, v: float, info):  # noqa: ANN001
        start = info.data.get("start", 0.0)
        if v <= start:
            raise ValueError("end must be greater than start")
        return v


class CalibrationRequest(BaseModel):
    timestamp: float = Field(..., ge=0)
    points: list[CalibrationPoint] = Field(..., min_length=4, max_length=64)


class TrackTeamUpdate(BaseModel):
    team: Optional[TeamId] = None  # None clears the override
