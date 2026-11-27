import * as React from "react";
import { PITCH, PITCH_LENGTH as L, PITCH_WIDTH as W } from "@/lib/pitch";

/**
 * Accurate 105x68 m pitch as SVG (1 user unit = 1 metre). Children are drawn in pitch
 * coordinates, so overlays can use metres directly.
 */
export function PitchSvg({
  children,
  className,
  padding = 4,
  stripes = true,
  lineColor = "rgba(255,255,255,0.78)",
  ...rest
}: React.SVGProps<SVGSVGElement> & { padding?: number; stripes?: boolean; lineColor?: string }) {
  const cy = W / 2;
  const paT = cy - PITCH.penaltyAreaWidth / 2;
  const gaT = cy - PITCH.goalAreaWidth / 2;
  const arcHalf = Math.acos((PITCH.penaltyAreaDepth - PITCH.penaltySpotDistance) / PITCH.centerCircleRadius);
  const arcDy = PITCH.centerCircleRadius * Math.sin(arcHalf);
  const stroke = { stroke: lineColor, strokeWidth: 0.22, fill: "none" } as const;
  const id = React.useId().replace(/:/g, "");

  return (
    <svg viewBox={`${-padding} ${-padding} ${L + padding * 2} ${W + padding * 2}`} className={className} preserveAspectRatio="xMidYMid meet" {...rest}>
      <defs>
        <linearGradient id={`turf-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#14532d" />
          <stop offset="1" stopColor="#0f3d24" />
        </linearGradient>
        <radialGradient id={`vig-${id}`} cx="0.5" cy="0.5" r="0.75">
          <stop offset="0.6" stopColor="black" stopOpacity="0" />
          <stop offset="1" stopColor="black" stopOpacity="0.35" />
        </radialGradient>
      </defs>
      <rect x={-padding} y={-padding} width={L + padding * 2} height={W + padding * 2} rx={2.5} fill={`url(#turf-${id})`} />
      {stripes &&
        Array.from({ length: 14 }).map((_, i) =>
          i % 2 === 0 ? <rect key={i} x={(i * L) / 14} y={0} width={L / 14} height={W} fill="white" opacity={0.035} /> : null,
        )}
      <rect x={-padding} y={-padding} width={L + padding * 2} height={W + padding * 2} rx={2.5} fill={`url(#vig-${id})`} />

      <g {...stroke} strokeLinecap="round" strokeLinejoin="round">
        <rect x={0} y={0} width={L} height={W} />
        <line x1={L / 2} y1={0} x2={L / 2} y2={W} />
        <circle cx={L / 2} cy={cy} r={PITCH.centerCircleRadius} />
        {[0, 1].map((side) => {
          const gx = side === 0 ? 0 : L;
          const d = side === 0 ? 1 : -1;
          const spot = gx + d * PITCH.penaltySpotDistance;
          const boxX = gx + d * PITCH.penaltyAreaDepth;
          return (
            <g key={side}>
              <rect x={Math.min(gx, boxX)} y={paT} width={PITCH.penaltyAreaDepth} height={PITCH.penaltyAreaWidth} />
              <rect x={Math.min(gx, gx + d * PITCH.goalAreaDepth)} y={gaT} width={PITCH.goalAreaDepth} height={PITCH.goalAreaWidth} />
              <path d={`M ${boxX} ${cy - arcDy} A ${PITCH.centerCircleRadius} ${PITCH.centerCircleRadius} 0 0 ${side === 0 ? 1 : 0} ${boxX} ${cy + arcDy}`} />
              <rect x={side === 0 ? -PITCH.goalDepth : L} y={cy - PITCH.goalWidth / 2} width={PITCH.goalDepth} height={PITCH.goalWidth} strokeWidth={0.18} />
              <circle cx={spot} cy={cy} r={0.3} fill={lineColor} stroke="none" />
            </g>
          );
        })}
        <circle cx={L / 2} cy={cy} r={0.3} fill={lineColor} stroke="none" />
        {[
          [0, 0, 0, 90],
          [L, 0, 90, 180],
          [L, W, 180, 270],
          [0, W, 270, 360],
        ].map(([x, y, a0, a1], i) => {
          const r = PITCH.cornerArcRadius;
          const p0 = [x + r * Math.cos((a0 * Math.PI) / 180), y + r * Math.sin((a0 * Math.PI) / 180)];
          const p1 = [x + r * Math.cos((a1 * Math.PI) / 180), y + r * Math.sin((a1 * Math.PI) / 180)];
          return <path key={i} d={`M ${p0[0]} ${p0[1]} A ${r} ${r} 0 0 1 ${p1[0]} ${p1[1]}`} />;
        })}
      </g>
      {children}
    </svg>
  );
}
