"""Fill short detection gaps so players and the ball do not blink on the 2D pitch.

A detector misses a player or the ball for a few frames all the time (occlusion, motion
blur, a small ball). Without filling, the dot disappears and reappears. For gaps of at
most `max_gap` frames, this inserts a linearly interpolated observation between the two
real ones, flagged `observed=False` so the viewer can draw it differently and nothing
downstream mistakes it for a detection.

Pitch positions are only interpolated when both ends have one and every frame in the gap
is calibrated; we never invent a position on a frame the camera calibration rejected.
"""

from __future__ import annotations

from math import hypot
from typing import Optional, Sequence

from ..models.tactical import BallObservation, FrameData, PitchPosition, PlayerObservation


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _lerp_tuple(a: Optional[Sequence[float]], b: Optional[Sequence[float]], t: float) -> Optional[tuple[float, ...]]:
    if a is None or b is None:
        return None
    return tuple(round(_lerp(x, y, t), 1) for x, y in zip(a, b))


def _lerp_pitch(a: Optional[PitchPosition], b: Optional[PitchPosition], t: float, calibrated: bool) -> Optional[PitchPosition]:
    if not calibrated or a is None or b is None:
        return None
    return PitchPosition(x=round(_lerp(a.x, b.x, t), 2), y=round(_lerp(a.y, b.y, t), 2))


def _gaps(present: list[int], max_gap: int) -> list[tuple[int, int]]:
    """Pairs (i, j) of consecutive frame positions with 1..max_gap missing frames between."""
    return [(i, j) for i, j in zip(present, present[1:]) if 1 < j - i <= max_gap + 1]


def _span_calibrated(frames: list[FrameData], i: int, j: int) -> bool:
    return all(frames[k].calibration_valid for k in range(i, j + 1))


def fill_player_gaps(frames: list[FrameData], max_gap: int) -> int:
    """Insert interpolated observations for short per-track gaps. Returns how many were added."""
    if max_gap < 1:
        return 0
    by_track: dict[int, list[int]] = {}
    for k, f in enumerate(frames):
        for p in f.players:
            by_track.setdefault(p.track_id, []).append(k)

    added = 0
    for tid, present in by_track.items():
        for i, j in _gaps(present, max_gap):
            a = next(p for p in frames[i].players if p.track_id == tid)
            b = next(p for p in frames[j].players if p.track_id == tid)
            calibrated = _span_calibrated(frames, i, j)
            for k in range(i + 1, j):
                t = (k - i) / (j - i)
                frames[k].players.append(
                    PlayerObservation(
                        track_id=tid,
                        team=a.team,
                        role=a.role,
                        bbox=_lerp_tuple(a.bbox, b.bbox, t),  # type: ignore[arg-type]
                        foot_point=_lerp_tuple(a.foot_point, b.foot_point, t),  # type: ignore[arg-type]
                        pitch_position=_lerp_pitch(a.pitch_position, b.pitch_position, t, calibrated),
                        confidence=0.0,
                        observed=False,
                    )
                )
                added += 1
    return added


def fill_ball_gaps(frames: list[FrameData], max_gap: int) -> int:
    """Same as players, for the single ball. Returns how many frames were filled."""
    if max_gap < 1:
        return 0
    present = [k for k, f in enumerate(frames) if f.ball is not None]
    added = 0
    for i, j in _gaps(present, max_gap):
        a, b = frames[i].ball, frames[j].ball
        assert a is not None and b is not None
        if a.pitch_position and b.pitch_position:
            dx = a.pitch_position.x - b.pitch_position.x
            dy = a.pitch_position.y - b.pitch_position.y
            if hypot(dx, dy) > 1 + 38 * (frames[j].timestamp - frames[i].timestamp):
                continue
        calibrated = _span_calibrated(frames, i, j)
        for k in range(i + 1, j):
            t = (k - i) / (j - i)
            frames[k].ball = BallObservation(
                bbox=_lerp_tuple(a.bbox, b.bbox, t),  # type: ignore[arg-type]
                pitch_position=_lerp_pitch(a.pitch_position, b.pitch_position, t, calibrated),
                confidence=0.0,
                observed=False,
            )
            added += 1
    return added
