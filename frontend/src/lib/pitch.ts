/** Standard pitch geometry (IFAB), metres. Mirrors backend/app/vision/calibration/pitch_model.py */
export const PITCH_LENGTH = 105;
export const PITCH_WIDTH = 68;

export const PITCH = {
  length: PITCH_LENGTH,
  width: PITCH_WIDTH,
  centerCircleRadius: 9.15,
  penaltyAreaDepth: 16.5,
  penaltyAreaWidth: 40.32,
  goalAreaDepth: 5.5,
  goalAreaWidth: 18.32,
  penaltySpotDistance: 11,
  goalWidth: 7.32,
  goalDepth: 2,
  cornerArcRadius: 1,
} as const;

export interface PitchLandmark {
  id: string;
  label: string;
  x: number;
  y: number;
}

const cy = PITCH_WIDTH / 2;
const paTop = cy - PITCH.penaltyAreaWidth / 2;
const paBottom = cy + PITCH.penaltyAreaWidth / 2;
const gaTop = cy - PITCH.goalAreaWidth / 2;
const gaBottom = cy + PITCH.goalAreaWidth / 2;
const arcDy = Math.sqrt(PITCH.centerCircleRadius ** 2 - (PITCH.penaltyAreaDepth - PITCH.penaltySpotDistance) ** 2);

function side(prefix: "L" | "R", name: string, x: number, y: number): PitchLandmark {
  const mx = prefix === "L" ? x : PITCH_LENGTH - x;
  return { id: `${prefix}_${name}`, label: `${prefix === "L" ? "Left" : "Right"} ${name.replace(/_/g, " ")}`, x: mx, y };
}

/** Well-defined, visually identifiable points used for manual calibration. */
export const PITCH_LANDMARKS: PitchLandmark[] = [
  { id: "corner_TL", label: "Corner top-left", x: 0, y: 0 },
  { id: "corner_TR", label: "Corner top-right", x: PITCH_LENGTH, y: 0 },
  { id: "corner_BL", label: "Corner bottom-left", x: 0, y: PITCH_WIDTH },
  { id: "corner_BR", label: "Corner bottom-right", x: PITCH_LENGTH, y: PITCH_WIDTH },
  { id: "half_top", label: "Halfway line top", x: PITCH_LENGTH / 2, y: 0 },
  { id: "half_bottom", label: "Halfway line bottom", x: PITCH_LENGTH / 2, y: PITCH_WIDTH },
  { id: "center_spot", label: "Centre spot", x: PITCH_LENGTH / 2, y: cy },
  { id: "circle_top", label: "Centre circle top", x: PITCH_LENGTH / 2, y: cy - PITCH.centerCircleRadius },
  { id: "circle_bottom", label: "Centre circle bottom", x: PITCH_LENGTH / 2, y: cy + PITCH.centerCircleRadius },
  { id: "circle_left", label: "Centre circle left", x: PITCH_LENGTH / 2 - PITCH.centerCircleRadius, y: cy },
  { id: "circle_right", label: "Centre circle right", x: PITCH_LENGTH / 2 + PITCH.centerCircleRadius, y: cy },
  ...(["L", "R"] as const).flatMap((p) => [
    side(p, "box_goalline_top", 0, paTop),
    side(p, "box_corner_top", PITCH.penaltyAreaDepth, paTop),
    side(p, "box_corner_bottom", PITCH.penaltyAreaDepth, paBottom),
    side(p, "box_goalline_bottom", 0, paBottom),
    side(p, "six_goalline_top", 0, gaTop),
    side(p, "six_corner_top", PITCH.goalAreaDepth, gaTop),
    side(p, "six_corner_bottom", PITCH.goalAreaDepth, gaBottom),
    side(p, "six_goalline_bottom", 0, gaBottom),
    side(p, "penalty_spot", PITCH.penaltySpotDistance, cy),
    side(p, "arc_top", PITCH.penaltyAreaDepth, cy - arcDy),
    side(p, "arc_bottom", PITCH.penaltyAreaDepth, cy + arcDy),
  ]),
];

/** Line segments + circles describing the pitch markings, for drawing overlays/previews. */
export interface PitchPolyline {
  points: [number, number][];
  closed?: boolean;
}

export function pitchMarkingPolylines(arcSegments = 48): PitchPolyline[] {
  const L = PITCH_LENGTH;
  const W = PITCH_WIDTH;
  const lines: PitchPolyline[] = [
    { points: [[0, 0], [L, 0], [L, W], [0, W]], closed: true },
    { points: [[L / 2, 0], [L / 2, W]] },
  ];
  const circle = (cx: number, cyy: number, r: number, a0 = 0, a1 = Math.PI * 2): [number, number][] => {
    const pts: [number, number][] = [];
    for (let i = 0; i <= arcSegments; i++) {
      const a = a0 + ((a1 - a0) * i) / arcSegments;
      pts.push([cx + r * Math.cos(a), cyy + r * Math.sin(a)]);
    }
    return pts;
  };
  lines.push({ points: circle(L / 2, cy, PITCH.centerCircleRadius) });
  for (const left of [true, false]) {
    const gx = left ? 0 : L;
    const dir = left ? 1 : -1;
    lines.push({ points: [[gx, paTop], [gx + dir * PITCH.penaltyAreaDepth, paTop], [gx + dir * PITCH.penaltyAreaDepth, paBottom], [gx, paBottom]] });
    lines.push({ points: [[gx, gaTop], [gx + dir * PITCH.goalAreaDepth, gaTop], [gx + dir * PITCH.goalAreaDepth, gaBottom], [gx, gaBottom]] });
    const spotX = gx + dir * PITCH.penaltySpotDistance;
    const half = Math.acos((PITCH.penaltyAreaDepth - PITCH.penaltySpotDistance) / PITCH.centerCircleRadius);
    const base = left ? 0 : Math.PI;
    lines.push({ points: circle(spotX, cy, PITCH.centerCircleRadius, base - half, base + half) });
  }
  return lines;
}

/** Maps pitch metres to a pixel rectangle while preserving aspect ratio (centered, like SVG "meet"). */
export interface PitchViewport {
  scale: number;
  offsetX: number;
  offsetY: number;
  padding: number;
}

export function computePitchViewport(width: number, height: number, padding = 4): PitchViewport {
  const totalW = PITCH_LENGTH + padding * 2;
  const totalH = PITCH_WIDTH + padding * 2;
  const scale = Math.max(0, Math.min(width / totalW, height / totalH));
  const offsetX = (width - totalW * scale) / 2 + padding * scale;
  const offsetY = (height - totalH * scale) / 2 + padding * scale;
  return { scale, offsetX, offsetY, padding };
}

export function pitchToPx(vp: PitchViewport, x: number, y: number): [number, number] {
  return [vp.offsetX + x * vp.scale, vp.offsetY + y * vp.scale];
}

export function pxToPitch(vp: PitchViewport, px: number, py: number): [number, number] {
  return [(px - vp.offsetX) / vp.scale, (py - vp.offsetY) / vp.scale];
}
