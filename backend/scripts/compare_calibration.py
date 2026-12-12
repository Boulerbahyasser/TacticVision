"""Compare AUTOMATIC calibration (keypoint model only) with the stored MANUAL analysis of a clip.

    python scripts/compare_calibration.py <video_id> [--keypoint-every 5]

Re-runs the pipeline on the clip WITHOUT the manual anchors (nothing is saved), then matches each
player to the same detection in the stored manual analysis (same foot pixel) and reports how far
apart the two 2D positions are. The stored analysis is not modified.

    docker compose exec backend python scripts/compare_calibration.py v2026...
"""

from __future__ import annotations

import argparse
import sys
import time
from dataclasses import replace
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402
from app.db import Database  # noqa: E402
from app.models.tactical import TacticalData  # noqa: E402
from app.services.analysis import get_detector, get_keypoint_calibrator  # noqa: E402
from app.services.storage import VideoStore  # noqa: E402
from app.vision.pipeline import AnalysisPipeline, PipelineOptions  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("video_id")
    ap.add_argument("--keypoint-every", type=int, default=5, help="run the keypoint model every N analysed frames")
    args = ap.parse_args()

    s = get_settings()
    store = VideoStore(s.videos_dir, Database(s.db_url))
    manual = TacticalData.model_validate_json(store.read_artifact(args.video_id, "tactical.json"))
    kp = get_keypoint_calibrator(s)
    if kp is None:
        sys.exit("Keypoint model not available.")

    stride = int(manual.pipeline.get("stride", 1))
    # same player detector as the stored run; the ball pass is irrelevant here (and slow)
    det = get_detector(replace(s, ball_model=None), s.player_confidence)
    t0 = time.time()
    auto, _ = AnalysisPipeline(detector=det, keypoint_calibrator=kp).run(
        str(store.playable_path(args.video_id)),
        args.video_id,
        [],  # no manual anchor: model only
        PipelineOptions(start=manual.clip.start, end=manual.clip.end, stride=stride, keypoint_every_n=args.keypoint_every),
    )
    print(f"automatic run: {time.time() - t0:.0f}s, {len(auto.frames)} frames, model anchors: {auto.pipeline['model_anchors']}")

    by_frame = {f.frame_index: f for f in manual.frames}
    n_auto = sum(f.calibration_valid for f in auto.frames)
    n_man = sum(f.calibration_valid for f in manual.frames)
    print(f"calibrated frames: manual {n_man}/{len(manual.frames)} · automatic {n_auto}/{len(auto.frames)}")

    dists: list[float] = []
    per_frame: list[float] = []
    for f in auto.frames:
        m = by_frame.get(f.frame_index)
        if m is None or not (f.calibration_valid and m.calibration_valid):
            continue
        fd = []
        for p in f.players:
            if p.pitch_position is None or not p.observed:
                continue
            best = None
            for q in m.players:
                if q.pitch_position is None or not q.observed:
                    continue
                if abs(q.foot_point[0] - p.foot_point[0]) < 4 and abs(q.foot_point[1] - p.foot_point[1]) < 4:
                    best = q
                    break
            if best is not None:
                d = float(np.hypot(p.pitch_position.x - best.pitch_position.x, p.pitch_position.y - best.pitch_position.y))
                fd.append(d)
        if fd:
            dists.extend(fd)
            per_frame.append(float(np.median(fd)))
    if not dists:
        print("no comparable players (no frame calibrated by both)")
        return
    d = np.array(dists)
    pf = np.array(per_frame)
    print(f"player positions, automatic vs manual ({len(d)} matched players in {len(pf)} frames):")
    print(f"  median {np.median(d):.2f} m · 75% under {np.percentile(d, 75):.2f} m · 90% under {np.percentile(d, 90):.2f} m · max {d.max():.1f} m")
    print(f"  frames where the median player is within 2 m: {100 * np.mean(pf <= 2):.0f}% · within 5 m: {100 * np.mean(pf <= 5):.0f}%")


if __name__ == "__main__":
    main()
