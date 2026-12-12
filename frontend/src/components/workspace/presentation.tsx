"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { KeyMoment } from "@/lib/render";
import { actionWindow, stepSlide } from "@/lib/presentation";
import { pauseVideo, playVideo, seekVideo } from "@/lib/media";
import type { SyncEngine } from "@/lib/sync";
import { formatTime } from "@/lib/utils";

/**
 * Presentation mode: the key moments become slides shown full screen on the 2D board.
 * Each slide seeks the video (the single clock) to the moment and pauses, so the board,
 * the trails and the coach's drawings follow automatically through the SyncEngine.
 */
export function usePresentation({
  video,
  engine,
  moments,
  container,
}: {
  video: HTMLVideoElement | null;
  engine: SyncEngine | null;
  moments: KeyMoment[];
  container: RefObject<HTMLElement | null>;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const [playingAction, setPlayingAction] = useState(false);
  const stopAt = useRef<number | null>(null);
  const inFullscreen = useRef(false);

  const count = moments.length;
  const active = index !== null && count > 0;
  const current = active ? Math.min(index, count - 1) : 0;
  const moment = active ? moments[current] : null;

  const stopAction = useCallback(() => {
    stopAt.current = null;
    setPlayingAction(false);
  }, []);

  const show = useCallback(
    (i: number) => {
      const m = moments[i];
      if (!m) return;
      stopAction();
      pauseVideo(video);
      seekVideo(video, m.t);
      setIndex(i);
    },
    [moments, video, stopAction],
  );

  const start = useCallback(
    (i = 0) => {
      if (!moments.length) return;
      show(i);
      // Real full screen when the browser allows it; otherwise the fixed overlay still fills the window.
      const el = container.current;
      if (el && typeof el.requestFullscreen === "function" && !document.fullscreenElement) {
        el.requestFullscreen()
          .then(() => (inFullscreen.current = true))
          .catch(() => {});
      }
    },
    [moments.length, show, container],
  );

  const exit = useCallback(() => {
    stopAction();
    pauseVideo(video);
    setIndex(null);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, [video, stopAction]);

  const go = useCallback((direction: 1 | -1) => show(stepSlide(current, direction, count)), [show, current, count]);

  const toggleAction = useCallback(() => {
    if (!moment || !video) return;
    if (playingAction) {
      pauseVideo(video);
      stopAction();
      return;
    }
    const { start: from, end } = actionWindow(moment.t, video.duration);
    seekVideo(video, from);
    stopAt.current = end;
    setPlayingAction(true);
    playVideo(video);
  }, [moment, video, playingAction, stopAction]);

  // Stop the action at its end time (read from the shared clock, frame-accurate).
  useEffect(() => {
    if (!engine) return;
    return engine.subscribe(({ time }) => {
      if (stopAt.current !== null && time >= stopAt.current) {
        pauseVideo(video);
        stopAction();
      }
    });
  }, [engine, video, stopAction]);

  // Paused or ended some other way → the action is over.
  useEffect(() => {
    if (!video) return;
    const onStop = () => {
      if (stopAt.current !== null) stopAction();
    };
    video.addEventListener("pause", onStop);
    video.addEventListener("ended", onStop);
    return () => {
      video.removeEventListener("pause", onStop);
      video.removeEventListener("ended", onStop);
    };
  }, [video, stopAction]);

  // Leaving browser full screen (Esc is handled by the browser there) ends the presentation.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement && inFullscreen.current) {
        inFullscreen.current = false;
        stopAt.current = null;
        setPlayingAction(false);
        setIndex(null);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Keyboard: → / Space / PageDown next, ← / PageUp previous, P play the action, Esc exit.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === "ArrowRight" || k === " " || k === "PageDown") go(1);
      else if (k === "ArrowLeft" || k === "PageUp") go(-1);
      else if (k === "Home") show(0);
      else if (k === "End") show(count - 1);
      else if (k === "p" || k === "P") toggleAction();
      else if (k === "Escape") exit();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, go, show, count, toggleAction, exit]);

  return { active, index: current, count, moment, playingAction, start, exit, go, show, toggleAction };
}

type Presentation = ReturnType<typeof usePresentation>;

/** Title bar shown above the board while presenting. */
export function PresentationHeader({ p }: { p: Presentation }) {
  if (!p.moment) return null;
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="font-mono text-xs uppercase tracking-wider text-warn">
          Key moment {p.index + 1} / {p.count} · {formatTime(p.moment.t)}
        </div>
        <h2 className="mt-1 truncate font-display text-2xl font-semibold sm:text-4xl">{p.moment.title}</h2>
      </div>
      <Button size="sm" variant="ghost" onClick={p.exit} aria-label="Exit presentation">
        <X /> Exit <kbd className="hidden font-mono text-[10px] text-subtle sm:inline">Esc</kbd>
      </Button>
    </div>
  );
}

/** Navigation shown below the board while presenting. */
export function PresentationControls({ p, moments }: { p: Presentation; moments: KeyMoment[] }) {
  if (!p.moment) return null;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center gap-2">
        <Button variant="secondary" onClick={() => p.go(-1)} disabled={p.index === 0} aria-label="Previous moment">
          <ChevronLeft /> Previous
        </Button>
        <Button onClick={p.toggleAction} aria-label={p.playingAction ? "Pause the action" : "Play the action"}>
          {p.playingAction ? <Pause /> : <Play />} {p.playingAction ? "Pause" : "Play the action"}
        </Button>
        <Button variant="secondary" onClick={() => p.go(1)} disabled={p.index === p.count - 1} aria-label="Next moment">
          Next <ChevronRight />
        </Button>
      </div>
      <div className="flex items-center gap-1.5" role="tablist" aria-label="Key moments">
        {moments.map((m, i) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={i === p.index}
            title={m.title}
            aria-label={`${i + 1}. ${m.title}`}
            onClick={() => p.show(i)}
            className={`h-1.5 rounded-full transition-all ${i === p.index ? "w-6 bg-warn" : "w-1.5 bg-white/25 hover:bg-white/50"}`}
          />
        ))}
      </div>
      <div className="hidden font-mono text-[11px] text-subtle sm:block">← → navigate · P play the action · Esc exit</div>
    </div>
  );
}
