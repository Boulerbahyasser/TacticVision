"""Multi-object tracking with ByteTrack (Ultralytics' maintained implementation).

The tracker is decoupled from the detector: any list of `Detection`s can be tracked.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import dist
from types import SimpleNamespace

import numpy as np

from ..projection.projector import foot_point, project_foot_points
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


Point = tuple[float, float]


@dataclass
class _Candidate:
    detection: Detection
    pixel: Point
    pitch: Point | None
    near_player: bool


class BallTracker:
    """Resolve competing ball proposals after camera calibration, using both time directions."""

    def select(
        self,
        rows: list[list[Detection]],
        times: list[float],
        transforms: list[np.ndarray | None],
        size: tuple[int, int],
        feet: list[list[Point]],
    ) -> list[Detection | None]:
        width, height = size
        frames: list[list[_Candidate]] = []
        for balls, H, players in zip(rows, transforms, feet):
            pixels = [foot_point(b.bbox) for b in balls]
            positions = project_foot_points(H, pixels)
            people = project_foot_points(H, players) if balls else []
            candidates = []
            for b, xy, pos in zip(balls, pixels, positions):
                if H is not None and pos is None:
                    continue
                close = pos is not None and any(p and dist(p, pos) < 3 for p in people)
                candidates.append(_Candidate(b, xy, pos, close))
            frames.append(candidates)

        def neighbours(i: int, window: float):
            for direction in (-1, 1):
                j = i + direction
                while 0 <= j < len(times) and abs(times[j] - times[i]) <= window:
                    yield j, abs(times[j] - times[i])
                    j += direction

        def artifact(i: int, a: _Candidate) -> bool:
            # Persistent screen graphics near the edges or unattended painted spots
            # fixed in pitch coordinates despite camera motion.
            x, y = a.pixel
            edge = min(x / width, 1 - x / width, y / height, 1 - y / height) < 0.12
            fixed_screen, fixed_pitch = [times[i]], [times[i]]
            for j, _ in neighbours(i, 1.25):
                if edge and not a.near_player and any(dist(a.pixel, b.pixel) < max(2, width * 0.002) for b in frames[j]):
                    fixed_screen.append(times[j])
                if a.pitch and not a.near_player and any(
                    b.pitch and not b.near_player and dist(a.pitch, b.pitch) < 1.25 for b in frames[j]
                ):
                    fixed_pitch.append(times[j])
            return any(len(ts) >= 4 and max(ts) - min(ts) >= 0.6 for ts in (fixed_screen, fixed_pitch))

        clean = [[a for a in row if not artifact(i, a)] for i, row in enumerate(frames)]

        def compatible(a: _Candidate, b: _Candidate, dt: float) -> bool:
            if a.pitch and b.pitch:
                return dist(a.pitch, b.pitch) <= 1 + 38 * dt
            return dist(a.pixel, b.pixel) <= width * (0.01 + 0.5 * dt)

        output = []
        for i, row in enumerate(clean):
            ranked = []
            for a in row:
                support = sum(
                    any(compatible(a, b, dt) for b in clean[j])
                    for j, dt in neighbours(i, 0.5)
                )
                # Weak proposals need corroboration. Do not inflate detector confidence.
                conf = a.detection.confidence
                if support >= 2 or (support and conf >= 0.25) or conf >= 0.6:
                    ranked.append((conf + 0.12 * min(support, 4), a.detection))
            output.append(max(ranked, key=lambda pair: pair[0])[1] if ranked else None)
        return output
