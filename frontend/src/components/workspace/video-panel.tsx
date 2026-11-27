"use client";

import { useEffect, useRef } from "react";
import { Maximize2, Video } from "lucide-react";
import { useCanvasSize } from "@/hooks/use-canvas";
import { containRect, drawVideoOverlay, type ViewSettings } from "@/lib/render";
import { togglePlay } from "@/lib/media";
import type { FrameBus } from "./frame-bus";
import { Tip } from "@/components/ui/controls";

interface Props {
  src: string;
  bus: FrameBus;
  settings: ViewSettings;
  selectedTrack: number | null;
  onSelectTrack: (id: number | null) => void;
  onVideo: (v: HTMLVideoElement | null) => void;
  onError: (msg: string) => void;
  badge?: React.ReactNode;
}

export function VideoPanel({ src, bus, settings, selectedTrack, onSelectTrack, onVideo, onError, badge }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const settingsRef = useRef(settings);
  const selectedRef = useRef(selectedTrack);
  const { canvasRef, size } = useCanvasSize(() => bus.redraw());

  useEffect(() => {
    settingsRef.current = settings;
    selectedRef.current = selectedTrack;
    bus.redraw();
  }, [settings, selectedTrack, bus]);

  useEffect(() => {
    return bus.register((d) => {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (!canvas || !video) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = canvas.width / Math.max(1, canvas.clientWidth);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const rect = containRect(canvas.clientWidth, canvas.clientHeight, video.videoWidth, video.videoHeight);
      drawVideoOverlay(ctx, rect, canvas.clientWidth, canvas.clientHeight, d.sample, settingsRef.current, selectedRef.current, d.futureFeet);
    });
  }, [bus, canvasRef, size]);

  useEffect(() => {
    onVideo(videoRef.current);
    return () => onVideo(null);
  }, [onVideo]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    const d = bus.current;
    if (!canvas || !video || !d) return;
    const r = canvas.getBoundingClientRect();
    const rect = containRect(r.width, r.height, video.videoWidth, video.videoHeight);
    const x = (e.clientX - r.left - rect.x) / rect.sx;
    const y = (e.clientY - r.top - rect.y) / rect.sx;
    const hit = d.sample.players.find((p) => p.bbox && x >= p.bbox[0] - 4 && x <= p.bbox[2] + 4 && y >= p.bbox[1] - 4 && y <= p.bbox[3] + 4);
    if (hit) onSelectTrack(hit.track_id);
    else {
      onSelectTrack(null);
      togglePlay(video);
    }
  };

  const fullscreen = () => {
    const el = wrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => {});
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Video className="size-4 text-accent" />
          Match footage
          {badge}
        </div>
        <Tip label="Fullscreen (F)">
          <button onClick={fullscreen} className="rounded-md p-1.5 text-muted hover:bg-white/5 hover:text-fg" aria-label="Fullscreen video">
            <Maximize2 className="size-4" />
          </button>
        </Tip>
      </div>
      <div ref={wrapRef} className="relative min-h-0 flex-1 bg-black">
        <video
          ref={videoRef}
          src={src}
          className="absolute inset-0 h-full w-full object-contain"
          playsInline
          preload="auto"
          muted
          onError={() => onError("The video could not be loaded. Check that the backend is running and the file is a supported format.")}
        />
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full cursor-pointer" onClick={onClick} aria-label="Video overlay" />
      </div>
    </div>
  );
}
