"""Object detection: players, goalkeepers, referees and the ball.

`YoloDetector` wraps Ultralytics YOLO. It works with:
  * generic COCO weights (default `yolo11n.pt`, auto-downloaded ~5 MB): `person` and
    `sports ball` classes. COCO cannot tell players, goalkeepers and referees apart, so
    all people are reported as `player`; team/referee separation is then done by the
    jersey-colour classifier and manual correction.
  * football-specific weights (set TACTIVISION_DETECTOR_MODEL) whose class names include
    `player`, `goalkeeper`, `referee`, `ball` — these are mapped directly.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Literal, Protocol

import numpy as np

log = logging.getLogger(__name__)

DetClass = Literal["player", "goalkeeper", "referee", "ball"]
PERSON_CLASSES: tuple[DetClass, ...] = ("player", "goalkeeper", "referee")


@dataclass
class Detection:
    bbox: tuple[float, float, float, float]  # x1, y1, x2, y2 px
    confidence: float
    cls: DetClass


class Detector(Protocol):
    name: str

    def detect(self, frame: np.ndarray) -> list[Detection]: ...


_NAME_MAP: dict[str, DetClass] = {
    "person": "player",
    "player": "player",
    "players": "player",
    "goalkeeper": "goalkeeper",
    "goalie": "goalkeeper",
    "referee": "referee",
    "sports ball": "ball",
    "ball": "ball",
    "football": "ball",
}


def resolve_device(pref: str) -> str:
    if pref and pref != "auto":
        return pref
    try:
        import torch

        if torch.cuda.is_available():
            return "cuda:0"
        if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
            return "mps"
    except Exception:  # pragma: no cover - torch missing
        pass
    return "cpu"


class YoloDetector:
    def __init__(self, model: str, imgsz: int = 960, device: str = "auto", player_conf: float = 0.3, ball_conf: float = 0.15) -> None:
        from ultralytics import YOLO

        self.model = YOLO(model)
        self.name = f"ultralytics:{model}"
        self.imgsz = imgsz
        self.device = resolve_device(device)
        self.player_conf = player_conf
        self.ball_conf = ball_conf
        names: dict[int, str] = self.model.names if isinstance(self.model.names, dict) else dict(enumerate(self.model.names))
        self.class_map: dict[int, DetClass] = {i: _NAME_MAP[n.lower()] for i, n in names.items() if n.lower() in _NAME_MAP}
        if not self.class_map:
            raise RuntimeError(f"Model {model} has no person/player/ball classes.")
        self.football_specific = any(c in ("goalkeeper", "referee") for c in self.class_map.values())
        log.info("Detector %s on %s, classes=%s", model, self.device, self.class_map)

    def detect(self, frame: np.ndarray) -> list[Detection]:
        res = self.model.predict(
            frame,
            imgsz=self.imgsz,
            conf=min(self.player_conf, self.ball_conf),
            classes=list(self.class_map),
            device=self.device,
            verbose=False,
        )[0]
        out: list[Detection] = []
        if res.boxes is None or len(res.boxes) == 0:
            return out
        xyxy = res.boxes.xyxy.cpu().numpy()
        conf = res.boxes.conf.cpu().numpy()
        cls = res.boxes.cls.cpu().numpy().astype(int)
        for b, c, k in zip(xyxy, conf, cls):
            dc = self.class_map.get(int(k))
            if dc is None:
                continue
            if c < (self.ball_conf if dc == "ball" else self.player_conf):
                continue
            out.append(Detection(bbox=(float(b[0]), float(b[1]), float(b[2]), float(b[3])), confidence=float(c), cls=dc))
        return out
