"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import type { TacticalData } from "@/types/tactical";
import type { VideoRecord } from "@/types/api";
import { api, ApiError, DEMO_ID, DEMO_VIDEO_URL, loadDemoData } from "@/lib/api";
import { Workspace } from "@/components/workspace/workspace";
import { Button } from "@/components/ui/button";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string; notReady?: boolean }
  | { kind: "ready"; data: TacticalData; videoSrc: string; title: string; record: VideoRecord | null };

export function AnalysisClient({ id }: { id: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (id === DEMO_ID) {
          const data = await loadDemoData();
          if (!cancelled) setState({ kind: "ready", data, videoSrc: DEMO_VIDEO_URL, title: "Demo Analysis — Simulated match", record: null });
          return;
        }
        const record = await api.getVideo(id);
        if (record.job.status !== "completed") {
          if (!cancelled) setState({ kind: "error", message: `This video has not been analysed yet (status: ${record.job.status}).`, notReady: true });
          return;
        }
        const data = await api.tacticalData(id);
        if (!cancelled) setState({ kind: "ready", data, videoSrc: api.streamUrl(id), title: record.title, record });
      } catch (e) {
        if (!cancelled) setState({ kind: "error", message: e instanceof ApiError ? e.message : "Could not load the analysis." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (state.kind === "loading")
    return (
      <div className="grid h-dvh place-items-center">
        <div className="flex items-center gap-3 text-muted">
          <Loader2 className="size-5 animate-spin text-primary" /> Loading tactical workspace…
        </div>
      </div>
    );

  if (state.kind === "error")
    return (
      <div className="grid h-dvh place-items-center px-4">
        <div className="max-w-md rounded-2xl border border-line bg-panel p-6 text-center">
          <AlertTriangle className="mx-auto mb-3 size-8 text-warn" />
          <p className="mb-5 text-sm text-muted">{state.message}</p>
          <div className="flex justify-center gap-2">
            <Button asChild variant="secondary">
              <Link href="/dashboard">
                <ArrowLeft /> Dashboard
              </Link>
            </Button>
            {state.notReady && (
              <Button asChild>
                <Link href={`/upload?video=${id}`}>Configure & process</Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    );

  return (
    <Workspace
      data={state.data}
      videoSrc={state.videoSrc}
      title={state.title}
      onTeamOverride={state.record ? (trackId, team) => api.setTrackTeam(id, trackId, team).then(() => undefined) : undefined}
    />
  );
}
