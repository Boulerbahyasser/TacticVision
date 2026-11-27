"""End-to-end pipeline test on a rendered synthetic broadcast clip with exact ground truth.

The detector is replaced by an oracle returning the rendered boxes (with noise), because
YOLO is not expected to detect the stylised synthetic players. Everything downstream is
the REAL pipeline: ByteTrack, jersey-colour teams, optical-flow camera-motion estimation,
calibration propagation and homography projection.
"""

from collections import Counter

import cv2
import numpy as np
import pytest

from app.services.synthetic import BroadcastCamera, render_frames, sim_roster, simulate_match
from app.vision.calibration.homography import fit_image_to_pitch, project_points
from app.vision.calibration.pitch_model import landmarks
from app.vision.detection.detector import Detection
from app.vision.pipeline import AnalysisPipeline, ManualAnchor, PipelineOptions

SECONDS = 4.0
FPS = 25.0


class OracleDetector:
    name = "oracle (test)"

    def __init__(self, per_frame):
        self.per_frame = per_frame
        self.k = 0
        self.rng = np.random.default_rng(1)

    def detect(self, frame):
        boxes, ball = self.per_frame[self.k]
        self.k += 1
        out = [Detection(tuple(np.array(b) + self.rng.normal(0, 0.7, 4)), 0.9, "player") for b in boxes.values()]
        if ball is not None:
            out.append(Detection(ball, 0.6, "ball"))
        return out


@pytest.fixture(scope="module")
def synthetic_clip(tmp_path_factory):
    sim = simulate_match(SECONDS, FPS, seed=11)
    path = tmp_path_factory.mktemp("clip") / "clip.mp4"
    cam = BroadcastCamera()
    vw = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (cam.width, cam.height))
    per_frame, Hs = [], []
    for rf in render_frames(sim, cam):
        vw.write(rf.image)
        per_frame.append((rf.boxes, rf.ball_box))
        Hs.append(rf.H_pitch_to_img)
    vw.release()
    return path, sim, per_frame, Hs


def test_pipeline_recovers_positions_teams_and_ids(synthetic_clip):
    path, sim, per_frame, Hs = synthetic_clip
    # "Manual" calibration at t=0: click 6 visible landmarks (exact pixel locations).
    lm = landmarks()
    names = ["center_spot", "circle_top", "circle_bottom", "half_top", "circle_left", "circle_right"]
    pitch = np.array([lm[n] for n in names])
    img = project_points(Hs[0], pitch)
    fit = fit_image_to_pitch(img, pitch)

    pipe = AnalysisPipeline(detector=OracleDetector(per_frame))
    data, tracking = pipe.run(str(path), "synthetic", [ManualAnchor(0.0, fit)], PipelineOptions(start=0, end=SECONDS, stride=1))

    assert len(data.frames) == len(sim)
    calibrated = sum(f.calibration_valid for f in data.frames)
    assert calibrated / len(data.frames) > 0.95, "camera-motion propagation lost calibration"

    # Position accuracy: compare each projected player with the nearest ground-truth player.
    errors = []
    for f, s in zip(data.frames, sim):
        truth = np.array(list(s.players.values()))
        for p in f.players:
            if p.pitch_position is None:
                continue
            d = np.linalg.norm(truth - [p.pitch_position.x, p.pitch_position.y], axis=1).min()
            errors.append(d)
    errors = np.array(errors)
    assert len(errors) > 200
    assert np.median(errors) < 0.4, f"median error {np.median(errors):.2f} m"
    assert np.percentile(errors, 90) < 1.0, f"p90 error {np.percentile(errors, 90):.2f} m"

    # Team classification: tracks of the same true team share a label (up to A/B naming).
    roster = sim_roster()
    truth_of_track: dict[int, Counter] = {}
    for f, s in zip(data.frames, sim):
        truth_pts = {tid: np.array(xy) for tid, xy in s.players.items()}
        for p in f.players:
            if p.pitch_position is None:
                continue
            nearest = min(truth_pts, key=lambda t: np.linalg.norm(truth_pts[t] - [p.pitch_position.x, p.pitch_position.y]))
            truth_of_track.setdefault(p.track_id, Counter())[nearest] += 1
    label_votes: dict[str, Counter] = {"A": Counter(), "B": Counter()}
    for t in data.tracks:
        true_tid = truth_of_track.get(t.track_id, Counter()).most_common(1)
        if not true_tid:
            continue
        true_team, role = roster[true_tid[0][0]]
        if true_team in ("A", "B") and role == "player":
            label_votes[true_team][t.team] += 1
    a_label = label_votes["A"].most_common(1)[0][0]
    b_label = label_votes["B"].most_common(1)[0][0]
    assert {a_label, b_label} == {"A", "B"}
    agree = label_votes["A"][a_label] + label_votes["B"][b_label]
    total = sum(label_votes["A"].values()) + sum(label_votes["B"].values())
    assert agree / total > 0.9

    # ID stability: each true player should map to few track IDs over the clip.
    ids_per_truth: dict[int, set] = {}
    for tid, votes in truth_of_track.items():
        ids_per_truth.setdefault(votes.most_common(1)[0][0], set()).add(tid)
    assert np.mean([len(v) for v in ids_per_truth.values()]) < 1.5

    assert tracking["frames"][0]["homography"] is not None
    assert data.summary.frames_calibrated == calibrated


def test_without_calibration_no_positions_are_fabricated(synthetic_clip):
    path, sim, per_frame, _ = synthetic_clip
    pipe = AnalysisPipeline(detector=OracleDetector(per_frame))
    data, _ = pipe.run(str(path), "synthetic", [], PipelineOptions(start=0, end=1.0, stride=1))
    assert all(not f.calibration_valid for f in data.frames)
    assert all(p.pitch_position is None for f in data.frames for p in f.players)
    assert any("No frame is calibrated" in n for n in data.summary.notes)


def test_line_refinement_corrects_a_drifted_homography():
    from app.vision.calibration.line_refinement import LineRefiner, detect_line_mask

    sim = simulate_match(0.2, FPS, seed=3)
    rf = next(render_frames(sim, BroadcastCamera()))
    H_true = np.linalg.inv(rf.H_pitch_to_img)
    # simulate accumulated drift: ~1.5 m shift + small rotation of the image->pitch mapping
    c, s = np.cos(0.01), np.sin(0.01)
    drift = np.array([[c, -s, 1.5], [s, c, -0.8], [0, 0, 1]])
    H_drift = drift @ H_true
    boxes = np.array(list(rf.boxes.values()))
    r = LineRefiner().refine(detect_line_mask(rf.image, boxes), H_drift, (1280, 720))
    assert r is not None
    probe = np.array([[640.0, 450.0], [300.0, 600.0], [1000.0, 350.0]])
    before = np.linalg.norm(project_points(H_drift, probe) - project_points(H_true, probe), axis=1).max()
    after = np.linalg.norm(project_points(r.H, probe) - project_points(H_true, probe), axis=1).max()
    assert before > 1.0
    assert after < 0.4
