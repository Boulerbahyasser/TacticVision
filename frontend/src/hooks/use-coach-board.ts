"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Annotation, CoachBoard } from "@/lib/render";

export type BoardStatus = "loading" | "saved" | "saving" | "error" | "local";

const EMPTY: CoachBoard = { annotations: [], moments: [] };
const SAVE_DELAY_MS = 600;

function readLocal<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: the board simply won't persist */
  }
}

/**
 * The coach's drawings + key moments for one video.
 *
 * Signed-in analyses are stored on the server (per video, so per owner) and saved
 * automatically shortly after each change. The public demo has no account, so it keeps
 * the board in this browser. Drawings made before server storage existed (browser only)
 * are moved to the server the first time the analysis is opened.
 */
export function useCoachBoard(videoId: string, local: boolean) {
  // The demo board lives in this browser, so it is ready immediately; a server board loads below.
  // (The workspace mounts client-side only, so reading localStorage here is safe.)
  const [board, setBoard] = useState<CoachBoard>(() =>
    local ? (readLocal<CoachBoard>(`tv:board:${videoId}`) ?? { annotations: readLocal<Annotation[]>(`tv:annotations:${videoId}`) ?? [], moments: [] }) : EMPTY,
  );
  const [status, setStatus] = useState<BoardStatus>(local ? "local" : "loading");
  const loaded = useRef(local);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(board);
  useEffect(() => {
    latest.current = board;
  }, [board]);

  const localKey = `tv:board:${videoId}`;
  const legacyKey = `tv:annotations:${videoId}`;

  // load
  useEffect(() => {
    if (local) return;
    let cancelled = false;
    loaded.current = false;
    const legacy = readLocal<Annotation[]>(legacyKey) ?? [];
    api
      .getBoard(videoId)
      .then((b) => {
        if (cancelled) return;
        const empty = b.annotations.length === 0 && b.moments.length === 0;
        if (empty && legacy.length > 0) {
          setBoard({ annotations: legacy, moments: [] });
          dirty.current = true; // move the browser-only drawings to the server
        } else {
          setBoard(b);
        }
        setStatus("saved");
        loaded.current = true;
      })
      .catch(() => {
        if (cancelled) return;
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [videoId, local, legacyKey]);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current || !loaded.current) return;
    dirty.current = false;
    if (local) {
      writeLocal(localKey, latest.current);
      return;
    }
    setStatus("saving");
    try {
      await api.saveBoard(videoId, latest.current);
      try {
        localStorage.removeItem(legacyKey);
      } catch {
        /* ignore */
      }
      if (!dirty.current) setStatus("saved");
    } catch {
      dirty.current = true;
      setStatus("error");
    }
  }, [local, localKey, legacyKey, videoId]);

  // save shortly after each change
  useEffect(() => {
    if (!loaded.current || !dirty.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), local ? 0 : SAVE_DELAY_MS);
  }, [board, flush, local]);

  // don't lose the last edit when leaving the page
  useEffect(() => () => void flush(), [flush]);

  const update = useCallback((fn: (b: CoachBoard) => CoachBoard) => {
    if (!loaded.current) return; // never overwrite a board that has not loaded yet
    dirty.current = true;
    setBoard((b) => fn(b));
  }, []);

  return { board, status, update, retry: flush };
}
