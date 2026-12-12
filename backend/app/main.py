"""TactiVision AI — FastAPI application entrypoint.

Run:  uvicorn app.main:app --reload --port 8000   (from the backend/ directory)
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .api.auth import router as auth_router
from .api.videos import router as videos_router
from .core.config import Settings, get_settings
from .db import Database
from .services.analysis import detector_status, make_runner
from .services.auth import AuthService, resolve_secret
from .services.jobs import JobManager
from .services.media import ffmpeg_exe
from .services.storage import VideoStore

__version__ = "0.1.0"


def create_app(settings: Settings | None = None, runner=None) -> FastAPI:  # noqa: ANN001
    settings = settings or get_settings()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    db = Database(settings.db_url)
    db.create_all()
    store = VideoStore(settings.videos_dir, db)
    auth = AuthService(db, resolve_secret(settings.secret_key, settings.data_dir), settings.token_ttl_minutes)
    jobs = JobManager(store, settings, runner or make_runner(store, settings))

    @asynccontextmanager
    async def lifespan(app: FastAPI):  # noqa: ANN202
        jobs.recover()
        yield
        db.dispose()

    app = FastAPI(title="TactiVision AI API", version=__version__, lifespan=lifespan)
    app.state.settings = settings
    app.state.db = db
    app.state.store = store
    app.state.auth = auth
    app.state.jobs = jobs

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,  # auth is a Bearer header (or a media token in the URL), not a cookie
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["*"],
        expose_headers=["Content-Range", "Accept-Ranges", "Content-Length"],
    )

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
        msgs = [f"{'.'.join(str(x) for x in e.get('loc', [])[1:])}: {e.get('msg')}" for e in exc.errors()]
        return JSONResponse(status_code=422, content={"detail": "; ".join(msgs) or "Invalid request."})

    @app.exception_handler(Exception)
    async def unhandled(_: Request, exc: Exception) -> JSONResponse:  # never leak internals
        logging.getLogger("app").exception("unhandled error", exc_info=exc)
        return JSONResponse(status_code=500, content={"detail": "Internal server error."})

    @app.get("/api/health", tags=["meta"])
    def health() -> dict:
        from .vision.detection.detector import resolve_device

        ok, err = detector_status(settings.detector_model)
        return {
            "status": "ok",
            "version": __version__,
            "capabilities": {
                "detector_available": ok,
                "detector_model": settings.detector_model,
                "detector_error": err,
                "tracker": "ByteTrack",
                "ffmpeg_available": ffmpeg_exe() is not None,
                "keypoint_calibrator": bool(settings.pitch_keypoint_model and settings.pitch_keypoint_config),
                "device": resolve_device(settings.detector_device) if ok else "n/a",
            },
            "auth": {"registration_open": settings.allow_registration},
            "limits": {
                "max_upload_mb": settings.max_upload_mb,
                "max_clip_seconds": settings.max_clip_seconds,
                "allowed_extensions": list(settings.allowed_extensions),
            },
        }

    app.include_router(auth_router)
    app.include_router(videos_router)
    return app


app = create_app()
