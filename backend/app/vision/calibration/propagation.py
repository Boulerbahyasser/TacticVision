"""Propagate image->pitch calibrations from anchor frames through estimated camera motion.

Given anchor homographies (manual clicks or a keypoint model) on a few frames and the
frame-to-frame camera motion, every other frame gets H_k by chaining motions from the
NEAREST anchor. Propagation stops — and frames are marked uncalibrated — whenever:
  * camera motion could not be estimated (scene cut, replay, heavy occlusion),
  * the chained homography becomes implausible,
  * the frame is too far (in time) from any absolute fix (drift budget).

An optional `refine(k, H)` callback (pitch-line alignment) can correct the predicted
homography on each frame; a successful refinement is an absolute fix and resets the
drift budget.
We never fabricate a calibration for those frames.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Literal, Optional

import numpy as np

from .homography import CalibrationError, validate_homography

Source = Literal["manual", "propagated", "keypoint_model", "synthetic", "none"]


@dataclass
class Anchor:
    H: np.ndarray
    error_m: float | None
    source: Source = "manual"


@dataclass
class FrameCalibration:
    H: Optional[np.ndarray]
    valid: bool
    source: Source
    error_m: Optional[float]
    steps_from_anchor: Optional[int]  # steps since the last absolute fix (anchor or line refinement)
    refined: bool = False


RefineFn = Callable[[int, np.ndarray], Optional[tuple[np.ndarray, float]]]


def propagate_calibration(
    motions: list[np.ndarray | None],
    anchors: dict[int, Anchor],
    max_steps: int,
    image_size: tuple[int, int] | None = None,
    refine: RefineFn | None = None,
) -> list[FrameCalibration]:
    """
    motions[k] maps image k -> image k-1 (None if unknown); motions[0] is ignored.
    anchors maps frame position (0..n-1) -> Anchor.
    """
    n = len(motions)
    best: list[FrameCalibration] = [FrameCalibration(None, False, "none", None, None) for _ in range(n)]
    refine_cache: dict[tuple[int, int], tuple[np.ndarray, float] | None] = {}

    def offer(k: int, H: np.ndarray, since_fix: int, anchor: Anchor, err: float | None, refined: bool, is_anchor: bool) -> bool:
        if image_size is not None and not is_anchor:
            try:
                validate_homography(H, image_size)
            except CalibrationError:
                return False
        cur = best[k]
        if cur.steps_from_anchor is None or since_fix < cur.steps_from_anchor:
            best[k] = FrameCalibration(H / H[2, 2], True, anchor.source if is_anchor else "propagated", err, since_fix, refined)
        return True

    def step(k: int, H: np.ndarray, since_fix: int, err: float | None, anchor_id: int) -> tuple[np.ndarray, int, float | None, bool]:
        if refine is None:
            return H, since_fix, err, False
        key = (anchor_id, k)
        if key not in refine_cache:
            refine_cache[key] = refine(k, H)
        r = refine_cache[key]
        if r is None:
            return H, since_fix, err, False
        return r[0], 0, r[1], True

    for a_idx, anchor in anchors.items():
        if not (0 <= a_idx < n):
            continue
        offer(a_idx, anchor.H, 0, anchor, anchor.error_m, False, True)
        for direction in (1, -1):
            H = anchor.H.copy()
            since_fix = 0
            err = anchor.error_m
            k = a_idx
            while True:
                nk = k + direction
                if not (0 <= nk < n):
                    break
                # forward: H_nk = H_k @ M_nk ; backward: H_nk = H_k @ inv(M_k)
                M = motions[nk] if direction == 1 else motions[k]
                if M is None:
                    break
                try:
                    H = H @ (M if direction == 1 else np.linalg.inv(M))
                except np.linalg.LinAlgError:
                    break
                since_fix += 1
                H, since_fix, err, refined = step(nk, H, since_fix, err, a_idx * 2 + (direction > 0))
                if since_fix > max_steps:
                    break
                if not offer(nk, H, since_fix, anchor, err, refined, False):
                    break
                k = nk
    return best
