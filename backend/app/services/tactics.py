"""Clip-level tactical summary computed from per-frame observations.

Only observed, calibrated data contributes to metric quantities (distance, spacing).
"""

from __future__ import annotations

import math
from collections import defaultdict

from ..models.tactical import AnalysisSummary, TacticalData, TeamId, TrackSummary

MAX_PLAUSIBLE_SPEED = 12.0  # m/s; faster apparent motion is treated as a projection/ID glitch


def summarize(
    data: TacticalData,
    assignments_conf: dict[int, float] | None = None,
    overrides: dict[int, TeamId] | None = None,
) -> TacticalData:
    overrides = overrides or {}
    assignments_conf = assignments_conf or {}
    interval = data.frame_interval or (1 / data.fps)

    first: dict[int, float] = {}
    last: dict[int, float] = {}
    count: dict[int, int] = defaultdict(int)
    team_of: dict[int, str] = {}
    role_of: dict[int, str] = {}
    dist: dict[int, float] = defaultdict(float)
    has_dist: set[int] = set()
    prev_pos: dict[int, tuple[float, float, float]] = {}

    visible_total = 0
    calibrated = 0
    for f in data.frames:
        if f.calibration_valid:
            calibrated += 1
        visible_total += sum(1 for p in f.players if p.observed)
        for p in f.players:
            if p.track_id in overrides:
                p.team = overrides[p.track_id]
            if not p.observed:  # gap-filled positions are for display only
                continue
            tid = p.track_id
            first.setdefault(tid, f.timestamp)
            last[tid] = f.timestamp
            count[tid] += 1
            team_of[tid] = p.team
            role_of[tid] = p.role
            if f.calibration_valid and p.pitch_position is not None:
                pp = prev_pos.get(tid)
                if pp is not None:
                    dt = f.timestamp - pp[2]
                    if 0 < dt <= interval * 1.5:
                        d = math.hypot(p.pitch_position.x - pp[0], p.pitch_position.y - pp[1])
                        if d / dt <= MAX_PLAUSIBLE_SPEED:
                            dist[tid] += d
                            has_dist.add(tid)
                prev_pos[tid] = (p.pitch_position.x, p.pitch_position.y, f.timestamp)
            else:
                prev_pos.pop(tid, None)

    tracks = [
        TrackSummary(
            track_id=tid,
            team=team_of[tid],  # type: ignore[arg-type]
            role=role_of[tid],  # type: ignore[arg-type]
            team_confidence=round(assignments_conf.get(tid, 0.0), 3),
            first_seen=first[tid],
            last_seen=last[tid],
            frames_observed=count[tid],
            distance_m=round(dist[tid], 1) if tid in has_dist else None,
            manual_override=tid in overrides,
        )
        for tid in sorted(first)
    ]
    team_counts = {"A": 0, "B": 0, "referee": 0, "unknown": 0}
    for t in tracks:
        team_counts[t.team] = team_counts.get(t.team, 0) + 1

    notes: list[str] = []
    n = len(data.frames)
    if data.source == "demo":
        notes.append("SIMULATED demo data: synthetic trajectories, not computer-vision output.")
    if n and calibrated == 0:
        notes.append("No frame is calibrated: pitch positions are unavailable. Add ≥4 calibration points and re-run the analysis.")
    elif n and calibrated < n:
        notes.append(f"{n - calibrated} of {n} analysed frames are uncalibrated (camera motion lost or too far from a calibration anchor); no pitch positions are shown for them.")
    if data.source == "analysis":
        notes.append(
            f"Calibration anchors: {data.pipeline.get('manual_anchors', 0)} manual, {data.pipeline.get('model_anchors', 0)} from keypoint model."
        )
        notes.append("Positions use the bottom-centre of each bounding box as the ground-contact estimate; ball projection assumes it is on the ground.")
        notes.append("Only players visible in the camera view are reported. Off-screen players are not estimated.")

    data.tracks = tracks
    data.summary = AnalysisSummary(
        frames_total=n,
        frames_calibrated=calibrated,
        mean_visible_players=round(visible_total / n, 2) if n else 0.0,
        tracks_total=len(tracks),
        team_counts=team_counts,
        notes=notes,
    )
    return data
