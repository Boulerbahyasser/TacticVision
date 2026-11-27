"""Local background job runner for video analysis.

A single worker thread processes jobs one at a time (CPU/GPU bound work), so HTTP
requests return immediately and clients poll /status. State is persisted in the
VideoRecord, so the dashboard survives page reloads; jobs interrupted by a server
restart are marked failed on startup.
"""

from __future__ import annotations

import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Callable

from ..core.config import Settings
from ..models.video import ClipRange, ProcessRequest, VideoRecord
from .storage import VideoStore

log = logging.getLogger(__name__)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class JobManager:
    def __init__(self, store: VideoStore, settings: Settings, runner: Callable[..., None]) -> None:
        self.store = store
        self.settings = settings
        self.runner = runner
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="analysis")
        self._cancel: dict[str, threading.Event] = {}
        self._lock = threading.Lock()

    def recover(self) -> None:
        for rec in self.store.list():
            if rec.job.status in ("queued", "processing"):

                def mark(r: VideoRecord) -> None:
                    r.job.status = "failed"
                    r.job.error = "Processing was interrupted (server restarted). Start it again."
                    r.job.finished_at = now_iso()

                self.store.update(rec.id, mark)

    def submit(self, video_id: str, req: ProcessRequest) -> VideoRecord:
        with self._lock:
            rec = self.store.get(video_id)
            if rec.job.status in ("queued", "processing"):
                raise RuntimeError("This video is already being processed.")
            ev = threading.Event()
            self._cancel[video_id] = ev

        def queue(r: VideoRecord) -> None:
            r.job.status = "queued"
            r.job.progress = 0.0
            r.job.stage = "Queued"
            r.job.error = None
            r.job.message = None
            r.job.started_at = None
            r.job.finished_at = None
            r.clip = ClipRange(start=req.start, end=req.end)

        rec = self.store.update(video_id, queue)
        self._pool.submit(self._run, video_id, req, ev)
        return rec

    def cancel(self, video_id: str) -> None:
        ev = self._cancel.get(video_id)
        if ev:
            ev.set()

    def _progress(self, video_id: str) -> Callable[[float, str], None]:
        last = {"p": -1.0}

        def cb(fraction: float, stage: str) -> None:
            # throttle disk writes
            if fraction - last["p"] < 0.01 and fraction < 1.0:
                return
            last["p"] = fraction

            def upd(r: VideoRecord) -> None:
                r.job.progress = round(min(max(fraction, 0.0), 1.0), 4)
                r.job.stage = stage

            self.store.update(video_id, upd)

        return cb

    def _run(self, video_id: str, req: ProcessRequest, cancel: threading.Event) -> None:
        def start(r: VideoRecord) -> None:
            r.job.status = "processing"
            r.job.stage = "Loading models"
            r.job.started_at = now_iso()

        self.store.update(video_id, start)
        try:
            self.runner(video_id, req, self._progress(video_id), cancel)

            def done(r: VideoRecord) -> None:
                r.job.status = "completed"
                r.job.progress = 1.0
                r.job.stage = "Completed"
                r.job.finished_at = now_iso()
                r.has_tactical_data = True

            self.store.update(video_id, done)
        except Exception as e:  # report a safe message; log the details
            log.exception("analysis failed for %s", video_id)
            msg = str(e) if isinstance(e, (RuntimeError, ValueError)) and str(e) else "Analysis failed due to an internal error."

            def fail(r: VideoRecord) -> None:
                r.job.status = "failed"
                r.job.error = "Cancelled." if cancel.is_set() else msg
                r.job.finished_at = now_iso()

            try:
                self.store.update(video_id, fail)
            except Exception:
                log.exception("could not persist failure state")
        finally:
            self._cancel.pop(video_id, None)
