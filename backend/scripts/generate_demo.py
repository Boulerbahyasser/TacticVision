"""Generate the SIMULATED demo clip + tactical data used by the frontend demo mode.

    python scripts/generate_demo.py [--out ../frontend/public/demo] [--seconds 30]

Outputs demo-match.mp4 (H.264) and demo-tactical.json. Everything is synthetic.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.models.tactical import (  # noqa: E402
    BallObservation,
    ClipRange,
    FrameData,
    PitchPosition,
    PlayerObservation,
    TacticalData,
    VideoSize,
)
from app.services.synthetic import BroadcastCamera, render_frames, sim_roster, simulate_match  # noqa: E402
from app.services.tactics import summarize  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[2] / "frontend" / "public" / "demo"))
    ap.add_argument("--seconds", type=float, default=30.0)
    ap.add_argument("--fps", type=float, default=25.0)
    args = ap.parse_args()

    import imageio_ffmpeg

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    cam = BroadcastCamera()
    sim = simulate_match(args.seconds, args.fps)
    roster = sim_roster()

    writer = imageio_ffmpeg.write_frames(
        str(out / "demo-match.mp4"),
        (cam.width, cam.height),
        fps=args.fps,
        codec="libx264",
        quality=None,
        bitrate=None,
        pix_fmt_in="bgr24",
        output_params=["-crf", "27", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart"],
        macro_block_size=8,
    )
    writer.send(None)
    frames: list[FrameData] = []
    for k, (sf, rf) in enumerate(zip(sim, render_frames(sim, cam))):
        writer.send(np.ascontiguousarray(rf.image))
        players = []
        for tid, box in rf.boxes.items():
            team, role = roster[tid]
            x, y = sf.players[tid]
            players.append(
                PlayerObservation(
                    track_id=tid,
                    team=team,  # type: ignore[arg-type]
                    role=role,  # type: ignore[arg-type]
                    bbox=tuple(round(v, 1) for v in box),  # type: ignore[arg-type]
                    foot_point=(round((box[0] + box[2]) / 2, 1), round(box[3], 1)),
                    pitch_position=PitchPosition(x=round(x, 2), y=round(y, 2)),
                    confidence=1.0,
                    observed=True,
                )
            )
        ball = None
        if rf.ball_box is not None:
            bx, by, bh = sf.ball
            ball = BallObservation(
                bbox=tuple(round(v, 1) for v in rf.ball_box),  # type: ignore[arg-type]
                pitch_position=PitchPosition(x=round(bx, 2), y=round(by, 2)),
                confidence=1.0,
                assumes_ground_contact=False,
            )
        frames.append(
            FrameData(
                frame_index=k,
                timestamp=round(k / args.fps, 4),
                calibration_valid=True,
                calibration_source="synthetic",
                calibration_error=0.0,
                players=players,
                ball=ball,
            )
        )
        if k % 100 == 0:
            print(f"frame {k}/{len(sim)}")
    writer.close()

    data = TacticalData(
        video_id="demo",
        source="demo",
        fps=args.fps,
        frame_interval=1 / args.fps,
        duration=round(len(sim) / args.fps, 3),
        clip=ClipRange(start=0.0, end=frames[-1].timestamp),
        video_size=VideoSize(width=cam.width, height=cam.height),
        frames=frames,
        pipeline={"generator": "synthetic simulation (backend/app/services/synthetic.py)", "simulated": True},
    )
    data.teams.A.name = "Reds (sim)"
    data.teams.B.name = "Blues (sim)"
    summarize(data, assignments_conf={tid: 1.0 for tid in roster})
    (out / "demo-tactical.json").write_text(data.model_dump_json(exclude_none=False), encoding="utf-8")
    print("wrote", out)


if __name__ == "__main__":
    main()
