"""Runtime configuration, read from environment variables (see backend/.env.example)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[2]


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


def _env_bool(name: str, default: bool) -> bool:
    v = os.environ.get(name)
    if v is None or v.strip() == "":
        return default
    return v.strip().lower() in ("1", "true", "yes", "on")


def _load_dotenv() -> None:
    """Tiny .env loader (no extra dependency). Existing env vars win."""
    path = BACKEND_ROOT / ".env"
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    cors_origins: list[str]
    max_upload_mb: int
    max_clip_seconds: float
    allowed_extensions: tuple[str, ...] = (".mp4", ".mov", ".webm")

    detector_model: str = "yolo11s.pt"
    detector_imgsz: int = 1280
    detector_device: str = "auto"
    player_confidence: float = 0.3
    ball_confidence: float = 0.045
    # Dedicated ball detector (empty = use the main model). See YoloDetector.
    ball_model: str | None = "yolo11m.pt"
    ball_imgsz: int = 2560
    ball_every_n: int = 2

    pitch_keypoint_model: str | None = None
    pitch_keypoint_config: str | None = None

    max_propagation_seconds: float = 45.0
    log_level: str = "INFO"

    # --- database & authentication ---
    database_url: str | None = None  # None → SQLite file inside data_dir
    secret_key: str | None = None  # None → generated once and kept in <data_dir>/.secret_key
    token_ttl_minutes: int = 720
    allow_registration: bool = True
    extra: dict = field(default_factory=dict)

    @property
    def videos_dir(self) -> Path:
        return self.data_dir / "videos"

    @property
    def db_url(self) -> str:
        return self.database_url or f"sqlite:///{(self.data_dir / 'tactivision.db').as_posix()}"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    _load_dotenv()
    data_dir = Path(os.environ.get("TACTIVISION_DATA_DIR", BACKEND_ROOT / "storage"))
    if not data_dir.is_absolute():
        data_dir = (BACKEND_ROOT / data_dir).resolve()
    origins = os.environ.get("TACTIVISION_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    return Settings(
        data_dir=data_dir,
        cors_origins=[o.strip() for o in origins.split(",") if o.strip()],
        max_upload_mb=_env_int("TACTIVISION_MAX_UPLOAD_MB", 500),
        max_clip_seconds=_env_float("TACTIVISION_MAX_CLIP_SECONDS", 60.0),
        detector_model=os.environ.get("TACTIVISION_DETECTOR_MODEL", "yolo11s.pt"),
        detector_imgsz=_env_int("TACTIVISION_DETECTOR_IMGSZ", 1280),
        detector_device=os.environ.get("TACTIVISION_DEVICE", "auto"),
        player_confidence=_env_float("TACTIVISION_PLAYER_CONFIDENCE", 0.3),
        ball_confidence=_env_float("TACTIVISION_BALL_CONFIDENCE", 0.045),
        ball_model=os.environ.get("TACTIVISION_BALL_MODEL", "yolo11m.pt") or None,
        ball_imgsz=_env_int("TACTIVISION_BALL_IMGSZ", 2560),
        ball_every_n=_env_int("TACTIVISION_BALL_EVERY_N", 2),
        pitch_keypoint_model=os.environ.get("TACTIVISION_PITCH_KEYPOINT_MODEL") or None,
        pitch_keypoint_config=os.environ.get("TACTIVISION_PITCH_KEYPOINT_CONFIG") or None,
        max_propagation_seconds=_env_float("TACTIVISION_MAX_PROPAGATION_SECONDS", 45.0),
        log_level=os.environ.get("TACTIVISION_LOG_LEVEL", "INFO"),
        database_url=os.environ.get("TACTIVISION_DATABASE_URL") or None,
        secret_key=os.environ.get("TACTIVISION_SECRET_KEY") or None,
        token_ttl_minutes=_env_int("TACTIVISION_TOKEN_TTL_MINUTES", 720),
        allow_registration=_env_bool("TACTIVISION_ALLOW_REGISTRATION", True),
    )
