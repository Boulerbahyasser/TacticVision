"""Project image foot points onto the pitch plane."""

from __future__ import annotations

import numpy as np

from ..calibration.homography import project_points
from ..calibration.pitch_model import in_pitch

# Players can legitimately stand slightly outside the lines (throw-ins, celebrations).
OUT_OF_PITCH_MARGIN_M = 4.0


def foot_point(bbox: tuple[float, float, float, float]) -> tuple[float, float]:
    """Bottom-centre of the bounding box: first-order ground-contact approximation."""
    x1, _, x2, y2 = bbox
    return ((x1 + x2) / 2.0, y2)


def project_foot_points(H: np.ndarray | None, feet: list[tuple[float, float]]) -> list[tuple[float, float] | None]:
    """Returns pitch metres per foot point, or None where projection is unavailable/implausible."""
    if H is None or not feet:
        return [None] * len(feet)
    pts = project_points(H, np.asarray(feet, float))
    out: list[tuple[float, float] | None] = []
    for x, y in pts:
        if np.isfinite(x) and np.isfinite(y) and in_pitch(x, y, OUT_OF_PITCH_MARGIN_M):
            out.append((float(x), float(y)))
        else:
            out.append(None)
    return out
