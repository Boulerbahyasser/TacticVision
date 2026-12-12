"""Glue between stored videos and the vision pipeline."""

from __future__ import annotations

import json
import logging
import threading
from functools import lru_cache
from pathlib import Path

import numpy as np

from ..core.config import Settings
from ..models.tactical import TacticalData
from ..models.video import ProcessRequest
from ..vision.calibration.homography import fit_image_to_pitch
from ..vision.detection.detector import YoloDetector, resolve_device
from ..vision.pipeline import AnalysisPipeline, ManualAnchor, PipelineOptions
from .storage import VideoStore
from .tactics import summarize

log = logging.getLogger(__name__)

_detector_lock = threading.Lock()
_detector_cache: dict[tuple, YoloDetector] = {}


def get_detector(settings: Settings, confidence: float) -> YoloDetector:
    key = (settings.detector_model, settings.detector_imgsz, settings.detector_device, settings.ball_model, settings.ball_imgsz, settings.ball_every_n)
    with _detector_lock:
        det = _detector_cache.get(key)
        if det is None:
            det = YoloDetector(
                settings.detector_model,
                settings.detector_imgsz,
                settings.detector_device,
                confidence,
                settings.ball_confidence,
                ball_model=settings.ball_model,
                ball_imgsz=settings.ball_imgsz,
                ball_every_n=settings.ball_every_n,
            )
            _detector_cache[key] = det
        det.player_conf = confidence
        return det


@lru_cache(maxsize=1)
def detector_status(model: str) -> tuple[bool, str | None]:
    """Cheap capability probe for /health (does not load weights)."""
    try:
        import torch  # noqa: F401
        import ultralytics  # noqa: F401
    except Exception as e:  # pragma: no cover
        return False, f"Detector dependencies missing: {type(e).__name__}"
    return True, None


def keypoint_model_configured(settings: Settings) -> bool:
    """True when automatic calibration is set up AND its files exist (otherwise: manual calibration only)."""
    m, c = settings.pitch_keypoint_model, settings.pitch_keypoint_config
    return bool(m and c and Path(m).is_file() and Path(c).is_file())


@lru_cache(maxsize=2)
def _load_keypoint_calibrator(model: str, config: str, device: str):  # noqa: ANN202
    from ..vision.calibration.keypoint_calibrator import KeypointCalibrator

    return KeypointCalibrator(model, config, device)


def get_keypoint_calibrator(settings: Settings):  # noqa: ANN201
    """The automatic calibrator, or None. Never fails the analysis: manual calibration is the fallback."""
    if not keypoint_model_configured(settings):
        return None
    try:
        return _load_keypoint_calibrator(settings.pitch_keypoint_model, settings.pitch_keypoint_config, resolve_device(settings.detector_device))
    except Exception:
        log.exception("pitch keypoint model could not be loaded; using manual calibration only")
        return None


def make_runner(store: VideoStore, settings: Settings):  # noqa: ANN201
    def run(video_id: str, req: ProcessRequest, progress, cancel: threading.Event) -> None:  # noqa: ANN001
        rec = store.get(video_id)
        progress(0.01, "Loading detection model")
        try:
            detector = get_detector(settings, req.detection_confidence)
        except Exception as e:
            log.exception("detector load failed")
            raise RuntimeError(
                f"Could not load the detection model '{settings.detector_model}'. "
                "Check your internet connection for the first download, or set TACTIVISION_DETECTOR_MODEL to a local .pt file."
            ) from e

        anchors = []
        for a in rec.calibration:
            fit = fit_image_to_pitch(np.array([p.image for p in a.points]), np.array([p.pitch for p in a.points]))
            anchors.append(ManualAnchor(timestamp=a.timestamp, fit=fit))

        pipeline = AnalysisPipeline(detector=detector, keypoint_calibrator=get_keypoint_calibrator(settings))
        data, tracking = pipeline.run(
            str(store.playable_path(video_id)),
            video_id,
            anchors,
            PipelineOptions(start=req.start, end=req.end, stride=req.stride, max_propagation_seconds=settings.max_propagation_seconds),
            progress=progress,
            cancel=cancel,
        )
        store.write_artifact(video_id, "tactical.json", data.model_dump_json())
        store.write_artifact(video_id, "tracking.json", json.dumps(tracking))
        # previous manual overrides refer to old track ids → drop them
        store.clear_overrides(video_id)

    return run


def load_tactical(store: VideoStore, video_id: str) -> TacticalData:
    data = TacticalData.model_validate_json(store.read_artifact(video_id, "tactical.json"))
    ov = store.overrides(video_id)
    if ov:
        summarize(data, assignments_conf={t.track_id: t.team_confidence for t in data.tracks}, overrides=ov)
    return data
