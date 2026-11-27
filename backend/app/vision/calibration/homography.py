"""Homography estimation and validation between the image plane and the pitch plane."""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

from .pitch_model import PITCH_LENGTH, PITCH_WIDTH


@dataclass
class HomographyFit:
    H: np.ndarray  # 3x3, image px -> pitch metres
    reprojection_error_m: float  # mean error over inliers, metres
    inliers: int
    total: int


class CalibrationError(ValueError):
    """Raised when correspondences cannot produce a trustworthy homography."""


def project_points(H: np.ndarray, pts: np.ndarray) -> np.ndarray:
    """Apply a homography to an (N, 2) array. Points mapping to infinity become NaN."""
    pts = np.asarray(pts, dtype=np.float64).reshape(-1, 2)
    if len(pts) == 0:
        return pts
    homo = np.hstack([pts, np.ones((len(pts), 1))]) @ H.T
    w = homo[:, 2:3]
    out = np.full((len(pts), 2), np.nan)
    ok = np.abs(w[:, 0]) > 1e-12
    out[ok] = homo[ok, :2] / w[ok]
    return out


def _collinear(pts: np.ndarray, tol: float) -> bool:
    centered = pts - pts.mean(axis=0)
    s = np.linalg.svd(centered, compute_uv=False)
    return s[-1] < tol * max(s[0], 1e-9)


def fit_image_to_pitch(image_pts: np.ndarray, pitch_pts: np.ndarray, max_error_m: float = 2.5) -> HomographyFit:
    """Fit H (image -> pitch) from >= 4 correspondences.

    Uses RANSAC when more than 4 points are given so that a single mis-click does not
    corrupt the calibration. Raises CalibrationError when the result is not trustworthy.
    """
    img = np.asarray(image_pts, np.float64).reshape(-1, 2)
    pit = np.asarray(pitch_pts, np.float64).reshape(-1, 2)
    if len(img) != len(pit) or len(img) < 4:
        raise CalibrationError("At least 4 point correspondences are required.")
    if _collinear(img, 0.02) or _collinear(pit, 0.02):
        raise CalibrationError("Calibration points are (nearly) collinear; spread them across the pitch.")
    method = cv2.RANSAC if len(img) > 4 else 0
    H, mask = cv2.findHomography(img, pit, method, 1.5)
    if H is None or not np.all(np.isfinite(H)):
        raise CalibrationError("Could not estimate a homography from these points.")
    mask = mask.ravel().astype(bool) if mask is not None else np.ones(len(img), bool)
    proj = project_points(H, img)
    err = np.linalg.norm(proj - pit, axis=1)
    inl = mask & np.isfinite(err)
    if inl.sum() < 4:
        raise CalibrationError("Too few consistent points after outlier rejection.")
    mean_err = float(np.mean(err[inl]))
    if mean_err > max_error_m:
        raise CalibrationError(f"Calibration points are inconsistent (mean error {mean_err:.1f} m). Check the point placement.")
    validate_homography(H)
    return HomographyFit(H=H / H[2, 2], reprojection_error_m=mean_err, inliers=int(inl.sum()), total=len(img))


def validate_homography(H: np.ndarray, image_size: tuple[int, int] | None = None) -> None:
    """Sanity checks for an image->pitch homography; raises CalibrationError if implausible."""
    if not np.all(np.isfinite(H)) or abs(np.linalg.det(H)) < 1e-12:
        raise CalibrationError("Degenerate homography.")
    if image_size is not None:
        w, h = image_size
        # Bottom half of the image should map to a bounded, plausible area near the pitch.
        probe = np.array([[0, h * 0.6], [w, h * 0.6], [0, h - 1], [w, h - 1], [w / 2, h * 0.8]], float)
        p = project_points(H, probe)
        w_sign = np.sign(np.hstack([probe, np.ones((len(probe), 1))]) @ H[2])
        if not np.all(np.isfinite(p)) or not (np.all(w_sign > 0) or np.all(w_sign < 0)):
            raise CalibrationError("Pitch plane projects behind the camera.")
        if np.any(np.abs(p[:, 0] - PITCH_LENGTH / 2) > PITCH_LENGTH * 1.5) or np.any(np.abs(p[:, 1] - PITCH_WIDTH / 2) > PITCH_WIDTH * 2.0):
            raise CalibrationError("Calibration maps the visible image far outside the pitch.")

