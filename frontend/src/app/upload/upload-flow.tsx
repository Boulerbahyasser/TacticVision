"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowRight, CheckCircle2, Clapperboard, SlidersHorizontal, FileVideo, Loader2, Ruler, Scissors, UploadCloud, X } from "lucide-react";
import type { HealthInfo, VideoRecord } from "@/types/api";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress, Slider } from "@/components/ui/controls";
import { cn, formatBytes, formatTime } from "@/lib/utils";

const ACCEPT = [".mp4", ".mov", ".webm"];
const DEFAULT_MAX_CLIP = 60;

export function UploadFlow() {
  const params = useSearchParams();
  const router = useRouter();
  const videoId = params.get("video");
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  useEffect(() => {
    api
      .health()
      .then(setHealth)
      .catch((e: Error) => setHealthError(e.message));
  }, []);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">New analysis</h1>
        </div>
        {videoId && <Link href="/upload" className="text-sm text-muted hover:text-fg">Change video</Link>}
      </div>

      {healthError && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <div className="font-medium">Analysis server unreachable</div>
            <Link href="/analysis/demo" className="underline">Try the demo</Link>
          </div>
        </div>
      )}

      {videoId ? (
        <ConfigureAndProcess key={videoId} videoId={videoId} health={health} onDone={(id) => router.push(`/analysis/${id}`)} />
      ) : (
        <UploadStep health={health} onUploaded={(rec) => router.push(`/upload?video=${rec.id}`)} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ step 1 */

function UploadStep({ health, onUploaded }: { health: HealthInfo | null; onUploaded: (r: VideoRecord) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const maxMb = health?.limits.max_upload_mb ?? 500;

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const choose = (f: File | undefined) => {
    setError(null);
    if (!f) return;
    const ext = f.name.slice(f.name.lastIndexOf(".")).toLowerCase();
    if (!ACCEPT.includes(ext)) return setError(`Unsupported format “${ext}”. Use MP4, MOV or WebM.`);
    if (f.size > maxMb * 1024 * 1024) return setError(`File is too large (${formatBytes(f.size)}). Maximum is ${maxMb} MB.`);
    setFile(f);
    setTitle(f.name.replace(/\.[^.]+$/, ""));
    setDuration(null);
    setPreview(URL.createObjectURL(f));
  };

  const upload = async () => {
    if (!file) return;
    setError(null);
    setProgress(0);
    try {
      const rec = await api.upload(file, title, setProgress);
      onUploaded(rec);
    } catch (e) {
      setError((e as Error).message);
      setProgress(null);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(300px,1fr)]">
      <Card>
        <CardContent className="p-4">
          {!preview ? (
            <button
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                choose(e.dataTransfer.files[0]);
              }}
              className={cn(
                "flex aspect-video w-full flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed transition-colors",
                drag ? "border-primary bg-primary/5" : "border-line-strong hover:border-primary/60 hover:bg-white/[0.02]",
              )}
            >
              <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
                <UploadCloud className="size-7" />
              </div>
              <div className="text-center">
                <div className="font-medium">Drop a clip or browse files</div>
                <div className="mt-1 text-sm text-muted">MP4, MOV or WebM · up to {maxMb} MB</div>
              </div>
            </button>
          ) : (
            <div className="relative overflow-hidden rounded-xl bg-black">
              <video src={preview} controls className="aspect-video w-full" onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)} />
              <button
                onClick={() => {
                  setFile(null);
                  setPreview(null);
                  setProgress(null);
                }}
                className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
                aria-label="Remove file"
              >
                <X className="size-4" />
              </button>
            </div>
          )}
          <input ref={inputRef} type="file" accept={ACCEPT.join(",") + ",video/*"} className="hidden" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Clip details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="block text-sm">
            <span className="text-muted">Title</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Match title"
              className="mt-1.5 w-full rounded-lg border border-line-strong bg-bg/60 px-3 py-2 text-sm outline-none focus:border-primary/60"
            />
          </label>
          <dl className="grid grid-cols-3 gap-2 text-sm">
            <Meta icon={FileVideo} label="File" value={file ? file.name : "—"} />
            <Meta icon={Ruler} label="Size" value={file ? formatBytes(file.size) : "—"} />
            <Meta icon={Clapperboard} label="Duration" value={duration ? formatTime(duration, true) : "—"} />
          </dl>
          {duration !== null && duration > (health?.limits.max_clip_seconds ?? DEFAULT_MAX_CLIP) && (
            <p className="rounded-lg border border-warn/30 bg-warn/10 p-2.5 text-xs text-warn">
              Trim to {health?.limits.max_clip_seconds ?? DEFAULT_MAX_CLIP} s after upload.
            </p>
          )}
          {error && <p className="rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-xs text-danger">{error}</p>}
          {progress !== null && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-muted">
                <span>{progress < 1 ? "Uploading…" : "Validating & preparing video…"}</span>
                <span className="font-mono">{Math.round(progress * 100)}%</span>
              </div>
              <Progress value={progress * 100} />
            </div>
          )}
          <Button className="w-full" size="lg" onClick={upload} disabled={!file || progress !== null}>
            {progress !== null ? <Loader2 className="animate-spin" /> : <UploadCloud />} Continue
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function Meta({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-bg/40 p-2.5">
      <dt className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-subtle">
        <Icon className="size-3" /> {label}
      </dt>
      <dd className="mt-0.5 truncate font-mono text-xs">{value}</dd>
    </div>
  );
}

/* ------------------------------------------------------------------ step 2 + 3 */

function ConfigureAndProcess({ videoId, health, onDone }: { videoId: string; health: HealthInfo | null; onDone: (id: string) => void }) {
  const [rec, setRec] = useState<VideoRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<[number, number]>([0, 30]);
  const [stride, setStride] = useState(2);
  const [conf, setConf] = useState(0.3);
  const [starting, setStarting] = useState(false);
  const maxClip = health?.limits.max_clip_seconds ?? DEFAULT_MAX_CLIP;
  const video = useRef<HTMLVideoElement>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await api.getVideo(videoId);
      setRec(r);
      return r;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, [videoId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch; state is set asynchronously
    void refresh().then((r) => {
      if (!r) return;
      const d = r.metadata.duration;
      setRange(r.clip ? [r.clip.start, r.clip.end] : [0, Math.min(d, maxClip, 30)]);
    });
  }, [refresh, maxClip]);

  // poll while processing
  const status = rec?.job.status;
  useEffect(() => {
    if (status !== "queued" && status !== "processing") return;
    const id = setInterval(() => void refresh(), 1000);
    return () => clearInterval(id);
  }, [status, refresh]);

  if (error && !rec) return <p className="rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">{error}</p>;
  if (!rec)
    return (
      <div className="flex items-center gap-2 text-muted">
        <Loader2 className="size-4 animate-spin" /> Loading video…
      </div>
    );

  const d = rec.metadata.duration;
  const clipLen = range[1] - range[0];
  const busy = status === "queued" || status === "processing";
  const locked = busy || starting;
  const invalid = clipLen <= 0 || clipLen > maxClip + 1e-6;
  const stream = api.streamUrl(rec.id);
  const updateRange = ([a, b]: number[]) => {
    b = Math.min(d, b);
    const startMoved = a !== range[0];
    if (b - a > maxClip) {
      if (startMoved) b = a + maxClip;
      else a = b - maxClip;
    }
    setRange([a, b]);
    if (video.current) {
      video.current.pause();
      video.current.currentTime = startMoved ? a : Math.max(a, b - 0.05);
    }
  };

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      setRec(await api.process(videoId, { start: range[0], end: range[1], stride, detection_confidence: conf }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not start processing.");
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="min-w-0 overflow-hidden">
        <video
          ref={video} src={stream} controls playsInline preload="auto"
          className="aspect-video max-h-[52vh] w-full bg-black object-contain"
          aria-label="Clip preview"
          onLoadedMetadata={e => { e.currentTarget.currentTime = range[0]; }}
          onPlay={e => {
            const v = e.currentTarget;
            if (v.currentTime < range[0] || v.currentTime >= range[1] - 0.06) v.currentTime = range[0];
          }}
          onTimeUpdate={e => {
            const v = e.currentTarget;
            if (!v.paused && v.currentTime >= range[1]) {
              v.pause();
              v.currentTime = range[1];
            }
          }}
        />
        <CardContent className="space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-medium"><Scissors className="size-4 text-primary"/>Trim clip</h2>
            <button type="button" className="text-xs text-muted hover:text-fg disabled:opacity-40" disabled={locked}
              onClick={() => {
                setRange([0, Math.min(d, maxClip, 30)]);
                if (video.current) {
                  video.current.pause();
                  video.current.currentTime = 0;
                }
              }}>Reset</button>
          </div>
          <Slider min={0} max={d} step={0.01} minStepsBetweenThumbs={Math.min(100, Math.floor(d * 100))}
            value={range} disabled={locked} onValueChange={updateRange} aria-label="Clip range" />
          <div className="flex justify-between font-mono text-xs text-muted">
            <span>{formatTime(range[0], true)}</span>
            <span>{formatTime(range[1], true)}</span>
          </div>
        </CardContent>
      </Card>
      <Card className="min-w-0">
        <CardContent className="space-y-5 p-5">
          <div>
            <h2 className="truncate font-display text-lg font-semibold" title={rec.title}>{rec.title}</h2>
            <p className="mt-1 text-xs text-muted">{rec.metadata.width} &times; {rec.metadata.height} &middot; {Math.round(rec.metadata.fps)} fps</p>
          </div>
          <div className="flex items-center justify-between border-y border-line py-4 text-sm">
            <span className="text-muted">Selected clip</span>
            <Badge variant={invalid ? "warn" : "success"}>{clipLen.toFixed(2)} s</Badge>
          </div>
          <details className="group text-sm">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-muted hover:text-fg">
              <SlidersHorizontal className="size-4" /> Advanced
              <span className="ml-auto group-open:rotate-90"><ArrowRight className="size-4"/></span>
            </summary>
            <label className="mt-4 flex items-center justify-between gap-2 text-xs">
              Sample every
              <select value={stride} disabled={locked} onChange={e => setStride(Number(e.target.value))}
                className="rounded-lg border border-line-strong bg-bg px-2 py-1.5">
                {[1,2,3,4,5].map(n => <option key={n} value={n}>{n} {n === 1 ? "frame" : "frames"}</option>)}
              </select>
            </label>
            <label className="mt-4 block text-xs">
              Detection confidence <span className="float-right">{Math.round(conf * 100)}%</span>
              <input type="range" min={0.1} max={0.8} step={0.05} value={conf} disabled={locked}
                onChange={e => setConf(Number(e.target.value))} className="mt-2 w-full accent-green-500" />
            </label>
          </details>
          {health && !health.capabilities.keypoint_calibrator && !rec.calibration.length && !busy && status !== "completed" &&
            <p className="text-xs text-warn">Tracking only. 2D pitch unavailable.</p>}
          <div aria-live="polite">
            <ProcessingStatus rec={rec} />
            {error && <p className="text-xs text-danger">{error}</p>}
          </div>
          {busy ? (
            <Button className="w-full" variant="danger" onClick={() => void api.cancel(rec.id).then(refresh).catch(e => setError(e.message))}>
              <X /> Cancel
            </Button>
          ) : status === "completed" ? (
            <div className="grid gap-2">
              <Button onClick={() => onDone(rec.id)}>Open workspace <ArrowRight /></Button>
              <Button variant="secondary" onClick={start} disabled={locked || invalid}>Run again</Button>
            </div>
          ) : (
            <Button className="w-full" size="lg" onClick={start} disabled={locked || invalid}>
              {starting && <Loader2 className="animate-spin" />} Start analysis <ArrowRight />
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ProcessingStatus({ rec }: { rec: VideoRecord }) {
  const j = rec.job;
  if (j.status === "uploaded") return null;
  if (j.status === "failed")
    return (
      <div className="flex items-start gap-2 text-danger">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <div>
          <div className="font-medium">Processing failed</div>
          <div className="text-sm text-danger/80">{j.error}</div>
        </div>
      </div>
    );
  if (j.status === "completed")
    return (
      <div className="flex items-center gap-2 text-primary">
        <CheckCircle2 className="size-5" />
        <div>
          <div className="font-medium">Analysis complete</div>
        </div>
      </div>
    );
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 font-medium">
          <Loader2 className="size-4 animate-spin text-primary" /> {j.stage ?? "Processing"}
        </span>
        <span className="font-mono text-xs text-muted">{Math.round(j.progress * 100)}%</span>
      </div>
      <Progress value={j.progress * 100} />
    </div>
  );
}
