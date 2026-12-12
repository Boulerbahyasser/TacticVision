"use client";

import { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, Rewind, FastForward } from "lucide-react";
import { useClock } from "@/hooks/use-sync-engine";
import type { SyncEngine } from "@/lib/sync";
import { stepFrame } from "@/lib/sync";
import { pauseVideo, seekVideo, setPlaybackRate, togglePlay } from "@/lib/media";
import type { TacticalData } from "@/types/tactical";
import type { KeyMoment } from "@/lib/render";
import { cn, formatTime } from "@/lib/utils";
import { Tip } from "@/components/ui/controls";

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2] as const;

interface Segment {
  start: number;
  end: number;
  calibrated: boolean;
}

/** Contiguous runs of analysed frames, split by calibration state and gaps. */
export function coverageSegments(data: TacticalData): Segment[] {
  const out: Segment[] = [];
  const interval = data.frame_interval || 1 / data.fps;
  for (const f of data.frames) {
    const last = out[out.length - 1];
    if (last && last.calibrated === f.calibration_valid && f.timestamp - last.end <= interval * 1.5 + 1e-6) {
      last.end = f.timestamp;
    } else {
      out.push({ start: f.timestamp, end: f.timestamp, calibrated: f.calibration_valid });
    }
  }
  return out.map((s) => ({ ...s, end: s.end + interval }));
}

export function Timeline({ engine, video, data, moments = [] }: { engine: SyncEngine | null; video: HTMLVideoElement | null; data: TacticalData; moments?: KeyMoment[] }) {
  const clock = useClock(engine);
  const barRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const dragging = useRef(false);
  const duration = clock.duration || data.duration;
  const segments = useMemo(() => coverageSegments(data), [data]);

  const seekTo = (t: number) => seekVideo(video, Math.max(0, Math.min(duration, t)));
  const timeAt = (clientX: number) => {
    const r = barRef.current?.getBoundingClientRect();
    if (!r) return 0;
    return ((clientX - r.left) / r.width) * duration;
  };
  const toggle = () => togglePlay(video);
  const step = (dir: 1 | -1) => {
    pauseVideo(video);
    seekVideo(video, stepFrame(clock.time, data.fps, dir, duration));
  };
  const pct = (t: number) => `${duration ? (t / duration) * 100 : 0}%`;

  return (
    <div className="rounded-2xl border border-line bg-panel px-4 py-3">
      <div
        ref={barRef}
        className="group relative h-6 cursor-pointer touch-none select-none"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          seekTo(timeAt(e.clientX));
        }}
        onPointerMove={(e) => {
          setHover(timeAt(e.clientX));
          if (dragging.current) seekTo(timeAt(e.clientX));
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerLeave={() => setHover(null)}
        role="slider"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={clock.time}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") seekTo(clock.time - 1);
          if (e.key === "ArrowRight") seekTo(clock.time + 1);
        }}
      >
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-white/8">
          {segments.map((s, i) => (
            <div
              key={i}
              className={cn("absolute inset-y-0", s.calibrated ? "bg-primary/35" : "bg-warn/40")}
              style={{ left: pct(s.start), width: `calc(${pct(s.end)} - ${pct(s.start)})` }}
            />
          ))}
          <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-primary to-accent" style={{ width: pct(clock.time) }} />
        </div>
        <div
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary shadow-[0_0_0_4px_rgba(34,197,94,0.25)] transition-transform group-hover:scale-110"
          style={{ left: pct(clock.time) }}
        />
        {moments.map((m) => (
          <button
            key={m.id}
            type="button"
            title={`${formatTime(m.t, true)} · ${m.title}`}
            aria-label={`Key moment: ${m.title}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              seekTo(m.t);
            }}
            className="absolute top-1/2 z-10 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border border-bg bg-warn shadow transition-transform hover:scale-125"
            style={{ left: pct(m.t) }}
          />
        ))}
        {hover !== null && (
          <div className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-fg" style={{ left: pct(hover) }}>
            {formatTime(hover, true)}
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Tip label="Back 5 s">
            <button className="ctl" onClick={() => seekTo(clock.time - 5)} aria-label="Back 5 seconds">
              <Rewind className="size-4" />
            </button>
          </Tip>
          <Tip label="Previous frame (,)">
            <button className="ctl" onClick={() => step(-1)} aria-label="Previous frame">
              <ChevronLeft className="size-4" />
            </button>
          </Tip>
          <button
            onClick={toggle}
            className="mx-1 grid size-10 place-items-center rounded-full bg-primary text-primary-fg shadow-[0_6px_24px_-8px_rgba(34,197,94,0.8)] transition-transform hover:scale-105"
            aria-label={clock.paused ? "Play" : "Pause"}
          >
            {clock.paused ? <Play className="size-4 translate-x-px fill-current" /> : <Pause className="size-4 fill-current" />}
          </button>
          <Tip label="Next frame (.)">
            <button className="ctl" onClick={() => step(1)} aria-label="Next frame">
              <ChevronRight className="size-4" />
            </button>
          </Tip>
          <Tip label="Forward 5 s">
            <button className="ctl" onClick={() => seekTo(clock.time + 5)} aria-label="Forward 5 seconds">
              <FastForward className="size-4" />
            </button>
          </Tip>
          <div className="ml-3 font-mono text-sm tabular text-fg">
            {formatTime(clock.time, true)}
            <span className="text-subtle"> / {formatTime(duration)}</span>
          </div>
          <div className="ml-3 hidden font-mono text-[11px] text-subtle md:block">frame {Math.floor(clock.time * data.fps + 1e-6)}</div>
        </div>

        <div className="flex items-center gap-4">
          <div className="hidden items-center gap-3 text-[11px] text-muted lg:flex">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-4 rounded-full bg-primary/50" /> calibrated
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-4 rounded-full bg-warn/50" /> uncalibrated
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-4 rounded-full bg-white/10" /> not analysed
            </span>
          </div>
          <div className="flex items-center rounded-lg border border-line bg-bg/60 p-0.5" role="group" aria-label="Playback speed">
            {SPEEDS.map((s) => (
              <button
                key={s}
                onClick={() => setPlaybackRate(video, s)}
                className={cn(
                  "rounded-md px-2 py-1 font-mono text-[11px] transition-colors",
                  clock.rate === s ? "bg-primary/15 text-primary" : "text-muted hover:text-fg",
                )}
              >
                {s}×
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
