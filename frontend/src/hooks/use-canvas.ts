"use client";

import { useEffect, useRef, useState } from "react";

/** Keeps a canvas's backing store matched to its CSS size × devicePixelRatio. */
export function useCanvasSize(onResize?: () => void) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0, dpr: 1 });
  const cb = useRef(onResize);
  useEffect(() => {
    cb.current = onResize;
  }, [onResize]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      setSize({ w, h, dpr });
      cb.current?.();
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  return { canvasRef, size };
}
