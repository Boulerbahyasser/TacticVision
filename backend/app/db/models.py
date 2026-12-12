"""ORM tables.

Large artefacts stay on disk (videos, thumbnails, tactical.json, tracking.json): they are
always read whole and would only bloat the database. Everything else lives here.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .base import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(120), default="")
    password_hash: Mapped[str] = mapped_column(String(100))
    role: Mapped[str] = mapped_column(String(16), default="user")  # "user" | "admin"
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    videos: Mapped[list["Video"]] = relationship(back_populates="owner", cascade="all, delete-orphan", passive_deletes=True)


class Video(Base):
    __tablename__ = "videos"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    original_filename: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    # probed metadata of the browser-playable file
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    fps: Mapped[float] = mapped_column(Float)
    frame_count: Mapped[int] = mapped_column(Integer)
    duration: Mapped[float] = mapped_column(Float)
    codec: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)

    clip_start: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    clip_end: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    has_thumbnail: Mapped[bool] = mapped_column(Boolean, default=False)
    has_tactical_data: Mapped[bool] = mapped_column(Boolean, default=False)

    owner: Mapped[User] = relationship(back_populates="videos")
    job: Mapped["AnalysisJob"] = relationship(back_populates="video", uselist=False, cascade="all, delete-orphan", lazy="joined")
    anchors: Mapped[list["CalibrationAnchor"]] = relationship(
        back_populates="video", cascade="all, delete-orphan", order_by="CalibrationAnchor.timestamp", lazy="selectin"
    )
    overrides: Mapped[list["TeamOverride"]] = relationship(cascade="all, delete-orphan", lazy="selectin")


class AnalysisJob(Base):
    __tablename__ = "analysis_jobs"

    video_id: Mapped[str] = mapped_column(ForeignKey("videos.id", ondelete="CASCADE"), primary_key=True)
    status: Mapped[str] = mapped_column(String(16), default="uploaded", index=True)
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    stage: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    message: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    error: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    started_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    finished_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)

    video: Mapped[Video] = relationship(back_populates="job")


class CalibrationAnchor(Base):
    __tablename__ = "calibration_anchors"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    video_id: Mapped[str] = mapped_column(ForeignKey("videos.id", ondelete="CASCADE"), index=True)
    timestamp: Mapped[float] = mapped_column(Float)
    reprojection_error_m: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    video: Mapped[Video] = relationship(back_populates="anchors")
    points: Mapped[list["CalibrationPoint"]] = relationship(
        back_populates="anchor", cascade="all, delete-orphan", order_by="CalibrationPoint.position", lazy="selectin"
    )


class CalibrationPoint(Base):
    __tablename__ = "calibration_points"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    anchor_id: Mapped[int] = mapped_column(ForeignKey("calibration_anchors.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    image_x: Mapped[float] = mapped_column(Float)
    image_y: Mapped[float] = mapped_column(Float)
    pitch_x: Mapped[float] = mapped_column(Float)
    pitch_y: Mapped[float] = mapped_column(Float)
    label: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)

    anchor: Mapped[CalibrationAnchor] = relationship(back_populates="points")


class TeamOverride(Base):
    """Manual team correction for one track of one analysis."""

    __tablename__ = "team_overrides"

    video_id: Mapped[str] = mapped_column(ForeignKey("videos.id", ondelete="CASCADE"), primary_key=True)
    track_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    team: Mapped[str] = mapped_column(String(16))


class CoachBoard(Base):
    """A coach's drawings and key moments for one video.

    Stored as one JSON document: the board is always loaded and saved whole by the
    workspace, and its items are never queried individually.
    """

    __tablename__ = "coach_boards"

    video_id: Mapped[str] = mapped_column(ForeignKey("videos.id", ondelete="CASCADE"), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
