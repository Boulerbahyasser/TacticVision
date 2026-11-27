"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Crosshair, Loader2, Trash2, Undo2 } from "lucide-react";
import type { CalibrationAnchor, CalibrationPoint } from "@/types/api";
import { PitchSvg } from "@/components/pitch/pitch-svg";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useCanvasSize } from "@/hooks/use-canvas";
import { applyHomography, computeHomography, invert3, meanReprojectionError, type Pt } from "@/lib/homography";
import { PITCH_LANDMARKS, pitchMarkingPolylines } from "@/lib/pitch";
import { containRect } from "@/lib/render";
import { cn, formatTime } from "@/lib/utils";

interface Pair {
  landmarkId: string;
  image: Pt;
  pitch: Pt;
}

interface Props {
  videoSrc: string;
  videoSize: { width: number; height: number };
  anchors: CalibrationAnchor[];
  initialTime: number;
  onSave: (timestamp: number, points: CalibrationPoint[]) => Promise<void>;
  onClear: () => Promise<void>;
}

export function CalibrationEditor({ videoSrc, videoSize, anchors, initialTime, onSave, onClear }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(initialTime);
  const [duration, setDuration] = useState(0);
  const [active, setActive] = useState<string | null>("center_spot");
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const { canvasRef, size } = useCanvasSize();

  // pitch -> image homography from the current pairs (live preview)
  const fit = useMemo(() => {
    if (pairs.length < 4) return null;
    const H = computeHomography(
      pairs.map((p) => p.pitch),
      pairs.map((p) => p.image),
    );
    if (!H) return null;
    const Hinv = invert3(H);
    const err = Hinv ? meanReprojectionError(Hinv, pairs.map((p) => p.image), pairs.map((p) => p.pitch)) : Infinity;
    return { H, err };
  }, [pairs]);

  // draw clicked points + projected pitch model over the frame
  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !size.w) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    const rect = containRect(size.w, size.h, videoSize.width, videoSize.height);
    const toScreen = ([x, y]: Pt): Pt => [rect.x + x * rect.sx, rect.y + y * rect.sx];
    if (fit) {
      ctx.strokeStyle = fit.err < 1.0 ? "rgba(34,197,94,0.9)" : "rgba(245,158,11,0.9)";
      ctx.lineWidth = 1.5;
      for (const pl of pitchMarkingPolylines(48)) {
        ctx.beginPath();
        let started = false;
        for (const pt of [...pl.points, ...(pl.closed ? [pl.points[0]] : [])]) {
          const img = applyHomography(fit.H, pt);
          if (!img || Math.abs(img[0]) > 1e5 || Math.abs(img[1]) > 1e5) {
            started = false;
            continue;
          }
          const [sx, sy] = toScreen(img);
          if (!started) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
          started = true;
        }
        ctx.stroke();
      }
    }
    ctx.font = "600 11px ui-monospace, monospace";
    pairs.forEach((p, i) => {
      const [sx, sy] = toScreen(p.image);
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(56,189,248,0.25)";
      ctx.fill();
      ctx.strokeStyle = "#38BDF8";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx - 10, sy);
      ctx.lineTo(sx + 10, sy);
      ctx.moveTo(sx, sy - 10);
      ctx.lineTo(sx, sy + 10);
      ctx.stroke();
      ctx.fillStyle = "#F8FAFC";
      ctx.fillText(String(i + 1), sx + 9, sy - 9);
    });
  }, [pairs, fit, size, canvasRef, videoSize, time]);

  const onFrameClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!active) return;
    const r = e.currentTarget.getBoundingClientRect();
    const rect = containRect(r.width, r.height, videoSize.width, videoSize.height);
    const x = (e.clientX - r.left - rect.x) / rect.sx;
    const y = (e.clientY - r.top - rect.y) / rect.sx;
    if (x < 0 || y < 0 || x > videoSize.width || y > videoSize.height) return;
    const lm = PITCH_LANDMARKS.find((l) => l.id === active)!;
    setPairs((ps) => [...ps.filter((p) => p.landmarkId !== active), { landmarkId: active, image: [x, y], pitch: [lm.x, lm.y] }]);
    // advance to the next unused landmark of the same area for speed
    setActive(null);
    setMessage(null);
  };

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      await onSave(
        videoRef.current?.currentTime ?? time,
        pairs.map((p) => ({ image: p.image, pitch: p.pitch, label: p.landmarkId })),
      );
      setPairs([]);
      setMessage({ kind: "ok", text: "Calibration anchor saved. Add more anchors at other moments if the camera moves a lot." });
    } catch (e) {
      setMessage({ kind: "err", text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const used = new Set(pairs.map((p) => p.landmarkId));

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="space-y-3">
        <div className="relative aspect-video overflow-hidden rounded-xl border border-line bg-black">
          <video
            ref={videoRef}
            src={videoSrc}
            className="absolute inset-0 h-full w-full object-contain"
            preload="auto"
            muted
            playsInline
            onLoadedMetadata={(e) => {
              setDuration(e.currentTarget.duration);
              e.currentTarget.currentTime = initialTime;
            }}
            onSeeked={(e) => setTime(e.currentTarget.currentTime)}
          />
          <canvas ref={canvasRef} onClick={onFrameClick} className={cn("absolute inset-0 h-full w-full", active ? "cursor-crosshair" : "cursor-default")} />
          {active && (
            <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-lg bg-bg/85 px-2.5 py-1.5 text-xs text-fg backdrop-blur">
              <Crosshair className="size-3.5 text-accent" /> Click: {PITCH_LANDMARKS.find((l) => l.id === active)?.label}
            </div>
          )}
        </div>
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.04}
            value={time}
            onChange={(e) => {
              const t = Number(e.target.value);
              setTime(t);
              if (videoRef.current) videoRef.current.currentTime = t;
              setPairs([]);
            }}
            className="w-full accent-[#22C55E]"
            aria-label="Calibration frame time"
          />
          <span className="w-20 text-right font-mono text-xs text-muted">{formatTime(time, true)}</span>
        </div>
        <p className="text-xs text-muted">
          Pick a frame where pitch markings are clearly visible. Changing the frame clears unsaved points. Players and ads are irrelevant — only use
          painted lines.
        </p>
      </div>

      <div className="space-y-3">
        <div className="rounded-xl border border-line bg-panel-2 p-2">
          <PitchSvg className="w-full">
            {PITCH_LANDMARKS.map((l) => (
              <g key={l.id} onClick={() => setActive(l.id)} className="cursor-pointer">
                <circle cx={l.x} cy={l.y} r={2.2} fill="transparent" />
                <circle
                  cx={l.x}
                  cy={l.y}
                  r={active === l.id ? 1.6 : 1.1}
                  fill={used.has(l.id) ? "#38BDF8" : active === l.id ? "#22C55E" : "rgba(255,255,255,0.25)"}
                  stroke={active === l.id ? "#22C55E" : "rgba(255,255,255,0.8)"}
                  strokeWidth={0.3}
                />
              </g>
            ))}
          </PitchSvg>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted">
            {pairs.length} point{pairs.length === 1 ? "" : "s"} · need ≥ 4 (6+ recommended, spread out)
          </span>
          {fit && (
            <Badge variant={fit.err < 0.5 ? "success" : fit.err < 1.5 ? "warn" : "danger"}>
              fit error {fit.err.toFixed(2)} m
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={save} disabled={!fit || saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Check />} Save anchor at {formatTime(time, true)}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPairs((p) => p.slice(0, -1))} disabled={!pairs.length}>
            <Undo2 /> Undo
          </Button>
        </div>
        {message && <p className={cn("text-xs", message.kind === "ok" ? "text-primary" : "text-danger")}>{message.text}</p>}

        <div className="rounded-xl border border-line p-3">
          <div className="mb-2 flex items-center justify-between text-xs font-medium">
            Saved anchors
            {anchors.length > 0 && (
              <button onClick={() => void onClear()} className="flex items-center gap-1 text-muted hover:text-danger">
                <Trash2 className="size-3" /> Clear
              </button>
            )}
          </div>
          {anchors.length === 0 ? (
            <p className="text-xs text-subtle">None yet. Without calibration, the pipeline still detects and tracks players, but cannot place them on the 2D pitch.</p>
          ) : (
            <ul className="space-y-1 font-mono text-[11px] text-muted">
              {anchors.map((a) => (
                <li key={a.timestamp} className="flex justify-between">
                  <span>@ {formatTime(a.timestamp, true)}</span>
                  <span>
                    {a.points.length} pts · {a.reprojection_error_m?.toFixed(2) ?? "?"} m
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
