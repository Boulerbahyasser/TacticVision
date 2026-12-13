import numpy as np

from app.vision.detection.detector import Detection
from app.vision.tracking.tracker import BallTracker


def ball(x, y=34, confidence=0.1):
    return Detection((x - 1, y - 2, x + 1, y), confidence, "ball")


def select(rows, people=(), calibrated=True):
    n = len(rows)
    return BallTracker().select(
        rows, [i / 6 for i in range(n)], [np.eye(3) if calibrated else None] * n,
        (105, 68), [list(people)] * n,
    )


def test_moving_ball_beats_stronger_fixed_mark():
    moving = [ball(10 + 3 * i, confidence=0.06) for i in range(10)]
    assert select([[ball(82, confidence=0.55), b] for b in moving]) == moving


def test_fixed_screen_control_without_calibration():
    assert select([[ball(20, 64, 0.7)]] * 10, calibrated=False) == [None] * 10


def test_stationary_ball_next_to_player_survives():
    placed = ball(94, confidence=0.4)
    assert select([[placed]] * 10, [(93, 34)]) == [placed] * 10


def test_distant_weak_proposals_cannot_confirm_each_other():
    assert select([[ball(5)], [ball(50)], [ball(95)]]) == [None] * 3


def test_strong_single_detection_and_invalid_projection():
    assert select([[ball(160, confidence=0.99), ball(40, confidence=0.8)]]) == [ball(40, confidence=0.8)]
