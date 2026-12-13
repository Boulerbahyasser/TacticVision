"""Video analysis pipeline.

decode → detect → track → (jersey features) → camera motion → calibration propagation
→ team classification → foot-point projection → tactical summary

Every stage is a replaceable component (see __init__), which keeps the pipeline testable
with synthetic inputs and lets better models be dropped in later.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass, field
from typing import Callable

import cv2
import numpy as np

from ..models.tactical import (
    BallObservation,
    ClipRange,
    FrameData,
    PitchPosition,
    PlayerObservation,
    TacticalData,
    VideoSize,
)
from ..services.tactics import summarize
from .calibration.camera_motion import CameraMotionEstimator
from .calibration.homography import HomographyFit
from .calibration.line_refinement import LineMask, LineRefiner, detect_line_mask
from .calibration.propagation import Anchor, consistent_anchors, fill_gaps, propagate_calibration
from .classification.team_classifier import TeamClassifier
from .gap_fill import fill_ball_gaps, fill_player_gaps
from .detection.detector import Detection, Detector
from .projection.projector import foot_point, project_foot_points
from .tracking.tracker import BallTracker, ByteTrackTracker

log = logging.getLogger(__name__)

ProgressFn = Callable[[float, str], None]


class PipelineCancelled(Exception):
    pass


@dataclass
class ManualAnchor:
    timestamp: float
    fit: HomographyFit


@dataclass
class _RawFrame:
    frame_index: int
    timestamp: float
    tracks: list
    balls: list[Detection]
    motion_valid: bool
    motion_inliers: int
    detections: int


@dataclass
class PipelineOptions:
    start: float
    end: float
    stride: int = 1
    max_propagation_seconds: float = 45.0
    keypoint_every_n: int = 5  # automatic anchors close enough together to cross-check each other
    line_refinement: bool = True
    # Short detection gaps (occlusion, blur) are bridged so dots do not blink on the 2D pitch.
    player_gap_fill_seconds: float = 0.6
    ball_gap_fill_seconds: float = 0.5
    extra_meta: dict = field(default_factory=dict)


class AnalysisPipeline:
    def __init__(
        self,
        detector: Detector,
        keypoint_calibrator=None,  # noqa: ANN001 - optional KeypointCalibrator
        motion_estimator: CameraMotionEstimator | None = None,
        team_classifier: TeamClassifier | None = None,
    ) -> None:
        self.detector = detector
        self.keypoint_calibrator = keypoint_calibrator
        self.motion = motion_estimator or CameraMotionEstimator()
        self.teams = team_classifier or TeamClassifier()

    def run(
        self,
        video_path: str,
        video_id: str,
        anchors: list[ManualAnchor],
        opts: PipelineOptions,
        progress: ProgressFn | None = None,
        cancel: threading.Event | None = None,
    ) -> tuple[TacticalData, dict]:
        progress = progress or (lambda f, s: None)
        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            raise RuntimeError("Could not open video for analysis.")
        try:
            fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
            total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
            duration = total / fps if fps else 0.0
            start_f = max(0, int(round(opts.start * fps)))
            end_f = min(total - 1, int(round(opts.end * fps))) if total > 0 else int(round(opts.end * fps))

            wanted = set(range(start_f, end_f + 1, opts.stride))
            anchor_frames: dict[int, ManualAnchor] = {}
            for a in anchors:
                fi = int(round(a.timestamp * fps))
                if start_f <= fi <= end_f:
                    wanted.add(fi)
                    anchor_frames[fi] = a
            wanted_sorted = sorted(wanted)
            if not wanted_sorted:
                raise RuntimeError("Selected clip contains no frames.")

            tracker = ByteTrackTracker(frame_rate=fps / opts.stride)
            self.motion.reset()

            raw: list[_RawFrame] = []
            motions: list[np.ndarray | None] = []
            line_masks: list[LineMask | None] = []
            model_anchors: dict[int, Anchor] = {}

            cap.set(cv2.CAP_PROP_POS_FRAMES, start_f)
            pos = int(cap.get(cv2.CAP_PROP_POS_FRAMES))
            if pos != start_f:  # inaccurate seek → decode from the beginning
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                pos = 0
            wanted_iter = iter(wanted_sorted)
            target = next(wanted_iter)
            t0 = time.time()
            n_wanted = len(wanted_sorted)
            while target is not None:
                if cancel is not None and cancel.is_set():
                    raise PipelineCancelled()
                if pos < target:
                    if not cap.grab():
                        break
                    pos += 1
                    continue
                ok, frame = cap.read()
                pos += 1
                if not ok:
                    break
                fi = target
                ts = fi / fps

                dets = self.detector.detect(frame)
                tracked = tracker.update(dets)
                balls = [d for d in dets if d.cls == "ball"]
                for t in tracked:
                    self.teams.observe(t.track_id, frame, t.bbox, t.cls)

                boxes = np.array([d.bbox for d in dets if d.cls != "ball"], float).reshape(-1, 4)
                est = self.motion.update(frame, boxes)
                motions.append(est.M if est.valid else None)
                line_masks.append(detect_line_mask(frame, boxes) if opts.line_refinement else None)

                if self.keypoint_calibrator is not None and len(raw) % max(1, opts.keypoint_every_n) == 0:
                    fit = self.keypoint_calibrator.calibrate(frame)
                    if fit is not None:
                        model_anchors[len(raw)] = Anchor(fit.H, fit.reprojection_error_m, "keypoint_model")

                raw.append(_RawFrame(fi, ts, tracked, balls, est.valid, est.inliers, len(dets)))
                done = len(raw) / n_wanted
                elapsed = time.time() - t0
                eta = elapsed / done * (1 - done) if done > 0 else 0
                progress(0.05 + 0.85 * done, f"Detecting & tracking · frame {len(raw)}/{n_wanted} · ~{eta:.0f}s left")
                target = next(wanted_iter, None)
        finally:
            cap.release()

        if not raw:
            raise RuntimeError("No frames could be decoded from the selected clip.")

        progress(0.92, "Calibrating & projecting")
        pos_of = {r.frame_index: k for k, r in enumerate(raw)}
        manual_anchors: dict[int, Anchor] = {
            pos_of[fi]: Anchor(a.fit.H, a.fit.reprojection_error_m, "manual") for fi, a in anchor_frames.items() if fi in pos_of
        }
        max_steps = max(1, int(opts.max_propagation_seconds * fps / opts.stride))
        refiner = LineRefiner()

        def refine(k: int, H: np.ndarray) -> tuple[np.ndarray, float] | None:
            lm = line_masks[k]
            if lm is None:
                return None
            r = refiner.refine(lm, H, (width, height))
            return (r.H, r.error_m) if r is not None else None

        def propagate(anchors: dict[int, Anchor]) -> list:
            return propagate_calibration(motions, anchors, max_steps=max_steps, image_size=(width, height), refine=refine if opts.line_refinement else None)

        # The user's manual calibration is authoritative; the keypoint model only fills the frames
        # it does not reach (or does everything when there is no manual anchor).
        calib = propagate(manual_anchors)
        n_from_manual = sum(1 for c in calib if c.valid)
        n_from_model = 0
        # Automatic anchors must agree with each other (through the camera motion) within ±2 s.
        trusted = consistent_anchors(motions, model_anchors, (width, height), window=max(1, int(2.0 * fps / opts.stride))) if model_anchors else {}
        if trusted and n_from_manual < len(calib):
            calib, n_from_model = fill_gaps(calib, propagate(trusted))
        n_refined = sum(1 for c in calib if c.refined)

        progress(0.95, "Classifying teams")
        assignments = self.teams.fit()

        frames: list[FrameData] = []
        tracking_frames: list[dict] = []
        selected = BallTracker().select(
            [r.balls for r in raw], [r.timestamp for r in raw],
            [c.H if c.valid else None for c in calib], (width, height),
            [[foot_point(t.bbox) for t in r.tracks] for r in raw],
        )
        for r, c, ball in zip(raw, calib, selected):
            feet = [foot_point(t.bbox) for t in r.tracks]
            pitch = project_foot_points(c.H if c.valid else None, feet)
            players = []
            for t, fp, pp in zip(r.tracks, feet, pitch):
                a = assignments.get(t.track_id)
                players.append(
                    PlayerObservation(
                        track_id=t.track_id,
                        team=a.team if a else "unknown",  # type: ignore[arg-type]
                        role=a.role if a else "unknown",  # type: ignore[arg-type]
                        bbox=tuple(round(v, 1) for v in t.bbox),  # type: ignore[arg-type]
                        foot_point=(round(fp[0], 1), round(fp[1], 1)),
                        pitch_position=PitchPosition(x=round(pp[0], 2), y=round(pp[1], 2)) if pp else None,
                        confidence=round(t.confidence, 3),
                        observed=True,
                    )
                )
            ball_obs = None
            if ball is not None:
                bp = project_foot_points(c.H if c.valid else None, [foot_point(ball.bbox)])[0]
                ball_obs = BallObservation(
                    bbox=tuple(round(v, 1) for v in ball.bbox),  # type: ignore[arg-type]
                    pitch_position=PitchPosition(x=round(bp[0], 2), y=round(bp[1], 2)) if bp else None,
                    confidence=round(ball.confidence, 3),
                )
            frames.append(
                FrameData(
                    frame_index=r.frame_index,
                    timestamp=round(r.timestamp, 4),
                    calibration_valid=c.valid,
                    calibration_source=c.source if c.valid else "none",
                    calibration_error=round(c.error_m, 3) if c.valid and c.error_m is not None else None,
                    players=players,
                    ball=ball_obs,
                )
            )
            tracking_frames.append(
                {
                    "frame_index": r.frame_index,
                    "timestamp": round(r.timestamp, 4),
                    "detections": r.detections,
                    "camera_motion_valid": r.motion_valid,
                    "camera_motion_inliers": r.motion_inliers,
                    "calibration_steps_since_fix": c.steps_from_anchor,
                    "calibration_line_refined": c.refined,
                    "homography": c.H.round(8).tolist() if c.valid and c.H is not None else None,
                    "tracks": [{"track_id": t.track_id, "bbox": [round(v, 1) for v in t.bbox], "confidence": round(t.confidence, 3), "class": t.cls} for t in r.tracks],
                    "ball": {"bbox": [round(v, 1) for v in ball.bbox], "confidence": round(ball.confidence, 3)} if ball else None,
                }
            )

        frame_interval = opts.stride / fps
        filled_players = fill_player_gaps(frames, int(round(opts.player_gap_fill_seconds / frame_interval)))
        filled_ball = fill_ball_gaps(frames, int(round(opts.ball_gap_fill_seconds / frame_interval)))
        data = TacticalData(
            video_id=video_id,
            source="analysis",
            fps=round(fps, 4),
            frame_interval=round(frame_interval, 6),
            duration=round(duration, 3),
            clip=ClipRange(start=round(raw[0].timestamp, 4), end=round(raw[-1].timestamp, 4)),
            video_size=VideoSize(width=width, height=height),
            frames=frames,
        )
        data.pipeline = {
            "detector": getattr(self.detector, "name", type(self.detector).__name__),
            "tracker": "ByteTrack (ultralytics)",
            "team_classifier": "jersey colour k-means (CIE-Lab)",
            "calibration": (
                "manual anchors first, pitch-keypoint model for the rest + optical-flow propagation + pitch-line refinement"
                if self.keypoint_calibrator
                else "manual anchors + optical-flow propagation + pitch-line refinement"
            ),
            "stride": opts.stride,
            "manual_anchors": len(manual_anchors),
            "model_anchors": len(model_anchors),
            "model_anchors_kept": len(trusted),
            "frames_calibrated_from_manual": n_from_manual,
            "frames_calibrated_from_model": n_from_model,
            "line_refined_frames": n_refined,
            "gap_filled_player_observations": filled_players,
            "gap_filled_ball_frames": filled_ball,
            **opts.extra_meta,
        }
        summarize(data, assignments_conf={tid: a.confidence for tid, a in assignments.items()})
        progress(1.0, "Done")
        return data, {"video_id": video_id, "fps": fps, "frames": tracking_frames}
