"""Standard 105 x 68 m pitch model. Mirrors frontend/src/lib/pitch.ts."""

from __future__ import annotations

import math

import numpy as np

PITCH_LENGTH = 105.0
PITCH_WIDTH = 68.0
CENTER_CIRCLE_R = 9.15
PENALTY_AREA_DEPTH = 16.5
PENALTY_AREA_WIDTH = 40.32
GOAL_AREA_DEPTH = 5.5
GOAL_AREA_WIDTH = 18.32
PENALTY_SPOT = 11.0

_cy = PITCH_WIDTH / 2


def pitch_polylines(arc_segments: int = 48) -> list[np.ndarray]:
    """Pitch markings as polylines (metres). Used for rendering and overlays."""
    L, W = PITCH_LENGTH, PITCH_WIDTH
    lines = [
        np.array([[0, 0], [L, 0], [L, W], [0, W], [0, 0]], float),
        np.array([[L / 2, 0], [L / 2, W]], float),
    ]

    def arc(cx: float, cy: float, r: float, a0: float, a1: float) -> np.ndarray:
        a = np.linspace(a0, a1, arc_segments + 1)
        return np.stack([cx + r * np.cos(a), cy + r * np.sin(a)], axis=1)

    lines.append(arc(L / 2, _cy, CENTER_CIRCLE_R, 0, 2 * math.pi))
    pa_t, pa_b = _cy - PENALTY_AREA_WIDTH / 2, _cy + PENALTY_AREA_WIDTH / 2
    ga_t, ga_b = _cy - GOAL_AREA_WIDTH / 2, _cy + GOAL_AREA_WIDTH / 2
    half = math.acos((PENALTY_AREA_DEPTH - PENALTY_SPOT) / CENTER_CIRCLE_R)
    for gx, d, base in ((0.0, 1.0, 0.0), (L, -1.0, math.pi)):
        lines.append(np.array([[gx, pa_t], [gx + d * PENALTY_AREA_DEPTH, pa_t], [gx + d * PENALTY_AREA_DEPTH, pa_b], [gx, pa_b]], float))
        lines.append(np.array([[gx, ga_t], [gx + d * GOAL_AREA_DEPTH, ga_t], [gx + d * GOAL_AREA_DEPTH, ga_b], [gx, ga_b]], float))
        lines.append(arc(gx + d * PENALTY_SPOT, _cy, CENTER_CIRCLE_R, base - half, base + half))
    return lines


def landmarks() -> dict[str, tuple[float, float]]:
    """Named calibration landmarks (same ids as the frontend)."""
    L, W = PITCH_LENGTH, PITCH_WIDTH
    arc_dy = math.sqrt(CENTER_CIRCLE_R**2 - (PENALTY_AREA_DEPTH - PENALTY_SPOT) ** 2)
    pts: dict[str, tuple[float, float]] = {
        "corner_TL": (0, 0),
        "corner_TR": (L, 0),
        "corner_BL": (0, W),
        "corner_BR": (L, W),
        "half_top": (L / 2, 0),
        "half_bottom": (L / 2, W),
        "center_spot": (L / 2, _cy),
        "circle_top": (L / 2, _cy - CENTER_CIRCLE_R),
        "circle_bottom": (L / 2, _cy + CENTER_CIRCLE_R),
        "circle_left": (L / 2 - CENTER_CIRCLE_R, _cy),
        "circle_right": (L / 2 + CENTER_CIRCLE_R, _cy),
    }
    for p in ("L", "R"):
        mx = (lambda x: x) if p == "L" else (lambda x: L - x)
        pts.update(
            {
                f"{p}_box_goalline_top": (mx(0), _cy - PENALTY_AREA_WIDTH / 2),
                f"{p}_box_corner_top": (mx(PENALTY_AREA_DEPTH), _cy - PENALTY_AREA_WIDTH / 2),
                f"{p}_box_corner_bottom": (mx(PENALTY_AREA_DEPTH), _cy + PENALTY_AREA_WIDTH / 2),
                f"{p}_box_goalline_bottom": (mx(0), _cy + PENALTY_AREA_WIDTH / 2),
                f"{p}_six_goalline_top": (mx(0), _cy - GOAL_AREA_WIDTH / 2),
                f"{p}_six_corner_top": (mx(GOAL_AREA_DEPTH), _cy - GOAL_AREA_WIDTH / 2),
                f"{p}_six_corner_bottom": (mx(GOAL_AREA_DEPTH), _cy + GOAL_AREA_WIDTH / 2),
                f"{p}_six_goalline_bottom": (mx(0), _cy + GOAL_AREA_WIDTH / 2),
                f"{p}_penalty_spot": (mx(PENALTY_SPOT), _cy),
                f"{p}_arc_top": (mx(PENALTY_AREA_DEPTH), _cy - arc_dy),
                f"{p}_arc_bottom": (mx(PENALTY_AREA_DEPTH), _cy + arc_dy),
            }
        )
    return pts


def in_pitch(x: float, y: float, margin: float = 0.0) -> bool:
    return -margin <= x <= PITCH_LENGTH + margin and -margin <= y <= PITCH_WIDTH + margin
