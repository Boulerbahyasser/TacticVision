import type { TeamId } from "@/types/tactical";
import { PITCH, PITCH_LENGTH, PITCH_WIDTH, pitchMarkingPolylines, pitchToPx, type PitchViewport } from "./pitch";
import { trailSegments, type SampledFrame, type SampledPlayer, type TrackIndex } from "./sampling";
import { withAlpha } from "./utils";

/** Pure canvas drawing for the tactical board and the video overlay. */

export interface ViewSettings {
  showDetections: boolean;
  showVideoMarkers: boolean;
  showIds: boolean;
  showTrails: boolean;
  showBall: boolean;
  showArrows: boolean;
  interpolate: boolean;
  trailSeconds: number;
  visibleTeams: Record<TeamId, boolean>;
  teamColors: Record<"A" | "B", string>;
}

export const DEFAULT_SETTINGS: ViewSettings = {
  showDetections: true,
  showVideoMarkers: true,
  showIds: true,
  showTrails: true,
  showBall: true,
  showArrows: false,
  interpolate: true,
  trailSeconds: 4,
  visibleTeams: { A: true, B: true, referee: true, unknown: true },
  teamColors: { A: "#EF4444", B: "#3B82F6" },
};

export const NEUTRAL_COLORS: Record<"referee" | "unknown", string> = { referee: "#FACC15", unknown: "#94A3B8" };

export function colorFor(team: TeamId, s: ViewSettings): string {
  return team === "A" || team === "B" ? s.teamColors[team] : NEUTRAL_COLORS[team];
}

/** Coach drawing tools. Every coordinate is in pitch metres, so drawings stay on the pitch. */
export type AnnotationKind = "arrow" | "line" | "zone" | "pen" | "text";

export interface Annotation {
  id: string;
  /** Video time (s) the drawing belongs to. */
  t: number;
  /** Missing on drawings saved before the toolbox existed: treated as an arrow. */
  kind?: AnnotationKind;
  from: [number, number];
  to: [number, number];
  /** Freehand stroke. */
  points?: [number, number][];
  text?: string;
  color: string;
  /** Visible for the whole clip instead of a few seconds around `t`. */
  pinned?: boolean;
}

/** A moment the coach marked on the timeline. */
export interface KeyMoment {
  id: string;
  t: number;
  title: string;
}

/** Everything the coach adds to an analysis; saved per video (server, or browser for the demo). */
export interface CoachBoard {
  annotations: Annotation[];
  moments: KeyMoment[];
}

/** Seconds before/after its moment that an unpinned drawing stays visible. */
export const ANNOTATION_WINDOW_S = 3;

export function annotationVisible(a: Annotation, time: number): boolean {
  return a.pinned === true || Math.abs(a.t - time) <= ANNOTATION_WINDOW_S;
}

/* ------------------------------------------------------------------ pitch */

export function drawPitchBase(ctx: CanvasRenderingContext2D, vp: PitchViewport, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  const [x0, y0] = pitchToPx(vp, -vp.padding, -vp.padding);
  const [x1, y1] = pitchToPx(vp, PITCH_LENGTH + vp.padding, PITCH_WIDTH + vp.padding);
  const grad = ctx.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, "#167451");
  grad.addColorStop(1, "#084637");
  ctx.fillStyle = grad;
  roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 10);
  ctx.fill();
  // mowing stripes
  ctx.fillStyle = "rgba(208,255,222,0.06)";
  for (let i = 0; i < 14; i += 2) {
    const [sx, sy] = pitchToPx(vp, (i * PITCH_LENGTH) / 14, 0);
    ctx.fillRect(sx, sy, (PITCH_LENGTH / 14) * vp.scale, PITCH_WIDTH * vp.scale);
  }
  ctx.strokeStyle = "rgba(228,255,245,0.85)";
  ctx.lineWidth = Math.max(1, 0.2 * vp.scale);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const pl of pitchMarkingPolylines(64)) {
    ctx.beginPath();
    pl.points.forEach(([x, y], i) => {
      const [px, py] = pitchToPx(vp, x, y);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    if (pl.closed) ctx.closePath();
    ctx.stroke();
  }
  // A soft edge keeps the touchlines distinct from the runoff.
  const [left, top] = pitchToPx(vp, 0, 0);
  const shade = ctx.createRadialGradient(w / 2, h / 2, 12 * vp.scale, w / 2, h / 2, 65 * vp.scale);
  shade.addColorStop(0, "rgba(0,25,32,0)");
  shade.addColorStop(1, "rgba(0,25,32,0.25)");
  ctx.fillStyle = shade;
  ctx.fillRect(left, top, PITCH_LENGTH * vp.scale, PITCH_WIDTH * vp.scale);
  // goals
  ctx.lineWidth = Math.max(1, 0.18 * vp.scale);
  for (const gx of [-PITCH.goalDepth, PITCH_LENGTH]) {
    const [gx0, gy0] = pitchToPx(vp, gx, PITCH_WIDTH / 2 - PITCH.goalWidth / 2);
    ctx.fillStyle = "rgba(225,255,250,0.22)";
    ctx.fillRect(gx0, gy0, PITCH.goalDepth * vp.scale, PITCH.goalWidth * vp.scale);
    ctx.strokeRect(gx0, gy0, PITCH.goalDepth * vp.scale, PITCH.goalWidth * vp.scale);
  }
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  for (const [sx, sy] of [[PITCH_LENGTH / 2, PITCH_WIDTH / 2], [PITCH.penaltySpotDistance, PITCH_WIDTH / 2], [PITCH_LENGTH - PITCH.penaltySpotDistance, PITCH_WIDTH / 2]]) {
    const [px, py] = pitchToPx(vp, sx, sy);
    ctx.beginPath();
    ctx.arc(px, py, Math.max(1.5, 0.3 * vp.scale), 0, Math.PI * 2);
    ctx.fill();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function arrow(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, head: number) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - head * Math.cos(a - 0.45), y1 - head * Math.sin(a - 0.45));
  ctx.lineTo(x1 - head * Math.cos(a + 0.45), y1 - head * Math.sin(a + 0.45));
  ctx.closePath();
  ctx.fill();
}

export interface PitchDrawInput {
  sample: SampledFrame;
  time: number;
  frameInterval: number;
  settings: ViewSettings;
  trackIndex: TrackIndex;
  selectedTrack: number | null;
  annotations: Annotation[];
  draft: Annotation | null;
  futurePitch: Map<number, [number, number]>;
}

const visible = (p: SampledPlayer, s: ViewSettings) => s.visibleTeams[p.team] !== false;

export function drawTactical(ctx: CanvasRenderingContext2D, vp: PitchViewport, w: number, h: number, input: PitchDrawInput) {
  const { sample, settings: s, time } = input;
  const R = Math.max(s.showIds ? 8 : 6, 1.23 * vp.scale);

  if (!sample.frame) {
    banner(ctx, w, h, "Outside the analysed clip");
    return;
  }
  if (!sample.calibrated) {
    ctx.fillStyle = "rgba(11,17,32,0.55)";
    ctx.fillRect(0, 0, w, h);
    banner(ctx, w, h, "Frame not calibrated — no pitch positions shown");
    return;
  }

  // trails
  if (s.showTrails) {
    for (const p of sample.players) {
      if (!visible(p, s)) continue;
      const segs = trailSegments(input.trackIndex.get(p.track_id), time, s.trailSeconds, input.frameInterval);
      const c = colorFor(p.team, s);
      for (const seg of segs) {
        for (let i = 1; i < seg.length; i++) {
          const a = 1 - (time - seg[i].t) / s.trailSeconds;
          const [x0, y0] = pitchToPx(vp, seg[i - 1].x, seg[i - 1].y);
          const [x1, y1] = pitchToPx(vp, seg[i].x, seg[i].y);
          ctx.strokeStyle = withAlpha(c, Math.max(0, Math.min(1, a)) * 0.75);
          ctx.lineWidth = Math.max(1.5, 0.35 * vp.scale);
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
      }
    }
  }

  // movement arrows (where each player will be shortly after; continuous tracks only)
  if (s.showArrows) {
    for (const p of sample.players) {
      if (!visible(p, s) || p.x === null || p.y === null) continue;
      const fut = input.futurePitch.get(p.track_id);
      if (!fut || Math.hypot(fut[0] - p.x, fut[1] - p.y) < 1.5) continue;
      const c = colorFor(p.team, s);
      const [x0, y0] = pitchToPx(vp, p.x, p.y);
      const [x1, y1] = pitchToPx(vp, fut[0], fut[1]);
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len <= R + 4) continue;
      const ux = (x1 - x0) / len;
      const uy = (y1 - y0) / len;
      ctx.strokeStyle = withAlpha(c, 0.95);
      ctx.fillStyle = withAlpha(c, 0.95);
      ctx.lineWidth = 2.5;
      arrow(ctx, x0 + ux * (R + 1), y0 + uy * (R + 1), x1, y1, 9);
    }
  }

  // players
  ctx.font = "bold " + Math.max(10, Math.round(R * 1.08)) + "px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const p of sample.players) {
    if (!visible(p, s) || p.x === null || p.y === null) continue;
    const [px, py] = pitchToPx(vp, p.x, p.y);
    const c = colorFor(p.team, s);
    ctx.shadowColor = withAlpha(c, 0.6);
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(px, py, R, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = "rgba(4,16,34,0.19)";
    ctx.fill();
    ctx.lineWidth = p.role === "goalkeeper" ? 2.5 : 1.5;
    ctx.strokeStyle = p.role === "goalkeeper" ? "#F8FAFC" : "rgba(255,255,255,0.85)";
    if (!p.observed) ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (input.selectedTrack === p.track_id) {
      ctx.beginPath();
      ctx.arc(px, py, R + 5, 0, Math.PI * 2);
      ctx.strokeStyle = "#FDE047";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (s.showIds) {
      const label = String(p.track_id);
      ctx.strokeStyle = "rgba(3,12,30,0.82)";
      ctx.lineWidth = 2;
      ctx.strokeText(label, px, py + 0.5, R * 1.65);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(label, px, py + 0.5, R * 1.65);
    }
  }
  ctx.shadowBlur = 0;

  // ball
  if (s.showBall && sample.ball && sample.ball.x !== null && sample.ball.y !== null) {
    const [bx, by] = pitchToPx(vp, sample.ball.x, sample.ball.y);
    const r = Math.max(4, 0.55 * vp.scale);
    ctx.globalAlpha = sample.ball.observed ? 1 : 0.55;
    ctx.shadowColor = "rgba(255,255,255,0.9)";
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#0B1120";
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // coach drawings
  for (const a of [...input.annotations, ...(input.draft ? [input.draft] : [])]) drawAnnotation(ctx, vp, a);
}

function banner(ctx: CanvasRenderingContext2D, w: number, h: number, text: string) {
  ctx.font = "500 13px var(--font-inter), ui-sans-serif, sans-serif";
  const tw = ctx.measureText(text).width + 28;
  ctx.fillStyle = "rgba(17,24,39,0.92)";
  roundRect(ctx, w / 2 - tw / 2, h / 2 - 18, tw, 36, 18);
  ctx.fill();
  ctx.strokeStyle = "rgba(245,158,11,0.5)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#FCD34D";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, h / 2 + 0.5);
}

/* ------------------------------------------------------------------ video overlay */

export interface VideoRect {
  x: number;
  y: number;
  w: number;
  h: number;
  sx: number; // scale from source px to display px
}

/** Rectangle actually occupied by an object-fit: contain video inside its element. */
export function containRect(elW: number, elH: number, vidW: number, vidH: number): VideoRect {
  if (!vidW || !vidH) return { x: 0, y: 0, w: elW, h: elH, sx: 1 };
  const s = Math.min(elW / vidW, elH / vidH);
  const w = vidW * s;
  const h = vidH * s;
  return { x: (elW - w) / 2, y: (elH - h) / 2, w, h, sx: s };
}

export function drawVideoOverlay(
  ctx: CanvasRenderingContext2D,
  rect: VideoRect,
  canvasW: number,
  canvasH: number,
  sample: SampledFrame,
  s: ViewSettings,
  selectedTrack: number | null,
  futureFeet: Map<number, [number, number]>,
) {
  ctx.clearRect(0, 0, canvasW, canvasH);
  if (!sample.frame) return;
  const map = (x: number, y: number): [number, number] => [rect.x + x * rect.sx, rect.y + y * rect.sx];
  ctx.font = "600 11px var(--font-mono-face), ui-monospace, monospace";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  for (const p of sample.players) {
    if (!visible(p, s) || !p.bbox) continue;
    const c = colorFor(p.team, s);
    const [x1, y1] = map(p.bbox[0], p.bbox[1]);
    const [x2, y2] = map(p.bbox[2], p.bbox[3]);
    const cx = (x1 + x2) / 2;
    const bw = x2 - x1;
    if (s.showVideoMarkers) {
      // broadcast-style ground ellipse
      ctx.beginPath();
      ctx.ellipse(cx, y2, Math.max(6, bw * 0.55), Math.max(2.5, bw * 0.2), 0, 0, Math.PI * 2);
      ctx.strokeStyle = c;
      ctx.lineWidth = 2;
      ctx.shadowColor = c;
      ctx.shadowBlur = 8;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = withAlpha(c, 0.18);
      ctx.fill();
    }
    if (s.showDetections) {
      ctx.strokeStyle = withAlpha(c, 0.9);
      ctx.lineWidth = selectedTrack === p.track_id ? 2.5 : 1.25;
      if (!p.observed) ctx.setLineDash([4, 3]); // bridged detection gap, not a detection
      ctx.strokeRect(x1, y1, bw, y2 - y1);
      ctx.setLineDash([]);
    }
    if (selectedTrack === p.track_id) {
      ctx.strokeStyle = "#38BDF8";
      ctx.lineWidth = 2;
      ctx.strokeRect(x1 - 3, y1 - 3, bw + 6, y2 - y1 + 6);
    }
    if (s.showIds) {
      const label = String(p.track_id);
      const tw = ctx.measureText(label).width + 8;
      ctx.fillStyle = c;
      roundRect(ctx, cx - tw / 2, y1 - 17, tw, 14, 4);
      ctx.fill();
      ctx.fillStyle = "white";
      ctx.fillText(label, cx, y1 - 9.5);
    }
    if (s.showArrows) {
      const fut = futureFeet.get(p.track_id);
      if (fut) {
        const [fx, fy] = map(fut[0], fut[1]);
        if (Math.hypot(fx - cx, fy - y2) > 8) {
          ctx.strokeStyle = withAlpha(c, 0.95);
          ctx.fillStyle = withAlpha(c, 0.95);
          ctx.lineWidth = 2.5;
          arrow(ctx, cx, y2, fx, fy, 9);
        }
      }
    }
  }

  if (s.showBall && sample.ball?.bbox) {
    ctx.globalAlpha = sample.ball.observed ? 1 : 0.55;
    const [x1, y1] = map(sample.ball.bbox[0], sample.ball.bbox[1]);
    const [x2, y2] = map(sample.ball.bbox[2], sample.ball.bbox[3]);
    ctx.beginPath();
    ctx.arc((x1 + x2) / 2, (y1 + y2) / 2, Math.max(7, (x2 - x1) * 0.9), 0, Math.PI * 2);
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 2;
    ctx.shadowColor = "white";
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }
}

function drawAnnotation(ctx: CanvasRenderingContext2D, vp: PitchViewport, a: Annotation) {
  const [x0, y0] = pitchToPx(vp, a.from[0], a.from[1]);
  const [x1, y1] = pitchToPx(vp, a.to[0], a.to[1]);
  ctx.save();
  ctx.strokeStyle = a.color;
  ctx.fillStyle = a.color;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  switch (a.kind ?? "arrow") {
    case "arrow":
      ctx.setLineDash([8, 6]);
      arrow(ctx, x0, y0, x1, y1, 12);
      break;
    case "line":
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      for (const [x, y] of [[x0, y0], [x1, y1]]) {
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case "zone": {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(4, Math.abs(x1 - x0) / 2), Math.max(4, Math.abs(y1 - y0) / 2), 0, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(a.color, 0.18);
      ctx.fill();
      ctx.setLineDash([7, 5]);
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }
    case "pen": {
      const pts = a.points ?? [a.from, a.to];
      ctx.beginPath();
      pts.forEach(([x, y], i) => {
        const [px, py] = pitchToPx(vp, x, y);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      break;
    }
    case "text": {
      const text = a.text ?? "";
      if (!text) break;
      ctx.font = "600 13px var(--font-inter), ui-sans-serif, sans-serif";
      const w = ctx.measureText(text).width + 16;
      const h = 22;
      ctx.fillStyle = withAlpha("#0B1120", 0.82);
      roundRect(ctx, x0 - w / 2, y0 - h / 2, w, h, 6);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = a.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x0, y0 + 0.5);
      break;
    }
  }
  ctx.restore();
}
