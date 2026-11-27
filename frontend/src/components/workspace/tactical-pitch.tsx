"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Map as MapIcon } from "lucide-react";
import { useCanvasSize } from "@/hooks/use-canvas";
import { computePitchViewport, pxToPitch, pitchToPx, type PitchViewport } from "@/lib/pitch";
import { drawPitchBase, drawTactical, type Annotation, type ViewSettings } from "@/lib/render";
import type { TrackIndex } from "@/lib/sampling";
import type { FrameBus } from "./frame-bus";

export interface TacticalPitchHandle {
  snapshot(): HTMLCanvasElement | null;
}

interface Props {
  bus: FrameBus;
  settings: ViewSettings;
  trackIndex: TrackIndex;
  frameInterval: number;
  selectedTrack: number | null;
  onSelectTrack: (id: number | null) => void;
  annotations: Annotation[];
  annotateMode: boolean;
  annotationColor: string;
  onAddAnnotation: (a: Omit<Annotation, "id" | "t">) => void;
  badge?: React.ReactNode;
}

export const TacticalPitch = forwardRef<TacticalPitchHandle, Props>(function TacticalPitch(
  { bus, settings, trackIndex, frameInterval, selectedTrack, onSelectTrack, annotations, annotateMode, annotationColor, onAddAnnotation, badge },
  ref,
) {
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const vpRef = useRef<PitchViewport | null>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const live = useRef({ settings, trackIndex, frameInterval, selectedTrack, annotations, draft });
  const { canvasRef, size } = useCanvasSize();

  useEffect(() => {
    live.current = { settings, trackIndex, frameInterval, selectedTrack, annotations, draft };
    bus.redraw();
  }, [settings, trackIndex, frameInterval, selectedTrack, annotations, draft, bus]);

  // static pitch layer, re-rendered only on resize
  useEffect(() => {
    if (!size.w) return;
    const base = baseRef.current ?? document.createElement("canvas");
    baseRef.current = base;
    base.width = Math.round(size.w * size.dpr);
    base.height = Math.round(size.h * size.dpr);
    const ctx = base.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    const vp = computePitchViewport(size.w, size.h, 3);
    vpRef.current = vp;
    drawPitchBase(ctx, vp, size.w, size.h);
    bus.redraw();
  }, [size, bus]);

  useEffect(() => {
    return bus.register((d) => {
      const canvas = canvasRef.current;
      const vp = vpRef.current;
      const base = baseRef.current;
      if (!canvas || !vp || !base || !size.w) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(base, 0, 0);
      ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      const l = live.current;
      const visibleAnn = l.annotations.filter((a) => Math.abs(a.t - d.time) <= 3);
      drawTactical(ctx, vp, size.w, size.h, {
        sample: d.sample,
        time: d.time,
        frameInterval: l.frameInterval,
        settings: l.settings,
        trackIndex: l.trackIndex,
        shapes: d.shapes,
        selectedTrack: l.selectedTrack,
        annotations: visibleAnn,
        draft: l.draft,
        futurePitch: d.futurePitch,
      });
    });
  }, [bus, canvasRef, size]);

  useImperativeHandle(ref, () => ({ snapshot: () => canvasRef.current }), [canvasRef]);

  const toPitch = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] | null => {
    const vp = vpRef.current;
    const canvas = canvasRef.current;
    if (!vp || !canvas) return null;
    const r = canvas.getBoundingClientRect();
    return pxToPitch(vp, e.clientX - r.left, e.clientY - r.top);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = toPitch(e);
    if (!p) return;
    if (annotateMode) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraft({ id: "draft", t: 0, from: p, to: p, color: annotationColor });
      return;
    }
    const d = bus.current;
    const vp = vpRef.current;
    if (!d || !vp) return;
    const R = Math.max(8, 1.4 * vp.scale);
    const [cx, cy] = pitchToPx(vp, p[0], p[1]);
    let best: number | null = null;
    let bestD = Infinity;
    for (const pl of d.sample.players) {
      if (pl.x === null || pl.y === null) continue;
      const [px, py] = pitchToPx(vp, pl.x, pl.y);
      const dist = Math.hypot(px - cx, py - cy);
      if (dist < R && dist < bestD) {
        best = pl.track_id;
        bestD = dist;
      }
    }
    onSelectTrack(best);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draft) return;
    const p = toPitch(e);
    if (p) setDraft({ ...draft, to: p });
  };

  const onPointerUp = () => {
    if (draft && Math.hypot(draft.to[0] - draft.from[0], draft.to[1] - draft.from[1]) > 1.5) {
      onAddAnnotation({ from: draft.from, to: draft.to, color: draft.color });
    }
    setDraft(null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <MapIcon className="size-4 text-primary" />
          Tactical board
          {badge}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-muted">
          <Legend color={settings.teamColors.A} label="Team A" />
          <Legend color={settings.teamColors.B} label="Team B" />
          <Legend color="#FFFFFF" label="Ball" small />
        </div>
      </div>
      <div className="relative min-h-0 flex-1 bg-panel-2">
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 h-full w-full ${annotateMode ? "cursor-crosshair" : "cursor-pointer"}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          aria-label="2D tactical pitch"
        />
      </div>
    </div>
  );
});

function Legend({ color, label, small }: { color: string; label: string; small?: boolean }) {
  return (
    <span className="hidden items-center gap-1.5 sm:flex">
      <span className={`${small ? "size-2" : "size-2.5"} rounded-full ring-1 ring-white/40`} style={{ background: color }} />
      {label}
    </span>
  );
}
