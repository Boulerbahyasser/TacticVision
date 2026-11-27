"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Clock, Cpu, FlaskConical, Loader2, Play, Plus, RefreshCw, Settings2, Trash2, Video, XCircle } from "lucide-react";
import type { HealthInfo, VideoRecord, VideoStatus } from "@/types/api";
import { api } from "@/lib/api";
import { SiteHeader } from "@/components/layout/site-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/controls";
import { PitchSvg } from "@/components/pitch/pitch-svg";
import { formatBytes, formatDate, formatTime } from "@/lib/utils";

const STATUS: Record<VideoStatus, { label: string; variant: "default" | "success" | "info" | "warn" | "danger"; icon: React.ElementType }> = {
  uploaded: { label: "Ready to process", variant: "default", icon: Clock },
  queued: { label: "Queued", variant: "info", icon: Clock },
  processing: { label: "Processing", variant: "info", icon: Loader2 },
  completed: { label: "Analysed", variant: "success", icon: CheckCircle2 },
  failed: { label: "Failed", variant: "danger", icon: XCircle },
};

export default function DashboardPage() {
  return (
    <RequireAuth>
      <Dashboard />
    </RequireAuth>
  );
}

function Dashboard() {
  const [videos, setVideos] = useState<VideoRecord[] | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [h, v] = await Promise.all([api.health(), api.listVideos()]);
      setHealth(h);
      setVideos(v);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
      setVideos([]);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch; state is set asynchronously
    void load();
  }, [load]);

  const active = videos?.some((v) => v.job.status === "processing" || v.job.status === "queued");
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => void load(), 1500);
    return () => clearInterval(id);
  }, [active, load]);

  const remove = async (id: string) => {
    if (!confirm("Delete this video and its analysis? This cannot be undone.")) return;
    try {
      await api.deleteVideo(id);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const completed = videos?.filter((v) => v.job.status === "completed").length ?? 0;

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight">Dashboard</h1>
            <p className="mt-1 text-sm text-muted">Your uploaded clips, processing jobs and tactical analyses.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" size="icon" onClick={() => void load()} aria-label="Refresh">
              <RefreshCw />
            </Button>
            <Button asChild>
              <Link href="/upload">
                <Plus /> New analysis
              </Link>
            </Button>
          </div>
        </div>

        <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label="Videos" value={videos ? String(videos.length) : "—"} />
          <Kpi label="Analysed" value={videos ? String(completed) : "—"} />
          <Kpi label="Inference device" value={health?.capabilities.device?.toUpperCase() ?? "—"} icon={Cpu} />
          <Kpi label="Detector" value={health ? health.capabilities.detector_model : "—"} small />
        </div>

        {error && (
          <div className="mb-6 flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/10 p-4 text-sm text-warn">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <div>
              <div className="font-medium">Analysis server unavailable</div>
              <div className="text-warn/80">{error} The demo below works without it.</div>
            </div>
          </div>
        )}

        <h2 className="mb-4 text-sm font-semibold uppercase tracking-[0.12em] text-subtle">Recent analyses</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <DemoCard />
          {videos === null &&
            Array.from({ length: 2 }).map((_, i) => <div key={i} className="aspect-[4/3] animate-pulse rounded-2xl border border-line bg-panel" />)}
          {videos?.map((v, i) => (
            <motion.div key={v.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
              <VideoCard v={v} onDelete={() => void remove(v.id)} />
            </motion.div>
          ))}
          {videos?.length === 0 && !error && (
            <Link
              href="/upload"
              className="flex aspect-[4/3] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-line-strong text-muted transition-colors hover:border-primary/60 hover:text-fg"
            >
              <Plus className="size-6" />
              <span className="text-sm">Upload your first clip</span>
            </Link>
          )}
        </div>
      </main>
    </>
  );
}

function Kpi({ label, value, icon: Icon, small }: { label: string; value: string; icon?: React.ElementType; small?: boolean }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-subtle">
        {Icon && <Icon className="size-3" />} {label}
      </div>
      <div className={small ? "mt-1 truncate font-mono text-sm" : "mt-1 font-display text-2xl font-semibold"}>{value}</div>
    </Card>
  );
}

function DemoCard() {
  return (
    <Card className="group overflow-hidden transition-colors hover:border-primary/40">
      <Link href="/analysis/demo" className="block">
        <div className="relative aspect-video overflow-hidden bg-panel-2">
          <PitchSvg preserveAspectRatio="xMidYMid slice" className="h-full w-full opacity-90 transition-transform duration-500 group-hover:scale-[1.03]">
            {[
              [20, 20, "#EF4444"],
              [30, 40, "#EF4444"],
              [45, 30, "#EF4444"],
              [60, 25, "#3B82F6"],
              [70, 45, "#3B82F6"],
              [80, 34, "#3B82F6"],
            ].map(([x, y, c], i) => (
              <circle key={i} cx={x as number} cy={y as number} r={1.6} fill={c as string} stroke="white" strokeWidth={0.3} />
            ))}
            <circle cx={52} cy={33} r={0.9} fill="white" />
          </PitchSvg>
          <div className="absolute inset-0 grid place-items-center bg-bg/20 opacity-0 transition-opacity group-hover:opacity-100">
            <span className="grid size-12 place-items-center rounded-full bg-primary text-primary-fg">
              <Play className="size-5 translate-x-px fill-current" />
            </span>
          </div>
        </div>
        <div className="space-y-2 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="truncate font-medium">Demo Analysis</h3>
            <Badge variant="warn">
              <FlaskConical /> Simulated
            </Badge>
          </div>
          <p className="text-xs text-muted">Synthetic match with full synchronized workspace. No AI models or backend required.</p>
        </div>
      </Link>
    </Card>
  );
}

function VideoCard({ v, onDelete }: { v: VideoRecord; onDelete: () => void }) {
  const s = STATUS[v.job.status];
  const busy = v.job.status === "processing" || v.job.status === "queued";
  const Icon = s.icon;
  const href = v.job.status === "completed" ? `/analysis/${v.id}` : `/upload?video=${v.id}`;
  return (
    <Card className="group overflow-hidden transition-colors hover:border-line-strong">
      <Link href={href} className="block">
        <div className="relative aspect-video overflow-hidden bg-black">
          {v.has_thumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={api.thumbnailUrl(v.id)} alt="" className="h-full w-full object-cover opacity-90 transition-transform duration-500 group-hover:scale-[1.03]" />
          ) : (
            <div className="grid h-full place-items-center text-subtle">
              <Video className="size-8" />
            </div>
          )}
          <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[11px]">{formatTime(v.metadata.duration)}</span>
        </div>
      </Link>
      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-medium">{v.title}</h3>
            <p className="text-[11px] text-subtle">{formatDate(v.created_at)}</p>
          </div>
          <Badge variant={s.variant}>
            <Icon className={busy ? "animate-spin" : undefined} /> {s.label}
          </Badge>
        </div>
        {busy && (
          <div className="space-y-1">
            <Progress value={v.job.progress * 100} />
            <p className="truncate text-[11px] text-muted">{v.job.stage}</p>
          </div>
        )}
        {v.job.status === "failed" && <p className="line-clamp-2 text-[11px] text-danger">{v.job.error}</p>}
        <div className="flex items-center justify-between">
          <div className="font-mono text-[11px] text-subtle">
            {v.metadata.width}×{v.metadata.height} · {v.metadata.fps}fps · {formatBytes(v.metadata.size_bytes)}
            {v.calibration.length > 0 && ` · ${v.calibration.length} calib.`}
          </div>
          <div className="flex gap-1">
            <Button asChild size="icon-sm" variant="ghost" aria-label="Configure">
              <Link href={`/upload?video=${v.id}`}>
                <Settings2 />
              </Link>
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={onDelete} disabled={busy} aria-label="Delete">
              <Trash2 />
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
