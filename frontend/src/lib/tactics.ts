import type { TacticalData, TeamId } from "@/types/tactical";
import type { SampledPlayer } from "./sampling";
import { PITCH_LENGTH } from "./pitch";

/**
 * Tactical metrics computed from the players VISIBLE in the current frame only.
 * Nothing here extrapolates players outside the camera view; every metric reports
 * how many players it is based on so the UI can label it accordingly.
 */

export type Pt = [number, number];

/** +1 → team attacks towards x = 105 (defends the left goal). -1 → the opposite. */
export type Direction = 1 | -1;

export interface TeamShape {
  team: "A" | "B";
  visible: number;
  centroid: Pt | null;
  /** Lateral extent (y) and depth (x) of the visible players, metres. */
  width: number | null;
  depth: number | null;
  hull: Pt[];
  /** x of the deepest visible outfield player (last-defender line). Null if < MIN_FOR_LINE visible. */
  defensiveLineX: number | null;
  /** Formation string such as "4-4-2"; only when enough outfield players are visible. */
  formation: string | null;
}

export const MIN_FOR_LINE = 3;
export const MIN_FOR_FORMATION = 9;

/** Andrew's monotone chain convex hull. */
export function convexHull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length <= 2) return pts;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/**
 * Infer each team's attacking direction from where its players spend the clip.
 * Returns null for a team if there is not enough calibrated data.
 */
export function inferDirections(data: TacticalData, overrides?: Record<number, TeamId>): Record<"A" | "B", Direction | null> {
  const sum = { A: 0, B: 0 };
  const n = { A: 0, B: 0 };
  for (const f of data.frames) {
    if (!f.calibration_valid) continue;
    for (const p of f.players) {
      const team = overrides?.[p.track_id] ?? p.team;
      if ((team === "A" || team === "B") && p.pitch_position) {
        sum[team] += p.pitch_position.x;
        n[team]++;
      }
    }
  }
  const meanA = n.A ? sum.A / n.A : null;
  const meanB = n.B ? sum.B / n.B : null;
  if (meanA !== null && meanB !== null) {
    return meanA <= meanB ? { A: 1, B: -1 } : { A: -1, B: 1 };
  }
  const guess = (m: number | null): Direction | null => (m === null ? null : m < PITCH_LENGTH / 2 ? 1 : -1);
  return { A: guess(meanA), B: guess(meanB) };
}

/** Group outfield players into lines by depth; returns e.g. "4-3-3". */
export function estimateFormation(depthsFromOwnGoal: number[], gap = 7): string | null {
  if (depthsFromOwnGoal.length < MIN_FOR_FORMATION) return null;
  const d = [...depthsFromOwnGoal].sort((a, b) => a - b);
  const lines: number[] = [1];
  for (let i = 1; i < d.length; i++) {
    if (d[i] - d[i - 1] > gap) lines.push(1);
    else lines[lines.length - 1]++;
  }
  if (lines.length < 2 || lines.length > 5) return null;
  return lines.join("-");
}

export function computeTeamShape(players: SampledPlayer[], team: "A" | "B", direction: Direction | null): TeamShape {
  const pts: Pt[] = [];
  const outfield: Pt[] = [];
  for (const p of players) {
    if (p.team !== team || p.x === null || p.y === null) continue;
    pts.push([p.x, p.y]);
    if (p.role !== "goalkeeper") outfield.push([p.x, p.y]);
  }
  const shape: TeamShape = {
    team,
    visible: pts.length,
    centroid: null,
    width: null,
    depth: null,
    hull: [],
    defensiveLineX: null,
    formation: null,
  };
  if (pts.length === 0) return shape;
  shape.centroid = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  if (pts.length >= 2) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    shape.depth = Math.max(...xs) - Math.min(...xs);
    shape.width = Math.max(...ys) - Math.min(...ys);
  }
  if (pts.length >= 3) shape.hull = convexHull(pts);
  if (direction !== null && outfield.length >= MIN_FOR_LINE) {
    // Remove a likely goalkeeper not flagged by role: an isolated deepest player near the own goal.
    let field = outfield;
    const depthOf = (p: Pt) => (direction === 1 ? p[0] : PITCH_LENGTH - p[0]);
    const sorted = [...field].sort((a, b) => depthOf(a) - depthOf(b));
    if (sorted.length >= 2 && depthOf(sorted[0]) < 18 && depthOf(sorted[1]) - depthOf(sorted[0]) > 12) field = sorted.slice(1);
    if (field.length >= MIN_FOR_LINE) {
      const deepest = field.reduce((best, p) => (depthOf(p) < depthOf(best) ? p : best));
      shape.defensiveLineX = deepest[0];
    }
    shape.formation = estimateFormation(field.map(depthOf));
  }
  return shape;
}
