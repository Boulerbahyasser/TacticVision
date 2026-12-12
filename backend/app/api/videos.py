from __future__ import annotations

import logging
import secrets
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response

from ..core.config import Settings
from ..db.models import User
from ..models.board import CoachBoardData
from ..models.tactical import TacticalData
from ..models.video import (
    CalibrationAnchor,
    CalibrationRequest,
    JobInfo,
    ProcessRequest,
    TrackTeamUpdate,
    VideoRecord,
)
from ..services import media
from ..services.analysis import load_tactical
from ..services.jobs import JobManager
from ..services.storage import NotFound, VideoStore
from ..vision.calibration.homography import CalibrationError, fit_image_to_pitch
from .deps import current_user, get_jobs, get_settings_dep, get_store, media_user

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/videos", tags=["videos"])

CHUNK = 1024 * 1024
ALLOWED_MIME_PREFIXES = ("video/", "application/octet-stream")


def _record_or_404(store: VideoStore, video_id: str, user: User) -> VideoRecord:
    """The video, if it exists and belongs to `user` (admins see everything).

    Someone else's video answers 404, not 403, so ids of other users' videos are not revealed.
    """
    try:
        if user.role != "admin" and store.owner_id(video_id) != user.id:
            raise NotFound(video_id)
        return store.get(video_id)
    except NotFound:
        raise HTTPException(404, "Video not found.") from None


@router.post("/upload", response_model=VideoRecord, status_code=201)
async def upload_video(
    file: UploadFile = File(...),
    title: str = Form(""),
    store: VideoStore = Depends(get_store), user: User = Depends(current_user),
    settings: Settings = Depends(get_settings_dep),
) -> VideoRecord:
    name = Path(file.filename or "video").name
    ext = Path(name).suffix.lower()
    if ext not in settings.allowed_extensions:
        raise HTTPException(415, f"Unsupported file type '{ext or '?'}'. Allowed: {', '.join(settings.allowed_extensions)}.")
    if file.content_type and not file.content_type.startswith(ALLOWED_MIME_PREFIXES):
        raise HTTPException(415, "The uploaded file is not a video.")

    video_id = datetime.now(timezone.utc).strftime("v%Y%m%d%H%M%S") + "-" + secrets.token_hex(3)
    d = store.dir(video_id)
    d.mkdir(parents=True, exist_ok=False)
    src = d / f"source{ext}"
    limit = settings.max_upload_mb * 1024 * 1024
    written = 0

    def cleanup() -> None:
        if d.exists():
            store.delete(video_id)

    try:
        with src.open("wb") as out:
            while chunk := await file.read(CHUNK):
                written += len(chunk)
                if written > limit:
                    raise HTTPException(413, f"File too large (max {settings.max_upload_mb} MB).")
                out.write(chunk)
        if written == 0:
            raise HTTPException(400, "Empty file.")

        meta = await run_in_threadpool(media.probe, src)
        playable = d / "video.mp4"
        if not await run_in_threadpool(media.make_playable, src, playable, meta):
            playable = src
        else:
            # metadata of the file the browser plays and the pipeline analyses (same time base)
            meta = (await run_in_threadpool(media.probe, playable)).model_copy(update={"size_bytes": written})
        has_thumb = await run_in_threadpool(media.write_thumbnail, playable, d / "thumb.jpg", min(meta.duration * 0.1, 5.0))
    except HTTPException:
        cleanup()
        raise
    except media.MediaError as e:
        cleanup()
        raise HTTPException(422, str(e)) from None
    except Exception:
        log.exception("upload failed")
        cleanup()
        raise HTTPException(500, "Upload processing failed.") from None
    finally:
        await file.close()

    rec = VideoRecord(
        id=video_id,
        title=(title.strip() or Path(name).stem)[:120],
        original_filename=name[:200],
        created_at=datetime.now(timezone.utc).isoformat(),
        metadata=meta,
        job=JobInfo(status="uploaded"),
        has_thumbnail=has_thumb,
    )
    return store.create(rec, owner_id=user.id)


@router.get("", response_model=list[VideoRecord])
def list_videos(store: VideoStore = Depends(get_store), user: User = Depends(current_user)) -> list[VideoRecord]:
    return store.list(owner_id=None if user.role == "admin" else user.id)


@router.get("/{video_id}", response_model=VideoRecord)
def get_video(video_id: str, store: VideoStore = Depends(get_store), user: User = Depends(current_user)) -> VideoRecord:
    return _record_or_404(store, video_id, user)


@router.delete("/{video_id}", status_code=204)
def delete_video(video_id: str, store: VideoStore = Depends(get_store), user: User = Depends(current_user), jobs: JobManager = Depends(get_jobs)) -> Response:
    rec = _record_or_404(store, video_id, user)
    if rec.job.status in ("queued", "processing"):
        raise HTTPException(409, "Cannot delete a video while it is being processed.")
    store.delete(video_id)
    return Response(status_code=204)


@router.get("/{video_id}/status", response_model=JobInfo)
def get_status(video_id: str, store: VideoStore = Depends(get_store), user: User = Depends(current_user)) -> JobInfo:
    return _record_or_404(store, video_id, user).job


@router.get("/{video_id}/stream")
def stream_video(video_id: str, store: VideoStore = Depends(get_store), user: User = Depends(media_user)) -> FileResponse:
    _record_or_404(store, video_id, user)
    path = store.playable_path(video_id)
    media_type = {".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm"}.get(path.suffix.lower(), "application/octet-stream")
    return FileResponse(path, media_type=media_type)  # supports HTTP Range → precise seeking


@router.get("/{video_id}/thumbnail")
def thumbnail(video_id: str, store: VideoStore = Depends(get_store), user: User = Depends(media_user)) -> FileResponse:
    _record_or_404(store, video_id, user)
    p = store.path(video_id, "thumb.jpg")
    if not p.is_file():
        raise HTTPException(404, "No thumbnail.")
    return FileResponse(p, media_type="image/jpeg")


@router.post("/{video_id}/calibration", response_model=VideoRecord)
def add_calibration(video_id: str, body: CalibrationRequest, store: VideoStore = Depends(get_store), user: User = Depends(current_user)) -> VideoRecord:
    rec = _record_or_404(store, video_id, user)
    if body.timestamp > rec.metadata.duration + 0.5:
        raise HTTPException(422, "Calibration timestamp is outside the video.")
    w, h = rec.metadata.width, rec.metadata.height
    for p in body.points:
        if not (0 <= p.image[0] <= w and 0 <= p.image[1] <= h):
            raise HTTPException(422, "A calibration point lies outside the video frame.")
        if not (-5 <= p.pitch[0] <= 110 and -5 <= p.pitch[1] <= 73):
            raise HTTPException(422, "A calibration point lies outside the pitch.")
    try:
        fit = fit_image_to_pitch(np.array([p.image for p in body.points]), np.array([p.pitch for p in body.points]))
    except CalibrationError as e:
        raise HTTPException(422, str(e)) from None
    anchor = CalibrationAnchor(timestamp=body.timestamp, points=body.points, reprojection_error_m=round(fit.reprojection_error_m, 3))

    def upd(r: VideoRecord) -> None:
        # replace an anchor at (almost) the same time
        r.calibration = [a for a in r.calibration if abs(a.timestamp - body.timestamp) > 0.02] + [anchor]
        r.calibration.sort(key=lambda a: a.timestamp)

    return store.update(video_id, upd)


@router.delete("/{video_id}/calibration", response_model=VideoRecord)
def clear_calibration(video_id: str, store: VideoStore = Depends(get_store), user: User = Depends(current_user)) -> VideoRecord:
    _record_or_404(store, video_id, user)
    return store.update(video_id, lambda r: setattr(r, "calibration", []))


@router.post("/{video_id}/process", response_model=VideoRecord, status_code=202)
def process_video(
    video_id: str,
    body: ProcessRequest,
    store: VideoStore = Depends(get_store), user: User = Depends(current_user),
    jobs: JobManager = Depends(get_jobs),
    settings: Settings = Depends(get_settings_dep),
) -> VideoRecord:
    rec = _record_or_404(store, video_id, user)
    end = min(body.end, rec.metadata.duration)
    if body.start >= end:
        raise HTTPException(422, "The selected clip is empty.")
    if end - body.start > settings.max_clip_seconds + 1e-6:
        raise HTTPException(422, f"Clips are limited to {settings.max_clip_seconds:.0f} seconds in this version.")
    try:
        return jobs.submit(video_id, body.model_copy(update={"end": end}))
    except RuntimeError as e:
        raise HTTPException(409, str(e)) from None


@router.post("/{video_id}/cancel", response_model=JobInfo)
def cancel(video_id: str, store: VideoStore = Depends(get_store), user: User = Depends(current_user), jobs: JobManager = Depends(get_jobs)) -> JobInfo:
    rec = _record_or_404(store, video_id, user)
    jobs.cancel(video_id)
    return rec.job


def _artifact(store: VideoStore, video_id: str, name: str, user: User) -> Response:
    rec = _record_or_404(store, video_id, user)
    try:
        payload = store.read_artifact(video_id, name)
    except NotFound:
        raise HTTPException(404 if rec.job.status != "processing" else 409, "Analysis results are not available yet.") from None
    return Response(payload, media_type="application/json")


@router.get("/{video_id}/tracking")
def tracking(video_id: str, store: VideoStore = Depends(get_store), user: User = Depends(current_user)) -> Response:
    """Raw per-frame detections, track boxes, camera-motion quality and homographies (video space)."""
    return _artifact(store, video_id, "tracking.json", user)


@router.get("/{video_id}/tactical-data", response_model=TacticalData)
def tactical_data(video_id: str, store: VideoStore = Depends(get_store), user: User = Depends(current_user)) -> Response:
    rec = _record_or_404(store, video_id, user)
    try:
        data = load_tactical(store, video_id)
    except NotFound:
        raise HTTPException(404 if rec.job.status != "processing" else 409, "Analysis results are not available yet.") from None
    return Response(data.model_dump_json(), media_type="application/json")


@router.patch("/{video_id}/tracks/{track_id}")
def set_track_team(video_id: str, track_id: int, body: TrackTeamUpdate, store: VideoStore = Depends(get_store), user: User = Depends(current_user)) -> dict:
    _record_or_404(store, video_id, user)
    store.set_override(video_id, track_id, body.team)
    return {"ok": True}


@router.get("/{video_id}/board", response_model=CoachBoardData)
def get_board(video_id: str, store: VideoStore = Depends(get_store), user: User = Depends(current_user)) -> CoachBoardData:
    """The coach's drawings and key moments for this video (empty if none yet)."""
    _record_or_404(store, video_id, user)
    return store.board(video_id)


@router.put("/{video_id}/board", response_model=CoachBoardData)
def save_board(video_id: str, body: CoachBoardData, store: VideoStore = Depends(get_store), user: User = Depends(current_user)) -> CoachBoardData:
    """Replace the whole board. The workspace saves it after each change (debounced)."""
    _record_or_404(store, video_id, user)
    return store.set_board(video_id, body)
