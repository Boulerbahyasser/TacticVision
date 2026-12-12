"""Storage for videos, job state and analysis results.

Records (video, job, calibration anchors, team corrections, owner) live in the database.
Large files stay on disk, one folder per video: <data_dir>/videos/<id>/
  source.<ext>      original upload
  video.mp4         browser-playable copy (analysed file — same time base as the player)
  thumb.jpg
  tactical.json     TacticalData
  tracking.json     raw detections / tracks / homographies

The public methods are unchanged from the file-only version, so the API, job manager and
pipeline glue do not know (or care) where records are kept.
"""

from __future__ import annotations

import os
import re
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import delete, select

from ..db import Database
from ..db import models as m
from ..models.board import CoachBoardData
from ..models.tactical import TeamId
from ..models.video import CalibrationAnchor, CalibrationPoint, ClipRange, JobInfo, VideoMetadata, VideoRecord

_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{2,63}$")


class NotFound(KeyError):
    pass


def _iso(dt: datetime) -> str:
    if dt.tzinfo is None:  # SQLite drops the zone; values are always written in UTC
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


def _parse_iso(s: str) -> datetime:
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        return datetime.now(timezone.utc)
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _to_record(v: m.Video) -> VideoRecord:
    job = v.job
    return VideoRecord(
        id=v.id,
        title=v.title,
        original_filename=v.original_filename,
        created_at=_iso(v.created_at),
        metadata=VideoMetadata(
            width=v.width, height=v.height, fps=v.fps, frame_count=v.frame_count, duration=v.duration, codec=v.codec, size_bytes=v.size_bytes
        ),
        job=JobInfo(
            status=job.status,  # type: ignore[arg-type]
            progress=job.progress,
            stage=job.stage,
            message=job.message,
            error=job.error,
            started_at=job.started_at,
            finished_at=job.finished_at,
        )
        if job
        else JobInfo(),
        clip=ClipRange(start=v.clip_start, end=v.clip_end) if v.clip_start is not None and v.clip_end is not None else None,
        calibration=[
            CalibrationAnchor(
                timestamp=a.timestamp,
                reprojection_error_m=a.reprojection_error_m,
                points=[CalibrationPoint(image=(p.image_x, p.image_y), pitch=(p.pitch_x, p.pitch_y), label=p.label) for p in a.points],
            )
            for a in v.anchors
        ],
        has_thumbnail=v.has_thumbnail,
        has_tactical_data=v.has_tactical_data,
    )


def _apply(v: m.Video, rec: VideoRecord) -> None:
    """Copy a VideoRecord onto its ORM row (anchors are replaced only when they changed)."""
    v.title = rec.title
    v.original_filename = rec.original_filename
    md = rec.metadata
    v.width, v.height, v.fps, v.frame_count, v.duration, v.codec, v.size_bytes = (
        md.width, md.height, md.fps, md.frame_count, md.duration, md.codec, md.size_bytes,
    )
    v.clip_start = rec.clip.start if rec.clip else None
    v.clip_end = rec.clip.end if rec.clip else None
    v.has_thumbnail = rec.has_thumbnail
    v.has_tactical_data = rec.has_tactical_data

    if v.job is None:
        v.job = m.AnalysisJob()
    j = rec.job
    v.job.status, v.job.progress, v.job.stage, v.job.message, v.job.error = j.status, j.progress, j.stage, j.message, j.error
    v.job.started_at, v.job.finished_at = j.started_at, j.finished_at

    if [_to_anchor_model(a) for a in v.anchors] != rec.calibration:
        v.anchors = [
            m.CalibrationAnchor(
                timestamp=a.timestamp,
                reprojection_error_m=a.reprojection_error_m,
                points=[
                    m.CalibrationPoint(position=i, image_x=p.image[0], image_y=p.image[1], pitch_x=p.pitch[0], pitch_y=p.pitch[1], label=p.label)
                    for i, p in enumerate(a.points)
                ],
            )
            for a in rec.calibration
        ]


def _to_anchor_model(a: m.CalibrationAnchor) -> CalibrationAnchor:
    return CalibrationAnchor(
        timestamp=a.timestamp,
        reprojection_error_m=a.reprojection_error_m,
        points=[CalibrationPoint(image=(p.image_x, p.image_y), pitch=(p.pitch_x, p.pitch_y), label=p.label) for p in a.points],
    )


class VideoStore:
    def __init__(self, root: Path, db: Database) -> None:
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)
        self.db = db
        self._lock = threading.RLock()  # serialises read-modify-write cycles within this process

    # ---- paths -------------------------------------------------------------
    def dir(self, video_id: str) -> Path:
        if not _ID_RE.match(video_id):
            raise NotFound(video_id)
        return self.root / video_id

    def path(self, video_id: str, name: str) -> Path:
        return self.dir(video_id) / name

    def source_path(self, video_id: str) -> Path | None:
        for p in self.dir(video_id).glob("source.*"):
            return p
        return None

    def playable_path(self, video_id: str) -> Path:
        p = self.path(video_id, "video.mp4")
        if p.is_file():
            return p
        src = self.source_path(video_id)
        if src is None:
            raise NotFound(video_id)
        return src

    # ---- records -----------------------------------------------------------
    def create(self, rec: VideoRecord, owner_id: int) -> VideoRecord:
        with self._lock, self.db.Session.begin() as s:
            v = m.Video(id=rec.id, owner_id=owner_id, created_at=_parse_iso(rec.created_at))
            _apply(v, rec)
            s.add(v)
        return rec

    def save(self, rec: VideoRecord) -> VideoRecord:
        with self._lock, self.db.Session.begin() as s:
            v = s.get(m.Video, rec.id)
            if v is None:
                raise NotFound(rec.id)
            _apply(v, rec)
        return rec

    def get(self, video_id: str) -> VideoRecord:
        with self.db.Session() as s:
            v = s.get(m.Video, video_id)
            if v is None:
                raise NotFound(video_id)
            return _to_record(v)

    def owner_id(self, video_id: str) -> int:
        with self.db.Session() as s:
            owner = s.scalar(select(m.Video.owner_id).where(m.Video.id == video_id))
            if owner is None:
                raise NotFound(video_id)
            return owner

    def list(self, owner_id: int | None = None) -> list[VideoRecord]:
        """All videos of one owner (or of everybody when owner_id is None), newest first."""
        with self.db.Session() as s:
            q = select(m.Video).order_by(m.Video.created_at.desc())
            if owner_id is not None:
                q = q.where(m.Video.owner_id == owner_id)
            return [_to_record(v) for v in s.scalars(q).unique()]

    def update(self, video_id: str, fn) -> VideoRecord:  # noqa: ANN001
        with self._lock:
            rec = self.get(video_id)
            fn(rec)
            return self.save(rec)

    def delete(self, video_id: str) -> None:
        """Delete the record and its folder (also used to clean up a half-finished upload)."""
        with self._lock:
            d = self.dir(video_id)
            with self.db.Session.begin() as s:
                v = s.get(m.Video, video_id)
                if v is not None:
                    s.delete(v)
            if v is None and not d.is_dir():
                raise NotFound(video_id)
            shutil.rmtree(d, ignore_errors=True)

    # ---- artefacts (files) ---------------------------------------------------
    def write_artifact(self, video_id: str, name: str, payload: str) -> None:
        path = self.path(video_id, name)
        tmp = path.with_suffix(path.suffix + ".tmp")
        with self._lock:
            tmp.write_text(payload, encoding="utf-8")
            os.replace(tmp, path)  # atomic on the same filesystem

    def read_artifact(self, video_id: str, name: str) -> str:
        p = self.path(video_id, name)
        if not p.is_file():
            raise NotFound(f"{video_id}/{name}")
        return p.read_text(encoding="utf-8")

    # ---- manual team corrections -------------------------------------------
    def overrides(self, video_id: str) -> dict[int, TeamId]:
        with self.db.Session() as s:
            rows = s.scalars(select(m.TeamOverride).where(m.TeamOverride.video_id == video_id))
            return {r.track_id: r.team for r in rows}  # type: ignore[misc]

    def set_override(self, video_id: str, track_id: int, team: TeamId | None) -> None:
        with self._lock, self.db.Session.begin() as s:
            row = s.get(m.TeamOverride, (video_id, track_id))
            if team is None:
                if row is not None:
                    s.delete(row)
            elif row is None:
                s.add(m.TeamOverride(video_id=video_id, track_id=track_id, team=team))
            else:
                row.team = team

    def clear_overrides(self, video_id: str) -> None:
        with self._lock, self.db.Session.begin() as s:
            s.execute(delete(m.TeamOverride).where(m.TeamOverride.video_id == video_id))

    # ---- coach board (drawings + key moments) ---------------------------------
    def board(self, video_id: str) -> CoachBoardData:
        with self.db.Session() as s:
            row = s.get(m.CoachBoard, video_id)
            return CoachBoardData.model_validate(row.data) if row is not None else CoachBoardData()

    def set_board(self, video_id: str, board: CoachBoardData) -> CoachBoardData:
        payload = board.model_dump(mode="json", by_alias=True)
        with self._lock, self.db.Session.begin() as s:
            row = s.get(m.CoachBoard, video_id)
            if row is None:
                s.add(m.CoachBoard(video_id=video_id, data=payload))
            else:
                row.data = payload
        return board
