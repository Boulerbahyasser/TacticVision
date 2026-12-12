"""Check the pitch-keypoint model against a MANUAL calibration (ground truth for this test).

    python scripts/check_keypoint_map.py [video_id] [--every 10]

1. On each manual anchor frame: every keypoint the model finds is projected to the pitch with the
   manual homography and compared with where the keypoint map (soccana29.json) says it should be.
   A wrong entry in the map (e.g. swapped pt1/pt2) shows up as a large distance + "closest" ≠ itself.
2. Over the clip (one frame every --every): how often the model alone calibrates the frame, and
   how far its calibration is from the manual one at the anchor frames (metres on the pitch).

Run inside the backend container (the model is mounted at /models):
    docker compose exec backend python scripts/check_keypoint_map.py
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402
from app.db import Database  # noqa: E402
from app.services.analysis import keypoint_model_configured  # noqa: E402
from app.services.storage import VideoStore  # noqa: E402
from app.vision.calibration.homography import fit_image_to_pitch, project_points  # noqa: E402
from app.vision.calibration.keypoint_calibrator import KeypointCalibrator  # noqa: E402
from app.vision.detection.detector import resolve_device  # noqa: E402


def read_frame(cap: cv2.VideoCapture, t: float) -> np.ndarray | None:
    cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
    ok, frame = cap.read()
    return frame if ok else None


def compare_h(H_a: np.ndarray, H_b: np.ndarray, w: int, h: int) -> float:
    """Mean pitch distance (m) between two image->pitch homographies over the lower 2/3 of the image."""
    xs, ys = np.meshgrid(np.linspace(0.05 * w, 0.95 * w, 12), np.linspace(h / 3, 0.95 * h, 8))
    pts = np.stack([xs.ravel(), ys.ravel()], axis=1)
    a, b = project_points(H_a, pts), project_points(H_b, pts)
    d = np.linalg.norm(a - b, axis=1)
    return float(np.nanmedian(d))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("video_id", nargs="?")
    ap.add_argument("--every", type=int, default=10, help="test one frame every N for the coverage check")
    args = ap.parse_args()

    s = get_settings()
    if not keypoint_model_configured(s):
        sys.exit(f"Keypoint model not configured or missing: {s.pitch_keypoint_model} / {s.pitch_keypoint_config}")
    cfg = json.loads(Path(s.pitch_keypoint_config).read_text(encoding="utf-8"))
    names, pitch = cfg["names"], np.array(cfg["keypoints"], float)
    calib = KeypointCalibrator(s.pitch_keypoint_model, s.pitch_keypoint_config, resolve_device(s.detector_device))

    store = VideoStore(s.videos_dir, Database(s.db_url))
    recs = [r for r in store.list() if r.calibration and (args.video_id in (None, r.id))]
    if not recs:
        sys.exit("No video with a manual calibration found.")

    for rec in recs:
        print(f"\n=== {rec.id} · {rec.title} · {len(rec.calibration)} manual anchor(s)")
        cap = cv2.VideoCapture(str(store.playable_path(rec.id)))
        w, h = rec.metadata.width, rec.metadata.height

        for a in rec.calibration:
            H_manual = fit_image_to_pitch(np.array([p.image for p in a.points]), np.array([p.pitch for p in a.points])).H
            frame = read_frame(cap, a.timestamp)
            if frame is None:
                print(f"  t={a.timestamp:.2f}s: frame not readable")
                continue
            res = calib.model.predict(frame, verbose=False, device=calib.device)[0]
            if res.keypoints is None or len(res.keypoints) == 0:
                print(f"  t={a.timestamp:.2f}s: model found no pitch")
                continue
            xy = res.keypoints.xy[0].cpu().numpy()
            conf = res.keypoints.conf[0].cpu().numpy()
            print(f"  t={a.timestamp:.2f}s — keypoints found (conf ≥ 0.3), seen through the MANUAL calibration:")
            print(f"    {'#':>2} {'name':<28} {'conf':>5} {'measured (m)':>16} {'map (m)':>16} {'dist':>6}  closest map entry")
            for i, (p, c) in enumerate(zip(xy, conf)):
                if c < 0.3 or p[0] <= 0 or p[1] <= 0:
                    continue
                m = project_points(H_manual, p[None])[0]
                d = float(np.linalg.norm(m - pitch[i]))
                j = int(np.argmin(np.linalg.norm(pitch - m, axis=1)))
                flag = "" if j == i else f"  ← looks like #{j} {names[j]}"
                print(f"    {i:>2} {names[i]:<28} {c:5.2f} ({m[0]:6.1f},{m[1]:5.1f})  ({pitch[i][0]:6.1f},{pitch[i][1]:5.1f}) {d:6.1f}{flag}")
            fit = calib.calibrate(frame)
            if fit is None:
                print("    automatic calibration on this frame: rejected (too few / inconsistent keypoints)")
            else:
                print(f"    automatic calibration on this frame: OK, keypoint error {fit.reprojection_error_m:.2f} m, "
                      f"differs from manual by {compare_h(fit.H, H_manual, w, h):.2f} m (median over the image)")

        # coverage: how often the model alone calibrates a frame
        fps = rec.metadata.fps or 25.0
        n_total = int(rec.metadata.duration * fps)
        ok = tried = 0
        for fi in range(0, n_total, max(1, args.every)):
            frame = read_frame(cap, fi / fps)
            if frame is None:
                continue
            tried += 1
            ok += calib.calibrate(frame) is not None
        print(f"  coverage: the model calibrated {ok}/{tried} sampled frames ({100 * ok / max(1, tried):.0f}%) on its own")
        cap.release()


if __name__ == "__main__":
    main()
