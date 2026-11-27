"""Team classification from jersey colours.

1. For each tracked person crop, take the torso region and drop grass-coloured pixels.
2. Describe it by the median CIE-Lab colour (perceptually uniform, robust to shadows).
3. Aggregate per track (median over many frames → stable).
4. k-means (k=2) over tracks = Team A / Team B. Tracks whose colour is far from both
   team centroids are "unknown" (typically referees or goalkeepers in distinct kits).
   If the detector natively identifies referees/goalkeepers, those classes win.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

import cv2
import numpy as np


def jersey_feature(frame: np.ndarray, bbox: tuple[float, float, float, float], min_pixels: int = 25) -> np.ndarray | None:
    x1, y1, x2, y2 = bbox
    w, h = x2 - x1, y2 - y1
    if w < 6 or h < 12:
        return None
    H, W = frame.shape[:2]
    cx1, cx2 = int(max(0, x1 + 0.25 * w)), int(min(W, x2 - 0.25 * w))
    cy1, cy2 = int(max(0, y1 + 0.12 * h)), int(min(H, y1 + 0.5 * h))
    if cx2 - cx1 < 2 or cy2 - cy1 < 2:
        return None
    crop = frame[cy1:cy2, cx1:cx2]
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    grass = (hsv[..., 0] >= 30) & (hsv[..., 0] <= 90) & (hsv[..., 1] > 50) & (hsv[..., 2] > 40)
    keep = ~grass
    if keep.sum() < min_pixels:
        return None
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB).reshape(-1, 3)[keep.ravel()].astype(np.float32)
    return np.median(lab, axis=0)


@dataclass
class TeamAssignment:
    team: str  # "A" | "B" | "referee" | "unknown"
    role: str  # "player" | "goalkeeper" | "referee" | "unknown"
    confidence: float


class TeamClassifier:
    def __init__(self, max_samples_per_track: int = 40, min_samples: int = 3, outlier_factor: float = 2.5) -> None:
        self.max_samples = max_samples_per_track
        self.min_samples = min_samples
        self.outlier_factor = outlier_factor
        self._features: dict[int, list[np.ndarray]] = defaultdict(list)
        self._det_classes: dict[int, list[str]] = defaultdict(list)
        self._seen: dict[int, int] = defaultdict(int)
        self.centroids: np.ndarray | None = None

    def observe(self, track_id: int, frame: np.ndarray, bbox: tuple[float, float, float, float], det_cls: str) -> None:
        self._det_classes[track_id].append(det_cls)
        self._seen[track_id] += 1
        feats = self._features[track_id]
        # subsample: keep early samples dense, later ones sparse
        if len(feats) >= self.max_samples and self._seen[track_id] % 5:
            return
        f = jersey_feature(frame, bbox)
        if f is not None:
            if len(feats) >= self.max_samples:
                feats.pop(0)
            feats.append(f)

    def add_feature(self, track_id: int, feature: np.ndarray, det_cls: str = "player") -> None:
        """Direct feature injection (tests / precomputed features)."""
        self._features[track_id].append(np.asarray(feature, np.float32))
        self._det_classes[track_id].append(det_cls)

    def _majority_class(self, tid: int) -> str:
        cls = self._det_classes.get(tid, [])
        return max(set(cls), key=cls.count) if cls else "player"

    def fit(self) -> dict[int, TeamAssignment]:
        result: dict[int, TeamAssignment] = {}
        track_ids: list[int] = []
        feats: list[np.ndarray] = []
        for tid in set(self._features) | set(self._det_classes):
            det = self._majority_class(tid)
            if det == "referee":
                result[tid] = TeamAssignment("referee", "referee", 1.0)
                continue
            f = self._features.get(tid, [])
            if len(f) >= self.min_samples or (len(f) >= 1 and len(self._det_classes.get(tid, [])) < self.min_samples):
                track_ids.append(tid)
                feats.append(np.median(np.stack(f), axis=0))
            else:
                result[tid] = TeamAssignment("unknown", "goalkeeper" if det == "goalkeeper" else "unknown", 0.0)

        if len(feats) < 2:
            for tid in track_ids:
                result[tid] = TeamAssignment("unknown", "unknown", 0.0)
            return result

        X = np.stack(feats).astype(np.float32)
        criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 100, 0.1)
        _, labels, centers = cv2.kmeans(X, 2, None, criteria, 10, cv2.KMEANS_PP_CENTERS)
        labels = labels.ravel()
        # Deterministic naming: Team A = the larger cluster (ties → darker kit).
        sizes = np.bincount(labels, minlength=2)
        order = np.argsort([-sizes[0] * 1000 + centers[0][0], -sizes[1] * 1000 + centers[1][0]])
        remap = {int(order[0]): "A", int(order[1]): "B"}
        self.centroids = centers[order]

        dists = np.linalg.norm(X - centers[labels], axis=1)
        sep = float(np.linalg.norm(centers[0] - centers[1]))
        for team_idx in (0, 1):
            m = labels == team_idx
            if not m.any():
                continue
            med = float(np.median(dists[m])) + 1e-3
            thresh = max(self.outlier_factor * med, 0.35 * sep)
            for k in np.flatnonzero(m):
                tid = track_ids[k]
                det = self._majority_class(tid)
                if dists[k] > thresh:
                    result[tid] = TeamAssignment("unknown", "goalkeeper" if det == "goalkeeper" else "unknown", 0.0)
                    continue
                # per-frame vote consistency as confidence
                samples = np.stack(self._features[tid])
                votes = np.argmin(np.linalg.norm(samples[:, None, :] - centers[None, :, :], axis=2), axis=1)
                conf = float(np.mean(votes == team_idx))
                result[tid] = TeamAssignment(remap[team_idx], "goalkeeper" if det == "goalkeeper" else "player", conf)
        return result
