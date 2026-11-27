import numpy as np
import pytest

from app.services.synthetic import BroadcastCamera
from app.vision.calibration.homography import CalibrationError, fit_image_to_pitch, project_points, validate_homography
from app.vision.calibration.pitch_model import landmarks
from app.vision.calibration.propagation import Anchor, propagate_calibration
from app.vision.projection.projector import foot_point, project_foot_points


def _camera_h(tx=52.5, focal=1250.0):
    cam = BroadcastCamera()
    K, R, C = cam.matrices(tx, 28.0, focal)
    return cam, K, R, C, cam.ground_homography(K, R, C)  # pitch -> image


def test_fit_recovers_ground_truth_projection():
    cam, K, R, C, Hp2i = _camera_h()
    lm = landmarks()
    names = ["center_spot", "circle_top", "half_top", "half_bottom", "circle_left", "circle_right"]
    pitch = np.array([lm[n] for n in names])
    image = project_points(Hp2i, pitch)
    fit = fit_image_to_pitch(image, pitch)
    assert fit.reprojection_error_m < 1e-3
    # arbitrary player foot points map back to the right pitch location
    truth = np.array([[40.0, 20.0], [60.0, 50.0], [52.5, 34.0]])
    feet_img = project_points(Hp2i, truth)
    back = project_foot_points(fit.H, [tuple(p) for p in feet_img])
    assert np.allclose(np.array(back), truth, atol=1e-3)


def test_foot_point_is_bottom_centre():
    assert foot_point((10, 20, 30, 80)) == (20, 80)


def test_ransac_rejects_single_misclick():
    cam, K, R, C, Hp2i = _camera_h()
    lm = landmarks()
    names = ["center_spot", "circle_top", "half_top", "half_bottom", "circle_left", "circle_right", "circle_bottom"]
    pitch = np.array([lm[n] for n in names])
    image = project_points(Hp2i, pitch)
    image[2] += [80, -40]  # wrong click
    fit = fit_image_to_pitch(image, pitch)
    assert fit.inliers == len(names) - 1
    assert fit.reprojection_error_m < 0.05


def test_collinear_points_are_rejected():
    pitch = np.array([[52.5, 0], [52.5, 20], [52.5, 40], [52.5, 68]])
    image = np.array([[100, 100], [100, 200], [100, 300], [100, 400]])
    with pytest.raises(CalibrationError):
        fit_image_to_pitch(image, pitch)


def test_inconsistent_points_are_rejected():
    pitch = np.array([[0, 0], [105, 0], [105, 68], [0, 68]], float)
    image = np.array([[100, 100], [900, 120], [200, 600], [950, 650]], float)  # crossed (mirrored) quad
    with pytest.raises(CalibrationError):
        validate_homography(fit_image_to_pitch(image, pitch, max_error_m=1e9).H, (1280, 720))


def test_off_pitch_projections_are_dropped():
    H = np.eye(3)
    out = project_foot_points(H, [(50.0, 30.0), (500.0, 30.0)])
    assert out[0] == (50.0, 30.0)
    assert out[1] is None


def test_uncalibrated_frames_give_no_positions():
    assert project_foot_points(None, [(1.0, 2.0)]) == [None]


# ---------------------------------------------------------------- propagation


def _pan_sequence(n=20):
    """Ground-truth image->pitch homographies for a panning/zooming camera."""
    Hs = []
    for k in range(n):
        *_, Hp2i = _camera_h(tx=40 + k * 0.8, focal=1200 + k * 4)
        Hs.append(np.linalg.inv(Hp2i))
    # motions[k]: img_k -> img_{k-1}  = inv(H_{k-1}) @ H_k  (image->pitch->image)
    motions = [None] + [np.linalg.inv(Hs[k - 1]) @ Hs[k] for k in range(1, n)]
    return Hs, motions


def test_propagation_reproduces_ground_truth_forward_and_backward():
    Hs, motions = _pan_sequence()
    anchor_pos = 8
    calib = propagate_calibration(motions, {anchor_pos: Anchor(Hs[anchor_pos], 0.1)}, max_steps=100, image_size=(1280, 720))
    probe = np.array([[640.0, 500.0]])
    for k, c in enumerate(calib):
        assert c.valid
        assert c.source == ("manual" if k == anchor_pos else "propagated")
        assert np.allclose(project_points(c.H, probe), project_points(Hs[k], probe), atol=1e-6)


def test_propagation_stops_at_lost_motion_and_respects_budget():
    Hs, motions = _pan_sequence()
    motions[12] = None  # e.g. a cut
    calib = propagate_calibration(motions, {5: Anchor(Hs[5], 0.1)}, max_steps=4, image_size=(1280, 720))
    valid = [k for k, c in enumerate(calib) if c.valid]
    assert valid == [1, 2, 3, 4, 5, 6, 7, 8, 9]
    assert all(c.H is None for c in calib if not c.valid)


def test_nearest_anchor_wins():
    Hs, motions = _pan_sequence()
    calib = propagate_calibration(motions, {0: Anchor(Hs[0], 0.5), 19: Anchor(Hs[19], 0.2, "keypoint_model")}, max_steps=100)
    assert calib[3].steps_from_anchor == 3
    assert calib[17].steps_from_anchor == 2
    assert calib[19].source == "keypoint_model"
