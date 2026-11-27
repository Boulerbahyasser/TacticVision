"""Frame-to-frame camera motion estimation.

Broadcast cameras mostly pan, tilt and zoom around a fixed position, so consecutive frames
are related by a planar homography. We estimate it from sparse optical flow on static
scene structure (pitch lines, advertising boards, stands), masking out detected people
because they move independently of the camera.
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np


@dataclass
class MotionEstimate:
    M: np.ndarray | None  # 3x3, maps CURRENT image px -> PREVIOUS image px (full resolution)
    inliers: int
    tracked: int
    valid: bool
    reason: str | None = None


class CameraMotionEstimator:
    def __init__(
        self,
        work_width: int = 640,
        max_corners: int = 600,
        min_inliers: int = 30,
        min_inlier_ratio: float = 0.45,
        person_margin: float = 0.15,
    ) -> None:
        self.work_width = work_width
        self.max_corners = max_corners
        self.min_inliers = min_inliers
        self.min_inlier_ratio = min_inlier_ratio
        self.person_margin = person_margin
        self._prev_gray: np.ndarray | None = None
        self._prev_mask: np.ndarray | None = None
        self._scale = 1.0

    def reset(self) -> None:
        self._prev_gray = None
        self._prev_mask = None

    def _prepare(self, frame: np.ndarray, boxes: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        h, w = frame.shape[:2]
        self._scale = self.work_width / w if w > self.work_width else 1.0
        small = cv2.resize(frame, None, fx=self._scale, fy=self._scale, interpolation=cv2.INTER_AREA) if self._scale != 1.0 else frame
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        mask = np.full(gray.shape, 255, np.uint8)
        for x1, y1, x2, y2 in np.asarray(boxes, float).reshape(-1, 4) * self._scale:
            mx, my = (x2 - x1) * self.person_margin, (y2 - y1) * self.person_margin
            cv2.rectangle(mask, (int(x1 - mx), int(y1 - my)), (int(x2 + mx), int(y2 + my)), 0, -1)
        return gray, mask

    def update(self, frame: np.ndarray, person_boxes: np.ndarray) -> MotionEstimate:
        """Feed the next analysed frame. Returns motion relative to the previous one."""
        gray, mask = self._prepare(frame, person_boxes)
        prev, prev_mask = self._prev_gray, self._prev_mask
        self._prev_gray, self._prev_mask = gray, mask
        if prev is None:
            return MotionEstimate(None, 0, 0, False, "first frame")

        pts_prev = cv2.goodFeaturesToTrack(prev, maxCorners=self.max_corners, qualityLevel=0.01, minDistance=8, mask=prev_mask, blockSize=7)
        if pts_prev is None or len(pts_prev) < self.min_inliers:
            return MotionEstimate(None, 0, 0 if pts_prev is None else len(pts_prev), False, "not enough static texture")

        pts_cur, st, _ = cv2.calcOpticalFlowPyrLK(prev, gray, pts_prev, None, winSize=(21, 21), maxLevel=3)
        # forward-backward check removes unreliable flow vectors
        pts_back, st_b, _ = cv2.calcOpticalFlowPyrLK(gray, prev, pts_cur, None, winSize=(21, 21), maxLevel=3)
        fb = np.linalg.norm(pts_prev - pts_back, axis=2).ravel()
        good = (st.ravel() == 1) & (st_b.ravel() == 1) & (fb < 1.0)
        # Points that land on a person in the current frame are unreliable too.
        cur = pts_cur.reshape(-1, 2)
        inside = (cur[:, 0] >= 0) & (cur[:, 1] >= 0) & (cur[:, 0] < gray.shape[1]) & (cur[:, 1] < gray.shape[0])
        good &= inside
        good_idx = np.flatnonzero(good)
        if len(good_idx):
            ci = cur[good_idx].astype(int)
            good[good_idx] = mask[ci[:, 1], ci[:, 0]] > 0
        n = int(good.sum())
        if n < self.min_inliers:
            return MotionEstimate(None, 0, n, False, "optical flow lost")

        src = cur[good]  # current
        dst = pts_prev.reshape(-1, 2)[good]  # previous
        M_small, inl = cv2.findHomography(src, dst, cv2.RANSAC, 2.0)
        if M_small is None:
            return MotionEstimate(None, 0, n, False, "homography failed")
        inliers = int(inl.sum())
        if inliers < self.min_inliers or inliers / n < self.min_inlier_ratio:
            return MotionEstimate(None, inliers, n, False, "inconsistent motion (cut or heavy occlusion?)")

        # Lift to full resolution: M_full = S^-1 · M_small · S
        S = np.diag([self._scale, self._scale, 1.0])
        M = np.linalg.inv(S) @ M_small @ S
        M /= M[2, 2]
        # Reject absurd zooms/rotations between two consecutive analysed frames (likely a scene cut).
        scale = np.sqrt(abs(np.linalg.det(M[:2, :2])))
        if not (0.8 < scale < 1.25):
            return MotionEstimate(None, inliers, n, False, "abrupt zoom (scene cut?)")
        return MotionEstimate(M, inliers, n, True)
