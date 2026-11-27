"""Multi-object tracking with ByteTrack (Ultralytics' maintained implementation).

The tracker is decoupled from the detector: any list of `Detection`s can be tracked.
"""

from __future__ import annotations

from dataclasses import dataclass
from types import SimpleNamespace

import numpy as np

from ..detection.detector import PERSON_CLASSES, Detection

_CLS_IDS = {c: i for i, c in enumerate(PERSON_CLASSES)}


class _DetArray:
    """Minimal numpy-backed results object accepted by Ultralytics' BYTETracker."""

    def __init__(self, xyxy: np.ndarray, conf: np.ndarray, cls: np.ndarray) -> None:
        self.xyxy = xyxy.reshape(-1, 4).astype(np.float32)
        self.conf = conf.astype(np.float32)
        self.cls = cls.astype(np.float32)
        wh = self.xyxy[:, 2:4] - self.xyxy[:, 0:2]
        self.xywh = np.hstack([self.xyxy[:, 0:2] + wh / 2, wh])

    def __len__(self) -> int:
        return len(self.conf)

    def __getitem__(self, idx) -> "_DetArray":  # noqa: ANN001
        return _DetArray(self.xyxy[idx], self.conf[idx], self.cls[idx])


@dataclass
class TrackedObject:
    track_id: int
    bbox: tuple[float, float, float, float]
    confidence: float
    cls: str
    detection_index: int


class ByteTrackTracker:
    def __init__(self, frame_rate: float, track_buffer_seconds: float = 1.5, high_thresh: float = 0.35, low_thresh: float = 0.1, match_thresh: float = 0.8) -> None:
        from ultralytics.trackers.byte_tracker import BYTETracker

        args = SimpleNamespace(
            tracker_type="bytetrack",
            track_high_thresh=high_thresh,
            track_low_thresh=low_thresh,
            new_track_thresh=high_thresh,
            track_buffer=max(1, int(round(track_buffer_seconds * frame_rate))),  # in analysed frames
            match_thresh=match_thresh,
            fuse_score=True,
        )
        self._tracker = BYTETracker(args)

    def update(self, detections: list[Detection]) -> list[TrackedObject]:
        people = [(i, d) for i, d in enumerate(detections) if d.cls in _CLS_IDS]
        if people:
            xyxy = np.array([d.bbox for _, d in people], np.float32)
            conf = np.array([d.confidence for _, d in people], np.float32)
            cls = np.array([_CLS_IDS[d.cls] for _, d in people], np.float32)
        else:
            xyxy, conf, cls = np.zeros((0, 4), np.float32), np.zeros(0, np.float32), np.zeros(0, np.float32)
        out = self._tracker.update(_DetArray(xyxy, conf, cls))
        tracked: list[TrackedObject] = []
        for row in np.asarray(out).reshape(-1, 8):
            x1, y1, x2, y2, tid, score, c, idx = row
            det_index = people[int(idx)][0] if 0 <= int(idx) < len(people) else -1
            tracked.append(
                TrackedObject(
                    track_id=int(tid),
                    bbox=(float(x1), float(y1), float(x2), float(y2)),
                    confidence=float(score),
                    cls=PERSON_CLASSES[int(c)] if 0 <= int(c) < len(PERSON_CLASSES) else "player",
                    detection_index=det_index,
                )
            )
        return tracked


class BallTracker:
    """Picks the single most plausible ball detection per frame with simple motion gating."""

    def __init__(self, max_jump_px: float = 250.0, max_missing: int = 10) -> None:
        self.max_jump_px = max_jump_px
        self.max_missing = max_missing
        self._last: tuple[float, float] | None = None
        self._missing = 0

    def update(self, detections: list[Detection]) -> Detection | None:
        balls = [d for d in detections if d.cls == "ball"]
        if not balls:
            self._missing += 1
            if self._missing > self.max_missing:
                self._last = None
            return None

        def centre(d: Detection) -> tuple[float, float]:
            return ((d.bbox[0] + d.bbox[2]) / 2, (d.bbox[1] + d.bbox[3]) / 2)

        if self._last is not None:
            gate = self.max_jump_px * (1 + self._missing)
            near = [b for b in balls if np.hypot(centre(b)[0] - self._last[0], centre(b)[1] - self._last[1]) <= gate]
            balls = near or balls
        best = max(balls, key=lambda d: d.confidence)
        self._last = centre(best)
        self._missing = 0
        return best
