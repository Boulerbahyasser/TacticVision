"""Synthetic match simulation + broadcast-style rendering.

Used for:
  1. DEMO MODE — a clearly-labelled simulated clip and matching tactical data, so the
     product can be explored without model weights or real footage.
  2. TESTING — a video with exact ground truth (positions, boxes, camera homography)
     to validate tracking, team classification, calibration propagation and projection.

Nothing in here is used by the real analysis pipeline.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import cv2
import numpy as np

from ..vision.calibration.pitch_model import PITCH_LENGTH as L
from ..vision.calibration.pitch_model import PITCH_WIDTH as W
from ..vision.calibration.pitch_model import pitch_polylines

# ------------------------------------------------------------------ simulation

FORMATION_A = [(4, 34), (16, 10), (14, 26), (14, 42), (16, 58), (32, 12), (30, 28), (30, 40), (32, 56), (44, 26), (44, 42)]  # GK + 4-4-2
FORMATION_B = [(4, 34), (16, 12), (14, 27), (14, 41), (16, 56), (28, 22), (27, 34), (28, 46), (42, 12), (44, 34), (42, 56)]  # GK + 4-3-3


@dataclass
class SimPlayer:
    track_id: int
    team: str  # "A" | "B" | "referee"
    role: str
    base: tuple[float, float]  # formation slot in own-half coordinates (attacking towards +x)
    phase: float
    pos: np.ndarray = field(default_factory=lambda: np.zeros(2))


@dataclass
class SimFrame:
    t: float
    players: dict[int, tuple[float, float]]
    ball: tuple[float, float, float]  # x, y, height


def _ball_keyframes(duration: float, rng: np.random.Generator) -> list[tuple[float, float, float]]:
    """Ball path as (t, x, y) keyframes: build-up by A, turnover, counter by B, etc."""
    script = [
        (0.0, 30, 40), (2.0, 38, 22), (3.6, 50, 30), (5.4, 58, 14), (7.0, 66, 26), (8.6, 72, 44),
        (10.4, 64, 52), (12.0, 76, 38), (13.4, 84, 30),  # A attack
        (15.0, 78, 34), (16.6, 66, 40), (18.2, 54, 50), (19.8, 46, 36), (21.6, 36, 24), (23.2, 28, 34),  # B counter
        (24.8, 22, 46), (26.4, 30, 54), (28.2, 42, 44), (30.0, 50, 34),
    ]  # fmt: skip
    out = [(t, x + rng.normal(0, 0.5), y + rng.normal(0, 0.5)) for t, x, y in script if t <= duration + 2]
    return out


def _interp_ball(keys: list[tuple[float, float, float]], t: float) -> tuple[float, float, float]:
    for (t0, x0, y0), (t1, x1, y1) in zip(keys, keys[1:]):
        if t0 <= t <= t1:
            u = (t - t0) / (t1 - t0)
            # quick pass: ease-out; ball lifted on longer passes
            e = 1 - (1 - u) ** 2
            dist = math.hypot(x1 - x0, y1 - y0)
            h = max(0.0, (dist - 18) * 0.12) * 4 * u * (1 - u)
            return (x0 + (x1 - x0) * e, y0 + (y1 - y0) * e, h)
    t_last, x_last, y_last = keys[-1]
    return (x_last, y_last, 0.0)


def simulate_match(duration: float = 30.0, fps: float = 25.0, seed: int = 7) -> list[SimFrame]:
    rng = np.random.default_rng(seed)
    players: list[SimPlayer] = []
    tid = 1
    for team, form in (("A", FORMATION_A), ("B", FORMATION_B)):
        for i, (bx, by) in enumerate(form):
            players.append(SimPlayer(tid, team, "goalkeeper" if i == 0 else "player", (bx, by), rng.uniform(0, 2 * math.pi)))
            tid += 1
    players.append(SimPlayer(tid, "referee", "referee", (0, 0), 0.0))

    keys = _ball_keyframes(duration, rng)

    def target(p: SimPlayer, ball: tuple[float, float, float], t: float) -> np.ndarray:
        bx, by, _ = ball
        if p.team == "referee":
            return np.array([bx - 8, min(W - 6, max(6, by + 10))])
        attacking_right = p.team == "A"
        # Team block follows the ball horizontally and shifts laterally towards it.
        ball_own = bx if attacking_right else L - bx  # ball depth in team's own frame
        x_own = p.base[0] + (ball_own - 40) * (0.55 if p.role != "goalkeeper" else 0.12)
        x_own = float(np.clip(x_own, 3 if p.role == "goalkeeper" else 8, 92))
        y = p.base[1] + (by - 34) * 0.35 + 1.6 * math.sin(0.6 * t + p.phase)
        x = x_own if attacking_right else L - x_own
        x += 1.2 * math.cos(0.45 * t + 2 * p.phase)
        return np.array([x, float(np.clip(y, 1.5, W - 1.5))])

    frames: list[SimFrame] = []
    n = int(round(duration * fps))
    dt = 1.0 / fps
    ball0 = _interp_ball(keys, 0)
    for p in players:
        p.pos = target(p, ball0, 0)
    for k in range(n):
        t = k * dt
        ball = _interp_ball(keys, t)
        # the nearest outfield player of each team presses / supports the ball
        for team in ("A", "B"):
            cands = [p for p in players if p.team == team and p.role == "player"]
            nearest = min(cands, key=lambda p: math.hypot(p.pos[0] - ball[0], p.pos[1] - ball[1]))
            for p in players:
                p_target = target(p, ball, t)
                if p is nearest:
                    p_target = np.array([ball[0], ball[1]]) + (np.array([-1.0, 0.0]) if team == "A" else np.array([1.0, 0.0]))
                if p.team != team:
                    continue
                step = p_target - p.pos
                dist = float(np.linalg.norm(step))
                vmax = (7.5 if p is nearest else 5.5) * dt
                if dist > vmax:
                    step = step / dist * vmax
                p.pos = p.pos + step
        ref = players[-1]
        st = target(ref, ball, t) - ref.pos
        d = float(np.linalg.norm(st))
        ref.pos = ref.pos + (st / d * min(d, 5 * dt) if d > 1e-6 else 0)
        frames.append(SimFrame(t, {p.track_id: (float(p.pos[0]), float(p.pos[1])) for p in players}, ball))
    return frames


def sim_roster() -> dict[int, tuple[str, str]]:
    """track_id -> (team, role) for the simulated players (stable across runs)."""
    out: dict[int, tuple[str, str]] = {}
    tid = 1
    for team, form in (("A", FORMATION_A), ("B", FORMATION_B)):
        for i in range(len(form)):
            out[tid] = (team, "goalkeeper" if i == 0 else "player")
            tid += 1
    out[tid] = ("referee", "referee")
    return out


# ------------------------------------------------------------------ camera


@dataclass
class BroadcastCamera:
    """Pinhole camera on the main stand. World: x along pitch, y across (towards camera), z up."""

    width: int = 1280
    height: int = 720
    position: tuple[float, float, float] = (L / 2, W + 38.0, 22.0)

    def matrices(self, target_x: float, target_y: float, focal: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        C = np.array(self.position, float)
        f = np.array([target_x, target_y, 0.0]) - C
        f /= np.linalg.norm(f)
        up = np.array([0.0, 0.0, 1.0])
        r = np.cross(up, f)
        r /= np.linalg.norm(r)
        d = np.cross(r, f)  # image "down"... check sign below
        d = -d if d[2] > 0 else d
        R = np.stack([r, d, f])
        K = np.array([[focal, 0, self.width / 2], [0, focal, self.height / 2], [0, 0, 1]])
        return K, R, C

    def project(self, K: np.ndarray, R: np.ndarray, C: np.ndarray, X: np.ndarray) -> np.ndarray:
        Xc = (np.asarray(X, float).reshape(-1, 3) - C) @ R.T
        uv = Xc @ K.T
        return uv[:, :2] / uv[:, 2:3]

    def ground_homography(self, K: np.ndarray, R: np.ndarray, C: np.ndarray) -> np.ndarray:
        """pitch (x, y, z=0) -> image pixels."""
        t = -R @ C
        H = K @ np.column_stack([R[:, 0], R[:, 1], t])
        return H / H[2, 2]


def camera_path(frames: list[SimFrame]) -> list[tuple[float, float, float]]:
    """Smooth pan/zoom following the ball (target_x, target_y, focal)."""
    out = []
    tx = frames[0].ball[0]
    for fr in frames:
        tx += (float(np.clip(fr.ball[0], 24, L - 24)) - tx) * 0.04
        focal = 1250 + 120 * math.sin(fr.t * 0.18)
        out.append((tx, W * 0.42, focal))
    return out


# ------------------------------------------------------------------ rendering

PX_PER_M = 10
TEX_X0, TEX_Y0 = -40.0, -140.0
TEX_W_M, TEX_H_M = L + 80.0, W + 155.0


def _ground_texture(seed: int = 3) -> np.ndarray:
    """Top-down texture of the pitch + surroundings (stands beyond the far touchline)."""
    rng = np.random.default_rng(seed)
    w, h = int(TEX_W_M * PX_PER_M), int(TEX_H_M * PX_PER_M)
    tex = np.zeros((h, w, 3), np.uint8)
    # grass stripes (vertical bands along x)
    for i in range(0, w, PX_PER_M * 7):
        shade = (46, 120, 52) if (i // (PX_PER_M * 7)) % 2 else (40, 108, 46)
        tex[:, i : i + PX_PER_M * 7] = shade
    noise = rng.normal(0, 6, (h, w, 1)).astype(np.int16)
    tex = np.clip(tex.astype(np.int16) + noise, 0, 255).astype(np.uint8)

    def m2p(x: float, y: float) -> tuple[int, int]:
        return int((x - TEX_X0) * PX_PER_M), int((y - TEX_Y0) * PX_PER_M)

    # stands beyond the far touchline (y < -6): crowd texture with structure for optical flow
    y_st = m2p(0, -6)[1]
    crowd = rng.integers(20, 120, (y_st, w // 4, 3), dtype=np.uint8)
    crowd = cv2.resize(crowd, (w, y_st), interpolation=cv2.INTER_NEAREST)
    tex[:y_st] = crowd
    # advertising boards along the far side
    for k, x in enumerate(np.arange(-20, L + 20, 9.0)):
        c = [(30, 30, 200), (200, 140, 20), (240, 240, 240), (20, 170, 220)][k % 4]
        x1, y1 = m2p(x, -5.5)
        x2, y2 = m2p(x + 8.6, -4.0)
        cv2.rectangle(tex, (x1, y1), (x2, y2), c, -1)
        cv2.putText(tex, "TACTIVISION", (x1 + 6, y2 - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (15, 15, 15), 1, cv2.LINE_AA)
    # line markings
    for line in pitch_polylines(96):
        pts = np.array([m2p(x, y) for x, y in line], np.int32)
        cv2.polylines(tex, [pts], False, (235, 240, 235), max(2, PX_PER_M // 8), cv2.LINE_AA)
    cv2.circle(tex, m2p(L / 2, W / 2), 3, (235, 240, 235), -1)
    for sx in (11, L - 11):
        cv2.circle(tex, m2p(sx, W / 2), 3, (235, 240, 235), -1)
    return tex


KIT = {"A": ((40, 40, 220), (240, 240, 240)), "B": ((215, 120, 40), (30, 30, 30)), "referee": ((20, 220, 240), (20, 20, 20))}
GK_KIT = {"A": ((40, 200, 40), (20, 20, 20)), "B": ((160, 40, 160), (20, 20, 20))}


@dataclass
class RenderedFrame:
    image: np.ndarray
    H_pitch_to_img: np.ndarray
    boxes: dict[int, tuple[float, float, float, float]]  # visible players only
    ball_box: tuple[float, float, float, float] | None


def render_frames(frames: list[SimFrame], cam: BroadcastCamera | None = None, watermark: bool = True):  # noqa: ANN201
    """Generator of RenderedFrame for each simulated frame."""
    cam = cam or BroadcastCamera()
    tex = _ground_texture()
    S = np.array([[1 / PX_PER_M, 0, TEX_X0], [0, 1 / PX_PER_M, TEX_Y0], [0, 0, 1]])  # texture px -> metres
    roster = sim_roster()
    path = camera_path(frames)
    for fr, (tx, ty, focal) in zip(frames, path):
        K, R, C = cam.matrices(tx, ty, focal)
        Hg = cam.ground_homography(K, R, C)
        img = cv2.warpPerspective(tex, Hg @ S, (cam.width, cam.height), flags=cv2.INTER_LINEAR, borderValue=(25, 25, 30))

        # draw far-to-near so nearer players overlap
        order = sorted(fr.players.items(), key=lambda kv: kv[1][1])
        boxes: dict[int, tuple[float, float, float, float]] = {}
        for tid, (x, y) in order:
            team, role = roster[tid]
            foot, head = cam.project(K, R, C, np.array([[x, y, 0.0], [x, y, 1.82]]))
            hpx = foot[1] - head[1]
            wpx = hpx * 0.36
            x1, x2 = foot[0] - wpx / 2, foot[0] + wpx / 2
            y1, y2 = head[1], foot[1]
            if x2 < 0 or x1 > cam.width or y2 < 0 or y1 > cam.height:
                continue
            shirt, shorts = (GK_KIT[team] if role == "goalkeeper" else KIT[team]) if team in KIT else KIT["referee"]
            if role == "goalkeeper" and team in GK_KIT:
                shirt, shorts = GK_KIT[team]
            cx = foot[0]
            # legs
            leg_w = max(1, int(wpx * 0.18))
            cv2.line(img, (int(cx - wpx * 0.15), int(y2)), (int(cx - wpx * 0.12), int(y1 + hpx * 0.58)), (40, 40, 40), leg_w, cv2.LINE_AA)
            cv2.line(img, (int(cx + wpx * 0.15), int(y2)), (int(cx + wpx * 0.12), int(y1 + hpx * 0.58)), (40, 40, 40), leg_w, cv2.LINE_AA)
            # shorts + shirt + head
            cv2.rectangle(img, (int(cx - wpx * 0.32), int(y1 + hpx * 0.48)), (int(cx + wpx * 0.32), int(y1 + hpx * 0.62)), shorts, -1)
            cv2.rectangle(img, (int(cx - wpx * 0.4), int(y1 + hpx * 0.17)), (int(cx + wpx * 0.4), int(y1 + hpx * 0.5)), shirt, -1)
            cv2.circle(img, (int(cx), int(y1 + hpx * 0.09)), max(2, int(hpx * 0.09)), (120, 160, 210), -1, cv2.LINE_AA)
            # keep only boxes that are mostly inside the frame
            cx1, cy1, cx2, cy2 = max(0.0, x1), max(0.0, y1), min(cam.width - 1.0, x2), min(cam.height - 1.0, y2)
            if (cx2 - cx1) * (cy2 - cy1) >= 0.6 * (x2 - x1) * (y2 - y1):
                boxes[tid] = (float(cx1), float(cy1), float(cx2), float(cy2))

        bx, by, bh = fr.ball
        bc, top = cam.project(K, R, C, np.array([[bx, by, bh + 0.11], [bx, by, bh + 0.22]]))
        r = max(3.0, abs(bc[1] - top[1]))
        ball_box = None
        if 0 <= bc[0] < cam.width and 0 <= bc[1] < cam.height:
            shadow = cam.project(K, R, C, np.array([[bx, by, 0.0]]))[0]
            cv2.ellipse(img, (int(shadow[0]), int(shadow[1])), (int(r), max(1, int(r * 0.4))), 0, 0, 360, (25, 60, 25), -1, cv2.LINE_AA)
            cv2.circle(img, (int(bc[0]), int(bc[1])), int(r) + 1, (30, 30, 30), -1, cv2.LINE_AA)
            cv2.circle(img, (int(bc[0]), int(bc[1])), int(r), (250, 250, 250), -1, cv2.LINE_AA)
            ball_box = (float(bc[0] - r), float(bc[1] - r), float(bc[0] + r), float(bc[1] + r))

        if watermark:
            # HUD + clear simulated label (top-right; scoreboard style)
            cv2.rectangle(img, (cam.width - 330, 18), (cam.width - 18, 58), (17, 24, 39), -1)
            cv2.putText(img, "SIMULATED DEMO - synthetic", (cam.width - 318, 45), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (94, 197, 34), 2, cv2.LINE_AA)
            m, s = divmod(int(fr.t), 60)
            cv2.rectangle(img, (18, 18), (150, 58), (17, 24, 39), -1)
            cv2.putText(img, f"{m:02d}:{s:02d}", (40, 46), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (248, 250, 252), 2, cv2.LINE_AA)
        yield RenderedFrame(img, Hg, boxes, ball_box)
