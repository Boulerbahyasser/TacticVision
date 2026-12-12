"""Automatic calibration (pitch-keypoint model) next to the manual one.

Rules tested:
  * the manual calibration stays authoritative; the model only fills frames it does not reach;
  * without a manual anchor, the model calibrates the clip on its own;
  * a missing / broken model never breaks the analysis;
  * the keypoint map is a correct, mirror-symmetric pitch template.
"""

import json
from pathlib import Path

import numpy as np

from dataclasses import replace

from app.core.config import get_settings
from app.services.analysis import get_keypoint_calibrator, keypoint_model_configured
from app.vision.calibration.homography import HomographyFit, fit_image_to_pitch, project_points
from app.vision.calibration.pitch_model import PITCH_LENGTH, PITCH_WIDTH, in_pitch, landmarks
from app.vision.calibration.propagation import FrameCalibration, fill_gaps
from app.vision.pipeline import AnalysisPipeline, ManualAnchor, PipelineOptions
from tests.test_pipeline_synthetic import FPS, SECONDS, OracleDetector, synthetic_clip  # noqa: F401  (fixture)

EVERY = PipelineOptions(start=0, end=1).keypoint_every_n  # the model runs on every EVERY-th frame
MAP = Path(__file__).resolve().parents[1] / "app/vision/calibration/keypoint_maps/soccana29.json"


# ------------------------------------------------------------------ merge rule
def _fc(valid: bool, source: str) -> FrameCalibration:
    return FrameCalibration(np.eye(3) if valid else None, valid, source, 0.1 if valid else None, 0 if valid else None)  # type: ignore[arg-type]


def test_model_only_fills_frames_the_manual_calibration_misses():
    manual = [_fc(True, "manual"), _fc(True, "propagated"), _fc(False, "none"), _fc(False, "none")]
    model = [_fc(True, "keypoint_model"), _fc(True, "propagated"), _fc(True, "keypoint_model"), _fc(False, "none")]
    merged, filled = fill_gaps(manual, model)
    assert merged[0] is manual[0] and merged[1] is manual[1]  # manual kept even where the model also has one
    assert merged[2] is model[2]  # gap filled by the model
    assert not merged[3].valid  # nobody has it → stays uncalibrated, never guessed
    assert filled == 1


# ------------------------------------------------------------------ pipeline
class FakeKeypointModel:
    """Stands in for the YOLO keypoint model: returns a fixed homography per call."""

    def __init__(self, fits):
        self.fits = fits
        self.calls = 0

    def calibrate(self, frame):
        fit = self.fits(self.calls)
        self.calls += 1
        return fit


def _truth_fit(Hs, k):
    H = np.linalg.inv(Hs[k])
    return HomographyFit(H / H[2, 2], 0.2, 8, 8)


def _manual_fit(Hs):
    lm = landmarks()
    names = ["center_spot", "circle_top", "circle_bottom", "half_top", "circle_left", "circle_right"]
    pitch = np.array([lm[n] for n in names])
    return fit_image_to_pitch(project_points(Hs[0], pitch), pitch)


def test_manual_calibration_wins_over_the_model(synthetic_clip):  # noqa: F811
    path, sim, per_frame, Hs = synthetic_clip
    # A deliberately WRONG model: everything shifted 8 m. If it were used, positions would be off.
    shift = np.array([[1, 0, 8.0], [0, 1, 0], [0, 0, 1]])
    wrong = FakeKeypointModel(lambda i: HomographyFit(shift @ np.linalg.inv(Hs[min(i * EVERY, len(Hs) - 1)]), 0.2, 8, 8))
    pipe = AnalysisPipeline(detector=OracleDetector(per_frame), keypoint_calibrator=wrong)
    data, _ = pipe.run(str(path), "synthetic", [ManualAnchor(0.0, _manual_fit(Hs))], PipelineOptions(start=0, end=SECONDS))

    assert wrong.calls > 0  # the model did run
    n = len(data.frames)
    assert data.pipeline["frames_calibrated_from_manual"] >= 0.95 * n
    assert data.frames[0].calibration_source == "manual"
    errors = []
    for f, s in zip(data.frames, sim):
        truth = np.array(list(s.players.values()))
        for p in f.players:
            if p.pitch_position is not None:
                errors.append(np.linalg.norm(truth - [p.pitch_position.x, p.pitch_position.y], axis=1).min())
    assert np.median(errors) < 1.0, "positions come from the wrong (model) calibration"


def test_model_calibrates_the_clip_without_manual_anchor(synthetic_clip):  # noqa: F811
    path, _sim, per_frame, Hs = synthetic_clip
    model = FakeKeypointModel(lambda i: _truth_fit(Hs, min(i * EVERY, len(Hs) - 1)))
    pipe = AnalysisPipeline(detector=OracleDetector(per_frame), keypoint_calibrator=model)
    data, _ = pipe.run(str(path), "synthetic", [], PipelineOptions(start=0, end=SECONDS))

    n = len(data.frames)
    assert data.pipeline["manual_anchors"] == 0
    assert data.pipeline["frames_calibrated_from_model"] >= 0.95 * n
    assert sum(f.calibration_valid for f in data.frames) >= 0.95 * n
    assert any(f.calibration_source == "keypoint_model" for f in data.frames)


def _position_errors(data, sim):
    errors = []
    for f, s in zip(data.frames, sim):
        truth = np.array(list(s.players.values()))
        for p in f.players:
            if p.pitch_position is not None:
                errors.append(np.linalg.norm(truth - [p.pitch_position.x, p.pitch_position.y], axis=1).min())
    return np.array(errors)


def test_wrong_model_anchors_are_dropped_by_the_consistency_check(synthetic_clip):  # noqa: F811
    """Every 3rd model fit is badly wrong (8 m shift, like swapped landmarks): the others outvote it."""
    path, sim, per_frame, Hs = synthetic_clip
    shift = np.array([[1, 0, 8.0], [0, 1, 0], [0, 0, 1]])

    def fit(i):
        good = _truth_fit(Hs, min(i * EVERY, len(Hs) - 1))
        return HomographyFit(shift @ good.H, 0.2, 8, 8) if i % 3 == 1 else good

    pipe = AnalysisPipeline(detector=OracleDetector(per_frame), keypoint_calibrator=FakeKeypointModel(fit))
    data, _ = pipe.run(str(path), "synthetic", [], PipelineOptions(start=0, end=SECONDS))

    assert data.pipeline["model_anchors_kept"] < data.pipeline["model_anchors"]  # the wrong ones were rejected
    assert sum(f.calibration_valid for f in data.frames) >= 0.95 * len(data.frames)
    assert np.median(_position_errors(data, sim)) < 1.0


def test_a_single_unconfirmed_model_anchor_is_not_trusted(synthetic_clip):  # noqa: F811
    path, _sim, per_frame, Hs = synthetic_clip
    once = FakeKeypointModel(lambda i: _truth_fit(Hs, 0) if i == 0 else None)
    pipe = AnalysisPipeline(detector=OracleDetector(per_frame), keypoint_calibrator=once)
    data, _ = pipe.run(str(path), "synthetic", [], PipelineOptions(start=0, end=SECONDS))
    assert data.pipeline["model_anchors"] == 1 and data.pipeline["model_anchors_kept"] == 0
    assert not any(f.calibration_valid for f in data.frames)  # uncalibrated rather than guessed


# ------------------------------------------------------------------ configuration
def test_missing_model_falls_back_to_manual(tmp_path):
    s = replace(get_settings(), pitch_keypoint_model=str(tmp_path / "nope.pt"), pitch_keypoint_config=str(MAP))
    assert not keypoint_model_configured(s)
    assert get_keypoint_calibrator(s) is None
    assert not keypoint_model_configured(replace(get_settings(), pitch_keypoint_model=None))


def test_broken_model_file_does_not_break_the_analysis(tmp_path):
    bad = tmp_path / "broken.pt"
    bad.write_bytes(b"not a model")
    s = replace(get_settings(), pitch_keypoint_model=str(bad), pitch_keypoint_config=str(MAP))
    assert keypoint_model_configured(s)
    assert get_keypoint_calibrator(s) is None  # logged, then manual calibration only


def test_keypoint_map_is_a_valid_symmetric_pitch_template():
    cfg = json.loads(MAP.read_text(encoding="utf-8"))
    names, pts = cfg["names"], np.array(cfg["keypoints"], float)
    assert len(names) == len(pts) == 29
    assert all(in_pitch(x, y) for x, y in pts)
    assert len({tuple(p) for p in pts}) == 29  # no duplicates
    # every *_left keypoint mirrors its *_right twin across the halfway line
    by_name = dict(zip(names, pts))
    for name, p in by_name.items():
        if "left" in name and name.replace("left", "right") in by_name and not name.startswith("center_circle"):
            q = by_name[name.replace("left", "right")]
            assert np.allclose([PITCH_LENGTH - p[0], p[1]], q), name
    # anchored on known landmarks
    lm = landmarks()
    assert np.allclose(by_name["field_center"], lm["center_spot"])
    assert np.allclose(by_name["sideline_bottom_right"], [PITCH_LENGTH, PITCH_WIDTH])
