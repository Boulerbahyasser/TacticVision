"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SyncEngine, type ClockState } from "@/lib/sync";

/** Creates one SyncEngine bound to the given <video>; all renderers subscribe to it. */
export function useSyncEngine(video: HTMLVideoElement | null): SyncEngine | null {
  const engine = useMemo(() => (video ? new SyncEngine(video) : null), [video]);
  useEffect(() => {
    engine?.start();
    return () => engine?.stop();
  }, [engine]);
  return engine;
}

/** React state view of the clock, throttled to `hz` (for UI text that need not update every frame). */
export function useClock(engine: SyncEngine | null, hz = 0): ClockState {
  const [state, setState] = useState<ClockState>({ time: 0, paused: true, rate: 1, duration: 0 });
  const last = useRef(0);
  useEffect(() => {
    if (!engine) return;
    return engine.subscribe((s) => {
      const now = performance.now();
      if (hz > 0 && !s.paused && now - last.current < 1000 / hz) return;
      last.current = now;
      setState(s);
    });
  }, [engine, hz]);
  return state;
}
