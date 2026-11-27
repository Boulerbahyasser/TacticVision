import type { TeamId } from "@/types/tactical";
import { PITCH, PITCH_LENGTH, PITCH_WIDTH, pitchMarkingPolylines, pitchToPx, type PitchViewport } from "./pitch";
import { trailSegments, type SampledFrame, type SampledPlayer, type TrackIndex } from "./sampling";
import type { TeamShape } from "./tactics";
import { withAlpha } from "./utils";

/** Pure canvas drawing for the tactical board and the video overlay. */

export interface ViewSettings {
  showDetections: boolean;
  showVideoMarkers: boolean;
  showIds: boolean;
  showTrails: boolean;
  showFormations: boolean;
  showTeamLines: boolean;
  showShapes: boolean;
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
  showFormations: true,
  showTeamLines: true,
  showShapes: false,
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

export interface Annotation {
  id: string;
  t: number;
  from: [number, number];
  to: [number, number];
  color: string;
}

/* ------------------------------------------------------------------ pitch */

export function drawPitchBase(ctx: CanvasRenderingContext2D, vp: PitchViewport, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  const [x0, y0] = pitchToPx(vp, -vp.padding, -vp.padding);
  const [x1, y1] = pitchToPx(vp, PITCH_LENGTH + vp.padding, PITCH_WIDTH + vp.padding);
  const grad = ctx.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, "#14532d");
  grad.addColorStop(1, "#0e3a22");
  ctx.fillStyle = grad;
  roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 10);
  ctx.fill();
  // mowing stripes
  ctx.fillStyle = "rgba(255,255,255,0.035)";
  for (let i = 0; i < 14; i += 2) {
    const [sx, sy] = pitchToPx(vp, (i * PITCH_LENGTH) / 14, 0);
    ctx.fillRect(sx, sy, (PITCH_LENGTH / 14) * vp.scale, PITCH_WIDTH * vp.scale);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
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
  // goals
  ctx.lineWidth = Math.max(1, 0.18 * vp.scale);
  for (const gx of [-PITCH.goalDepth, PITCH_LENGTH]) {
    const [gx0, gy0] = pitchToPx(vp, gx, PITCH_WIDTH / 2 - PITCH.goalWidth / 2);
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
  shapes: TeamShape[];
  selectedTrack: number | null;
  annotations: Annotation[];
  draft: Annotation | null;
  futurePitch: Map<number, [number, number]>;
}

const visible = (p: SampledPlayer, s: ViewSettings) => s.visibleTeams[p.team] !== false;

export function drawTactical(ctx: CanvasRenderingContext2D, vp: PitchViewport, w: number, h: number, input: PitchDrawInput) {
  const { sample, settings: s, time } = input;
  const R = Math.max(6, 1.05 * vp.scale);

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

  // team shapes
  if (s.showShapes) {
    for (const sh of input.shapes) {
      if (!s.visibleTeams[sh.team] || sh.hull.length < 3) continue;
      const c = s.teamColors[sh.team];
      ctx.beginPath();
      sh.hull.forEach(([x, y], i) => {
        const [px, py] = pitchToPx(vp, x, y);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = withAlpha(c, 0.12);
      ctx.fill();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = withAlpha(c, 0.6);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // defensive (last-line) markers
  if (s.showTeamLines) {
    for (const sh of input.shapes) {
      if (!s.visibleTeams[sh.team] || sh.defensiveLineX === null) continue;
      const c = s.teamColors[sh.team];
      const [lx, ly0] = pitchToPx(vp, sh.defensiveLineX, 0);
      const [, ly1] = pitchToPx(vp, sh.defensiveLineX, PITCH_WIDTH);
      ctx.strokeStyle = withAlpha(c, 0.85);
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.moveTo(lx, ly0);
      ctx.lineTo(lx, ly1);
      ctx.stroke();
      ctx.setLineDash([]);
      pill(ctx, lx, ly0 + 4, "LAST LINE", c, "bottom");
    }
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
  ctx.font = `600 ${Math.max(9, Math.round(R * 0.95))}px var(--font-mono-face), ui-monospace, monospace`;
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
    ctx.lineWidth = p.role === "goalkeeper" ? 2.5 : 1.5;
    ctx.strokeStyle = p.role === "goalkeeper" ? "#F8FAFC" : "rgba(255,255,255,0.85)";
    if (!p.observed) ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (input.selectedTrack === p.track_id) {
      ctx.beginPath();
      ctx.arc(px, py, R + 5, 0, Math.PI * 2);
      ctx.strokeStyle = "#38BDF8";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (s.showIds && R >= 7) {
      ctx.fillStyle = "white";
      ctx.fillText(String(p.track_id), px, py + 0.5);
    }
  }
  ctx.shadowBlur = 0;

  // ball
  if (s.showBall && sample.ball && sample.ball.x !== null && sample.ball.y !== null) {
    const [bx, by] = pitchToPx(vp, sample.ball.x, sample.ball.y);
    const r = Math.max(4, 0.55 * vp.scale);
    ctx.shadowColor = "rgba(255,255,255,0.9)";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#0B1120";
    ctx.stroke();
  }

  // formations (labels at the team's own-goal side)
  if (s.showFormations) {
    for (const sh of input.shapes) {
      if (!s.visibleTeams[sh.team] || !sh.formation || !sh.centroid) continue;
      const [cx] = pitchToPx(vp, sh.centroid[0], 0);
      const [, by] = pitchToPx(vp, 0, PITCH_WIDTH);
      pill(ctx, cx, by - 4, `${sh.formation} · est.`, s.teamColors[sh.team], "top");
    }
  }

  // annotations
  for (const a of [...input.annotations, ...(input.draft ? [input.draft] : [])]) {
    const [x0, y0] = pitchToPx(vp, a.from[0], a.from[1]);
    const [x1, y1] = pitchToPx(vp, a.to[0], a.to[1]);
    ctx.strokeStyle = a.color;
    ctx.fillStyle = a.color;
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    arrow(ctx, x0, y0, x1, y1, 12);
    ctx.setLineDash([]);
  }
}

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string, anchor: "top" | "bottom") {
  ctx.font = "600 10px var(--font-inter), ui-sans-serif, sans-serif";
  const w = ctx.measureText(text).width + 12;
  const h = 16;
  const top = anchor === "top" ? y - h : y;
  ctx.fillStyle = withAlpha("#0B1120", 0.85);
  roundRect(ctx, x - w / 2, top, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = withAlpha(color, 0.8);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#F8FAFC";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, top + h / 2 + 0.5);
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
      ctx.strokeRect(x1, y1, bw, y2 - y1);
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
  }
}
