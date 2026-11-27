"""Optional automatic calibration from a pitch-keypoint model (integration point).

Fully automatic calibration requires a model trained to detect pitch keypoints
(e.g. a YOLO *pose* model trained on a football-field keypoint dataset). Such weights
are not bundled. To enable it, set:

  TACTIVISION_PITCH_KEYPOINT_MODEL=/path/to/pitch-keypoints.pt
  TACTIVISION_PITCH_KEYPOINT_CONFIG=/path/to/keypoints.json

where keypoints.json maps each keypoint index of the model to pitch coordinates in
METRES on the 105x68 convention used here:

  {"keypoints": [[0, 0], [0, 13.84], ...], "min_confidence": 0.5}

(Use null for keypoints that should be ignored.) If your model uses a different pitch
size, rescale its coordinates to 105x68 first.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path

import numpy as np

from .homography import CalibrationError, HomographyFit, fit_image_to_pitch

log = logging.getLogger(__name__)


class KeypointCalibrator:
    def __init__(self, model_path: str, config_path: str, device: str = "cpu") -> None:
        from ultralytics import YOLO  # local import: optional dependency path

        cfg = json.loads(Path(config_path).read_text(encoding="utf-8"))
        self.pitch_pts: list[tuple[float, float] | None] = [tuple(p) if p is not None else None for p in cfg["keypoints"]]
        self.min_conf = float(cfg.get("min_confidence", 0.5))
        self.model = YOLO(model_path)
        self.device = device

    def calibrate(self, frame: np.ndarray) -> HomographyFit | None:
        res = self.model.predict(frame, verbose=False, device=self.device)[0]
        if res.keypoints is None or len(res.keypoints) == 0:
            return None
        xy = res.keypoints.xy[0].cpu().numpy()
        conf = res.keypoints.conf[0].cpu().numpy() if res.keypoints.conf is not None else np.ones(len(xy))
        img, pit = [], []
        for i, (p, c) in enumerate(zip(xy, conf)):
            if i < len(self.pitch_pts) and self.pitch_pts[i] is not None and c >= self.min_conf and p[0] > 0 and p[1] > 0:
                img.append(p)
                pit.append(self.pitch_pts[i])
        if len(img) < 4:
            return None
        try:
            return fit_image_to_pitch(np.array(img), np.array(pit), max_error_m=1.5)
        except CalibrationError as e:
            log.debug("keypoint calibration rejected: %s", e)
            return None
