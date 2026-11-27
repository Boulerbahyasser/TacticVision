import type { BBox, FrameData, PlayerRole, TacticalData, TeamId } from "@/types/tactical";

/**
 * Time-based sampling of tactical data.
 *
 * The video element's currentTime is the single source of truth. Everything here is a
 * pure function of (data, time) so the pitch, the video overlay and the stats always agree.
 */

/** Max plausible sprint speed (m/s). Faster apparent motion is treated as an ID switch / glitch. */
export const MAX_PLAUSIBLE_SPEED = 12;

/** Index of the last frame whose timestamp is <= t, or -1. Frames must be sorted by timestamp. */
export function findFrameIndex(frames: readonly FrameData[], t: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  let ans = -1;
  const eps = 1e-6;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].timestamp <= t + eps) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export interface SampledPlayer {
  track_id: number;
  team: TeamId;
  role: PlayerRole;
  /** Pitch metres, null if not projected. */
  x: number | null;
  y: number | null;
  bbox: BBox | null;
  confidence: number;
  observed: boolean;
  /** True when the position was linearly interpolated between two analysed frames. */
  interpolated: boolean;
}

export interface SampledBall {
  x: number | null;
  y: number | null;
  bbox: BBox | null;
  observed: boolean;
}

export interface SampledFrame {
  /** The analysed frame at or before t (null outside the analysed clip). */
  frame: FrameData | null;
  frameIndex: number;
  calibrated: boolean;
  players: SampledPlayer[];
  ball: SampledBall | null;
}

export interface SampleOptions {
  interpolate: boolean;
  /** Overrides of team per track (manual corrections). */
  teamOverrides?: ReadonlyMap<number, TeamId> | Record<number, TeamId>;
}

function overrideFor(overrides: SampleOptions["teamOverrides"], id: number): TeamId | undefined {
  if (!overrides) return undefined;
  if (overrides instanceof Map) return overrides.get(id);
  return (overrides as Record<number, TeamId>)[id];
}

const EMPTY: SampledFrame = { frame: null, frameIndex: -1, calibrated: false, players: [], ball: null };

/** Two analysed frames are "consecutive" when no analysed frame is missing between them. */
export function areConsecutive(a: FrameData, b: FrameData, frameInterval: number): boolean {
  const dt = b.timestamp - a.timestamp;
  return dt > 0 && dt <= frameInterval * 1.5 + 1e-6;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function sampleAt(data: TacticalData, t: number, opts: SampleOptions): SampledFrame {
  const frames = data.frames;
  if (frames.length === 0) return EMPTY;
  const interval = data.frame_interval > 0 ? data.frame_interval : 1 / (data.fps || 25);
  const i = findFrameIndex(frames, t);
  if (i < 0) return EMPTY;
  const f0 = frames[i];
  // Outside the analysed range (or inside a hole of missing frames): show nothing rather than stale data.
  if (t - f0.timestamp > interval * 1.5) return { ...EMPTY, frameIndex: i };

  const f1 = i + 1 < frames.length ? frames[i + 1] : null;
  const canInterpolateFrames = opts.interpolate && f1 !== null && areConsecutive(f0, f1, interval);
  const alpha = canInterpolateFrames && f1 ? Math.min(1, Math.max(0, (t - f0.timestamp) / (f1.timestamp - f0.timestamp))) : 0;

  const next = new Map<number, (typeof f0.players)[number]>();
  if (canInterpolateFrames && f1) for (const p of f1.players) next.set(p.track_id, p);

  const players: SampledPlayer[] = f0.players.map((p) => {
    const q = next.get(p.track_id);
    const team = overrideFor(opts.teamOverrides, p.track_id) ?? p.team;
    let x = p.pitch_position?.x ?? null;
    let y = p.pitch_position?.y ?? null;
    let bbox = p.bbox;
    let interpolated = false;

    if (q && f1 && alpha > 0) {
      // Pitch interpolation: only between two valid calibrations with plausible motion.
      if (f0.calibration_valid && f1.calibration_valid && p.pitch_position && q.pitch_position) {
        const dist = Math.hypot(q.pitch_position.x - p.pitch_position.x, q.pitch_position.y - p.pitch_position.y);
        const speed = dist / (f1.timestamp - f0.timestamp);
        if (speed <= MAX_PLAUSIBLE_SPEED) {
          x = lerp(p.pitch_position.x, q.pitch_position.x, alpha);
          y = lerp(p.pitch_position.y, q.pitch_position.y, alpha);
          interpolated = true;
        }
      }
      // Video-space interpolation of boxes is independent of calibration.
      if (p.bbox && q.bbox) {
        bbox = [0, 1, 2, 3].map((k) => lerp(p.bbox![k], q.bbox![k], alpha)) as BBox;
        interpolated = true;
      }
    }
    if (!f0.calibration_valid) {
      x = null;
      y = null;
    }
    return { track_id: p.track_id, team, role: p.role, x, y, bbox, confidence: p.confidence, observed: p.observed, interpolated };
  });

  let ball: SampledBall | null = null;
  if (f0.ball) {
    const b0 = f0.ball;
    const b1 = canInterpolateFrames && f1 ? f1.ball : null;
    let bx = f0.calibration_valid ? (b0.pitch_position?.x ?? null) : null;
    let by = f0.calibration_valid ? (b0.pitch_position?.y ?? null) : null;
    let bb = b0.bbox;
    if (b1 && alpha > 0) {
      if (bx !== null && by !== null && f1?.calibration_valid && b1.pitch_position) {
        bx = lerp(bx, b1.pitch_position.x, alpha);
        by = lerp(by, b1.pitch_position.y, alpha);
      }
      if (b0.bbox && b1.bbox) bb = [0, 1, 2, 3].map((k) => lerp(b0.bbox![k], b1.bbox![k], alpha)) as BBox;
    }
    ball = { x: bx, y: by, bbox: bb, observed: b0.observed };
  }

  return { frame: f0, frameIndex: i, calibrated: f0.calibration_valid, players, ball };
}

/* ------------------------------------------------------------------ trails */

export interface TrackPoint {
  t: number;
  x: number;
  y: number;
  frameIndex: number;
}

/** Per-track list of calibrated pitch positions, built once per dataset. */
export type TrackIndex = Map<number, TrackPoint[]>;

export function buildTrackIndex(data: TacticalData): TrackIndex {
  const index: TrackIndex = new Map();
  data.frames.forEach((f, frameIndex) => {
    if (!f.calibration_valid) return;
    for (const p of f.players) {
      if (!p.pitch_position) continue;
      let arr = index.get(p.track_id);
      if (!arr) index.set(p.track_id, (arr = []));
      arr.push({ t: f.timestamp, x: p.pitch_position.x, y: p.pitch_position.y, frameIndex });
    }
  });
  return index;
}

/**
 * Trail of a track over [t - seconds, t], split into continuous segments.
 * A segment breaks whenever an analysed frame is missing or motion is implausible —
 * so trails never draw lines across gaps in the tracking.
 */
export function trailSegments(points: TrackPoint[] | undefined, t: number, seconds: number, frameInterval: number): TrackPoint[][] {
  if (!points || points.length === 0) return [];
  const from = t - seconds;
  // binary search first index with point.t >= from
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t < from) lo = mid + 1;
    else hi = mid;
  }
  const segments: TrackPoint[][] = [];
  let cur: TrackPoint[] = [];
  for (let k = lo; k < points.length && points[k].t <= t + 1e-6; k++) {
    const p = points[k];
    const prev = cur[cur.length - 1];
    if (prev) {
      const dt = p.t - prev.t;
      const gapOk = p.frameIndex === prev.frameIndex + 1 && dt <= frameInterval * 1.5 + 1e-6;
      const speedOk = Math.hypot(p.x - prev.x, p.y - prev.y) / Math.max(dt, 1e-6) <= MAX_PLAUSIBLE_SPEED;
      if (!gapOk || !speedOk) {
        if (cur.length > 1) segments.push(cur);
        cur = [];
      }
    }
    cur.push(p);
  }
  if (cur.length > 1) segments.push(cur);
  return segments;
}

/* ------------------------------------------------------------------ look-ahead (movement arrows) */

/**
 * Where each currently-visible track will be `ahead` seconds later — only for tracks that are
 * continuously present (no gaps) in every analysed frame in between. Used for movement arrows.
 */
export function futurePositions(
  data: TacticalData,
  t: number,
  ahead: number,
): { pitch: Map<number, [number, number]>; feet: Map<number, [number, number]> } {
  const pitch = new Map<number, [number, number]>();
  const feet = new Map<number, [number, number]>();
  const frames = data.frames;
  const i0 = findFrameIndex(frames, t);
  const i1 = findFrameIndex(frames, t + ahead);
  if (i0 < 0 || i1 <= i0) return { pitch, feet };
  const interval = data.frame_interval > 0 ? data.frame_interval : 1 / (data.fps || 25);
  let alive = new Set(frames[i0].players.map((p) => p.track_id));
  let calibrated = frames[i0].calibration_valid;
  for (let i = i0 + 1; i <= i1; i++) {
    if (!areConsecutive(frames[i - 1], frames[i], interval)) return { pitch, feet };
    const ids = new Set(frames[i].players.map((p) => p.track_id));
    alive = new Set([...alive].filter((id) => ids.has(id)));
    calibrated = calibrated && frames[i].calibration_valid;
  }
  for (const p of frames[i1].players) {
    if (!alive.has(p.track_id)) continue;
    if (p.foot_point) feet.set(p.track_id, p.foot_point);
    if (calibrated && p.pitch_position) pitch.set(p.track_id, [p.pitch_position.x, p.pitch_position.y]);
  }
  return { pitch, feet };
}
