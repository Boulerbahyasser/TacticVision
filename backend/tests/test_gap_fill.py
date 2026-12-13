from app.models.tactical import BallObservation, FrameData, PitchPosition, PlayerObservation
from app.vision.gap_fill import fill_ball_gaps, fill_player_gaps


def _frame(k: int, calibrated: bool = True) -> FrameData:
    return FrameData(frame_index=k, timestamp=k * 0.1, calibration_valid=calibrated, players=[])


def _player(x: float) -> PlayerObservation:
    return PlayerObservation(track_id=7, team="A", bbox=(x, 0, x + 10, 20), foot_point=(x + 5, 20), pitch_position=PitchPosition(x=x, y=30))


def test_short_player_gap_is_bridged_and_flagged():
    frames = [_frame(k) for k in range(4)]
    frames[0].players.append(_player(10))
    frames[3].players.append(_player(40))

    assert fill_player_gaps(frames, max_gap=2) == 2
    mid = frames[1].players[0]
    assert mid.observed is False and mid.team == "A"
    assert mid.pitch_position is not None and abs(mid.pitch_position.x - 20) < 1e-6
    assert frames[0].players[0].observed is True


def test_long_gap_is_left_empty():
    frames = [_frame(k) for k in range(6)]
    frames[0].players.append(_player(10))
    frames[5].players.append(_player(40))
    assert fill_player_gaps(frames, max_gap=2) == 0
    assert all(not f.players for f in frames[1:5])


def test_no_pitch_position_invented_on_uncalibrated_frames():
    frames = [_frame(0), _frame(1, calibrated=False), _frame(2)]
    frames[0].players.append(_player(10))
    frames[2].players.append(_player(30))
    fill_player_gaps(frames, max_gap=3)
    filled = frames[1].players[0]
    assert filled.pitch_position is None and filled.bbox is not None


def test_ball_gap_is_bridged():
    frames = [_frame(k) for k in range(3)]
    frames[0].ball = BallObservation(bbox=(0, 0, 4, 4), pitch_position=PitchPosition(x=50, y=30))
    frames[2].ball = BallObservation(bbox=(8, 0, 12, 4), pitch_position=PitchPosition(x=54, y=30))
    assert fill_ball_gaps(frames, max_gap=1) == 1
    assert frames[1].ball is not None and frames[1].ball.observed is False
    assert frames[1].ball.pitch_position is not None and abs(frames[1].ball.pitch_position.x - 52) < 1e-6


def test_ball_cannot_teleport_between_detections():
    frames = [_frame(k) for k in range(3)]
    frames[0].ball = BallObservation(pitch_position=PitchPosition(x=10, y=34))
    frames[2].ball = BallObservation(pitch_position=PitchPosition(x=80, y=34))
    assert fill_ball_gaps(frames, max_gap=1) == 0
    assert frames[1].ball is None
