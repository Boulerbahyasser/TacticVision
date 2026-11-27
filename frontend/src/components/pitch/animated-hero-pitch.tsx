"use client";

import { motion } from "framer-motion";
import { PitchSvg } from "./pitch-svg";

/** Decorative looping tactical animation for the landing page (purely illustrative). */
const DURATION = 9;

const RED: [number, number][][] = [
  [[6, 34], [7, 34], [6, 34]],
  [[20, 12], [28, 14], [20, 12]],
  [[18, 27], [25, 28], [18, 27]],
  [[18, 41], [25, 40], [18, 41]],
  [[20, 56], [28, 54], [20, 56]],
  [[36, 14], [48, 18], [36, 14]],
  [[34, 29], [46, 30], [34, 29]],
  [[34, 40], [45, 42], [34, 40]],
  [[36, 54], [50, 52], [36, 54]],
  [[48, 27], [62, 24], [48, 27]],
  [[48, 42], [64, 40], [48, 42]],
];
const BLUE: [number, number][][] = RED.map((path) => path.map(([x, y]) => [105 - x - 4, 68 - y] as [number, number]));
const BALL: [number, number][] = [[34, 29], [36, 54], [48, 42], [64, 40], [62, 24], [48, 27], [34, 29]];

function Player({ path, color, delay }: { path: [number, number][]; color: string; delay: number }) {
  return (
    <motion.circle
      r={1.55}
      fill={color}
      stroke="white"
      strokeWidth={0.32}
      initial={{ cx: path[0][0], cy: path[0][1] }}
      animate={{ cx: path.map((p) => p[0]), cy: path.map((p) => p[1]) }}
      transition={{ duration: DURATION, repeat: Infinity, ease: "easeInOut", delay }}
      style={{ filter: `drop-shadow(0 0 1.2px ${color})` }}
    />
  );
}

export function AnimatedHeroPitch() {
  return (
    <div className="relative">
      <div className="absolute -inset-8 rounded-[2rem] bg-gradient-to-tr from-primary/20 via-transparent to-accent/20 blur-3xl" />
      <div className="relative overflow-hidden rounded-2xl border border-line-strong bg-panel/80 p-3 shadow-2xl backdrop-blur">
        <div className="mb-2 flex items-center justify-between px-1 text-[11px]">
          <span className="flex items-center gap-2 font-medium text-fg">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-primary" />
            </span>
            Tactical board
          </span>
          <span className="font-mono text-subtle">illustration</span>
        </div>
        <PitchSvg className="w-full">
          {/* team shape */}
          <motion.line
            y1={0}
            y2={68}
            stroke="#3B82F6"
            strokeWidth={0.3}
            strokeDasharray="1.6 1.2"
            initial={{ x1: 80, x2: 80 }}
            animate={{ x1: [80, 70, 80], x2: [80, 70, 80] }}
            transition={{ duration: DURATION, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.path
            d="M 48 27 Q 56 18 62 24"
            fill="none"
            stroke="#FACC15"
            strokeWidth={0.35}
            strokeDasharray="1.2 1"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: [0, 1, 1], opacity: [0, 1, 0] }}
            transition={{ duration: 3, repeat: Infinity, repeatDelay: 1.5 }}
          />
          {RED.map((p, i) => (
            <Player key={`r${i}`} path={p} color="#EF4444" delay={i * 0.04} />
          ))}
          {BLUE.map((p, i) => (
            <Player key={`b${i}`} path={p} color="#3B82F6" delay={i * 0.04} />
          ))}
          <motion.circle
            r={0.8}
            fill="white"
            initial={{ cx: BALL[0][0], cy: BALL[0][1] }}
            animate={{ cx: BALL.map((p) => p[0]), cy: BALL.map((p) => p[1]) }}
            transition={{ duration: DURATION, repeat: Infinity, ease: "easeInOut" }}
            style={{ filter: "drop-shadow(0 0 1px white)" }}
          />
        </PitchSvg>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center text-[10px]">
          {[
            ["Width", "48.2 m"],
            ["Last line", "x 24.6"],
            ["Shape", "4-4-2"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-line bg-bg/60 py-1.5">
              <div className="font-mono text-xs text-fg">{v}</div>
              <div className="uppercase tracking-wider text-subtle">{k}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
