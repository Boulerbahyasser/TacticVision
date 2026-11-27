"""Pitch-line detection and homography refinement.

Chaining frame-to-frame camera motion accumulates drift. To keep the calibration
anchored to the real pitch, each predicted homography is refined against the visible
white markings:

  1. detect line pixels (bright, unsaturated, thin structures on grass; people masked out),
  2. project the 105x68 line model into the image with the predicted homography,
  3. match every projected model sample to the nearest detected line pixel (small radius),
  4. re-fit the homography (RANSAC) and iterate (ICP).

The refinement is only accepted when the matches constrain the homography well (enough
points, not all on one line, small residual, consistent with the prediction). Otherwise
the prediction is kept as-is — the caller's drift budget then still applies.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache

import cv2
import numpy as np

from .homography import project_points
from .pitch_model import PITCH_LENGTH, PITCH_WIDTH, pitch_polylines


def _model_samples(step_m: float = 0.75) -> tuple[np.ndarray, np.ndarray]:
    pts, ids = [], []
    for i, line in enumerate(pitch_polylines(96)):
        for a, b in zip(line[:-1], line[1:]):
            n = max(1, int(np.ceil(np.linalg.norm(b - a) / step_m)))
            t = np.linspace(0, 1, n, endpoint=False)[:, None]
            pts.append(a + (b - a) * t)
            ids.append(np.full(n, i))
    return np.vstack(pts), np.concatenate(ids)


MODEL_PTS, MODEL_LINE_IDS = _model_samples()
_GRID_RES = 0.05  # metres per cell
_GRID_X0, _GRID_Y0 = -15.0, -15.0
_GRID_W, _GRID_H = int((PITCH_LENGTH + 30) / _GRID_RES), int((PITCH_WIDTH + 30) / _GRID_RES)


@lru_cache(maxsize=1)
def _model_lookup() -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Pitch-space grid: for every cell, the nearest line-model point (metres) and its line id.

    Built once with a labelled distance transform, so closest-point queries are O(1).
    """
    ids = np.zeros((_GRID_H, _GRID_W), np.int32)
    for i, line in enumerate(pitch_polylines(360)):
        pts = np.round((line - [_GRID_X0, _GRID_Y0]) / _GRID_RES).astype(np.int32)
        cv2.polylines(ids, [pts], False, i + 1, 1)
    src = np.where(ids > 0, 0, 255).astype(np.uint8)
    dist, labels = cv2.distanceTransformWithLabels(src, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(ids)
    lab_xy = np.zeros((labels.max() + 1, 2), np.int32)
    lab_id = np.zeros(labels.max() + 1, np.int32)
    lab_xy[labels[ys, xs]] = np.stack([xs, ys], 1)
    lab_id[labels[ys, xs]] = ids[ys, xs] - 1
    return labels, lab_xy, lab_id


def _closest_model_points(pts: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Closest point of the pitch-line model to each pitch-space point (grid lookup)."""
    labels, lab_xy, lab_id = _model_lookup()
    g = np.round((pts - [_GRID_X0, _GRID_Y0]) / _GRID_RES).astype(np.int64)
    inside = (g[:, 0] >= 0) & (g[:, 1] >= 0) & (g[:, 0] < _GRID_W) & (g[:, 1] < _GRID_H)
    g[:, 0] = np.clip(g[:, 0], 0, _GRID_W - 1)
    g[:, 1] = np.clip(g[:, 1], 0, _GRID_H - 1)
    lab = labels[g[:, 1], g[:, 0]]
    near = lab_xy[lab] * _GRID_RES + [_GRID_X0, _GRID_Y0]
    d = np.linalg.norm(near - pts, axis=1)
    d[~inside] = np.inf
    return near, lab_id[lab], d


@dataclass
class LineMask:
    packed: np.ndarray
    shape: tuple[int, int]
    scale: float  # work px / full px

    def unpack(self) -> np.ndarray:
        h, w = self.shape
        return np.unpackbits(self.packed, count=h * w).reshape(h, w)


def detect_line_mask(frame: np.ndarray, person_boxes: np.ndarray, work_width: int = 960) -> LineMask:
    h, w = frame.shape[:2]
    scale = work_width / w if w > work_width else 1.0
    small = cv2.resize(frame, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale != 1.0 else frame
    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    v = hsv[..., 2]
    # thin bright structures: white top-hat
    k = max(5, int(round(small.shape[1] / 120)) | 1)
    tophat = cv2.morphologyEx(v, cv2.MORPH_TOPHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))
    lines = (tophat > 35) & (hsv[..., 1] < 90) & (v > 130)
    # only keep line pixels surrounded by grass (rejects crowd, ads, graphics)
    grass = ((hsv[..., 0] >= 30) & (hsv[..., 0] <= 90) & (hsv[..., 1] > 40)).astype(np.uint8)
    grass_near = cv2.dilate(grass, cv2.getStructuringElement(cv2.MORPH_RECT, (k * 2 + 1, k * 2 + 1))) > 0
    lines &= grass_near
    m = lines.astype(np.uint8)
    for x1, y1, x2, y2 in np.asarray(person_boxes, float).reshape(-1, 4) * scale:
        cv2.rectangle(m, (int(x1) - 2, int(y1) - 2), (int(x2) + 2, int(y2) + 2), 0, -1)
    return LineMask(np.packbits(m.ravel()), m.shape, scale)


@dataclass
class Refinement:
    H: np.ndarray  # image(full px) -> pitch
    matches: int
    error_m: float


class LineRefiner:
    def __init__(self, search_schedule: tuple[int, ...] = (24, 16, 10, 6, 4, 3), min_matches: int = 40, max_shift_m: float = 4.0, max_hits: int = 2000) -> None:
        self.max_hits = max_hits
        # coarse-to-fine: wide search radius first (large drift), then tighten (precision)
        self.schedule = list(search_schedule)
        self.min_matches = min_matches
        self.max_shift_m = max_shift_m

    @staticmethod
    def _nearest_line_lookup(mask: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Per pixel: distance to, and coordinates of, the nearest line pixel (one pass)."""
        src = np.where(mask > 0, 0, 255).astype(np.uint8)
        dist, labels = cv2.distanceTransformWithLabels(src, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
        ys, xs = np.nonzero(mask)
        coords = np.zeros((labels.max() + 1, 2), np.int32)
        coords[labels[ys, xs]] = np.stack([xs, ys], 1)
        return dist, coords[labels]

    @staticmethod
    def _match(dist: np.ndarray, nearest: np.ndarray, img_pts: np.ndarray, radius: float) -> np.ndarray:
        h, w = dist.shape
        p = np.round(img_pts).astype(int)
        p[:, 0] = np.clip(p[:, 0], 0, w - 1)
        p[:, 1] = np.clip(p[:, 1], 0, h - 1)
        ok = dist[p[:, 1], p[:, 0]] <= radius
        return nearest[p[ok, 1], p[ok, 0]]

    def refine(self, line_mask: LineMask, H_img2pitch: np.ndarray, image_size: tuple[int, int]) -> Refinement | None:
        mask = line_mask.unpack()
        if mask.sum() < self.min_matches:
            return None
        s = line_mask.scale
        S = np.diag([s, s, 1.0])
        try:
            H = np.linalg.inv(S @ np.linalg.inv(H_img2pitch))  # work-image -> pitch
        except np.linalg.LinAlgError:
            return None
        h, w = mask.shape
        H0 = H.copy()
        matches_pitch = matches_img = None
        dist, nearest = self._nearest_line_lookup(mask)
        for radius in self.schedule:
            try:
                proj = project_points(np.linalg.inv(H), MODEL_PTS)
            except np.linalg.LinAlgError:
                return None
            vis = np.isfinite(proj).all(1) & (proj[:, 0] >= 0) & (proj[:, 1] >= 0) & (proj[:, 0] < w) & (proj[:, 1] < h)
            if vis.sum() < self.min_matches:
                return None
            img_hits = self._match(dist, nearest, proj[vis], radius)
            if len(img_hits) < self.min_matches:
                return None
            # ICP correspondence: detected line pixel -> closest point on the pitch-line model
            hits = np.unique(img_hits, axis=0).astype(np.float64)
            if len(hits) > self.max_hits:  # deterministic subsample keeps ICP fast
                hits = hits[np.linspace(0, len(hits) - 1, self.max_hits).astype(int)]
            hits_pitch = project_points(H, hits)
            ok = np.isfinite(hits_pitch).all(1)
            hits, hits_pitch = hits[ok], hits_pitch[ok]
            if len(hits) < self.min_matches:
                return None
            pitch_pts, line_ids, dd = _closest_model_points(hits_pitch)
            keep = np.isfinite(dd)
            hits, pitch_pts, line_ids = hits[keep], pitch_pts[keep], line_ids[keep]
            if len(hits) < self.min_matches:
                return None
            # looser inlier threshold while the search radius is wide
            Hn, inl = cv2.findHomography(hits, pitch_pts, cv2.RANSAC, 0.6 if radius <= 6 else 1.5)
            if Hn is None:
                return None
            inl = inl.ravel().astype(bool)
            H = Hn
            matches_pitch, matches_img, line_ids = pitch_pts[inl], hits[inl], line_ids[inl]

        if matches_pitch is None or len(matches_pitch) < self.min_matches:
            return None
        # Well-constrained? needs >= 2 distinct marking elements and a 2D spread.
        if len(np.unique(line_ids)) < 2:
            return None
        sv = np.linalg.svd(matches_pitch - matches_pitch.mean(0), compute_uv=False)
        if sv[-1] / max(sv[0], 1e-9) < 0.08:
            return None
        err = float(np.mean(np.linalg.norm(project_points(H, matches_img.astype(float)) - matches_pitch, axis=1)))
        # Must stay consistent with the prediction (guards against snapping to the wrong line).
        probe = np.array([[w * 0.25, h * 0.6], [w * 0.75, h * 0.6], [w * 0.5, h * 0.9]])
        shift = np.linalg.norm(project_points(H, probe) - project_points(H0, probe), axis=1).max()
        if not np.isfinite(shift) or shift > self.max_shift_m or err > 0.6:
            return None
        H_full = H @ S  # full-res image -> pitch
        return Refinement(H_full / H_full[2, 2], int(len(matches_pitch)), err)
