"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowRight, CheckCircle2, Clapperboard, Cpu, FileVideo, Loader2, Ruler, Scissors, UploadCloud, X } from "lucide-react";
import type { HealthInfo, VideoRecord } from "@/types/api";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress, Slider } from "@/components/ui/controls";
import { CalibrationEditor } from "@/components/upload/calibration-editor";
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
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">New analysis</h1>
          <p className="mt-1 text-sm text-muted">Upload a short broadcast clip (15–60 s works best), calibrate the pitch, and run the computer-vision pipeline.</p>
        </div>
        <Steps current={videoId ? 2 : 1} />
      </div>

      {healthError && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <div className="font-medium">Analysis server unreachable</div>
            <div className="text-danger/80">
              {healthError} Start it with <code className="rounded bg-black/30 px-1">uvicorn app.main:app --port 8000</code> in <code>backend/</code>. Meanwhile you can explore the{" "}
              <Link href="/analysis/demo" className="underline">
                simulated demo
              </Link>
              .
            </div>
          </div>
        </div>
      )}

      {videoId ? (
        <ConfigureAndProcess videoId={videoId} health={health} onDone={(id) => router.push(`/analysis/${id}`)} />
      ) : (
        <UploadStep health={health} onUploaded={(rec) => router.push(`/upload?video=${rec.id}`)} />
      )}
    </div>
  );
}

function Steps({ current }: { current: number }) {
  const steps = ["Upload", "Clip & calibrate", "Process"];
  return (
    <ol className="flex items-center gap-2 text-xs">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span
            className={cn(
              "grid size-6 place-items-center rounded-full border font-mono text-[11px]",
              i + 1 < current ? "border-primary bg-primary text-primary-fg" : i + 1 === current ? "border-primary text-primary" : "border-line text-subtle",
            )}
          >
            {i + 1}
          </span>
          <span className={i + 1 <= current ? "text-fg" : "text-subtle"}>{s}</span>
          {i < steps.length - 1 && <span className="mx-1 h-px w-6 bg-line" />}
        </li>
      ))}
    </ol>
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
    <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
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
                <div className="font-medium">Drop a match clip here or click to browse</div>
                <div className="mt-1 text-sm text-muted">MP4, MOV or WebM · up to {maxMb} MB · ideally 15–60 s</div>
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
          <input ref={inputRef} type="file" accept={ACCEPT.join(",") + ",video/*"} className="hidden" onChange={(e) => choose(e.target.files?.[0])} />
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
              placeholder="e.g. Build-up vs high press, 2nd half"
              className="mt-1.5 w-full rounded-lg border border-line-strong bg-bg/60 px-3 py-2 text-sm outline-none focus:border-primary/60"
            />
          </label>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Meta icon={FileVideo} label="File" value={file ? file.name : "—"} />
            <Meta icon={Ruler} label="Size" value={file ? formatBytes(file.size) : "—"} />
            <Meta icon={Clapperboard} label="Duration" value={duration ? formatTime(duration, true) : "—"} />
            <Meta icon={Cpu} label="Device" value={health?.capabilities.device ?? "—"} />
          </dl>
          {duration !== null && duration > (health?.limits.max_clip_seconds ?? DEFAULT_MAX_CLIP) && (
            <p className="rounded-lg border border-warn/30 bg-warn/10 p-2.5 text-xs text-warn">
              This video is longer than {health?.limits.max_clip_seconds ?? DEFAULT_MAX_CLIP} s. You will select a clip to analyse in the next step.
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
            {progress !== null ? <Loader2 className="animate-spin" /> : <UploadCloud />} Upload & continue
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
  const autoCalib = health?.capabilities.keypoint_calibrator === true;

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
  const estFrames = Math.round((clipLen * rec.metadata.fps) / stride);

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
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Scissors className="size-4 text-accent" /> Clip selection
          </CardTitle>
          <span className="font-mono text-xs text-muted">
            {rec.title} · {formatTime(d, true)} · {rec.metadata.width}×{rec.metadata.height} · {rec.metadata.fps} fps
          </span>
        </CardHeader>
        <CardContent className="space-y-4">
          <Slider
            min={0}
            max={d}
            step={0.1}
            minStepsBetweenThumbs={10}
            value={range}
            disabled={busy}
            onValueChange={(v) => {
              let [a, b] = v as [number, number];
              if (b - a > maxClip) {
                if (a !== range[0]) b = a + maxClip;
                else a = b - maxClip;
              }
              setRange([Math.max(0, a), Math.min(d, b)]);
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
            <div className="font-mono text-xs text-muted">
              {formatTime(range[0], true)} → {formatTime(range[1], true)} · <span className={clipLen > maxClip ? "text-danger" : "text-fg"}>{clipLen.toFixed(1)} s</span> (max {maxClip} s)
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-muted">
                Analyse every
                <select
                  value={stride}
                  disabled={busy}
                  onChange={(e) => setStride(Number(e.target.value))}
                  className="rounded-md border border-line-strong bg-bg px-2 py-1 text-fg"
                >
                  {[1, 2, 3, 4, 5].map((s) => (
                    <option key={s} value={s}>
                      {s === 1 ? "frame" : `${s} frames`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-xs text-muted">
                Detection confidence
                <input type="range" min={0.1} max={0.8} step={0.05} value={conf} disabled={busy} onChange={(e) => setConf(Number(e.target.value))} className="accent-[#22C55E]" />
                <span className="w-8 font-mono text-fg">{conf.toFixed(2)}</span>
              </label>
            </div>
          </div>
          <p className="text-xs text-subtle">
            ≈ {estFrames} frames to analyse on <span className="text-muted">{health?.capabilities.device ?? "CPU"}</span>
            {health?.capabilities.device === "cpu" && " — CPU inference is slow (roughly 0.1–0.4 s per frame); a stride of 2–3 is a good trade-off."}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Ruler className="size-4 text-primary" /> Pitch calibration
          </CardTitle>
          <Badge variant={rec.calibration.length ? "success" : autoCalib ? "info" : "warn"}>
            {rec.calibration.length ? `${rec.calibration.length} anchor(s)` : autoCalib ? "automatic (AI model)" : "required for 2D positions"}
          </Badge>
        </CardHeader>
        <CardContent>
          <p className="mb-4 text-sm text-muted">
            Select a landmark on the mini-pitch, then click the same point in the frame. With ≥ 4 points a homography is fitted and the pitch lines are
            drawn over the frame so you can check the fit. During analysis the calibration follows camera pans/zooms via optical flow and is corrected
            against the detected pitch lines; frames where this fails are marked uncalibrated rather than guessed.
          </p>
          {autoCalib && (
            <p className="mb-4 rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-sm text-accent">
              Automatic calibration is on: a pitch-keypoint model finds the pitch landmarks by itself, so you can start the analysis without clicking.
              Manual points are optional and always take priority — add some if the 2D positions look wrong; the model then only fills the frames
              your calibration does not reach.
            </p>
          )}
          <CalibrationEditor
            videoSrc={api.streamUrl(rec.id)}
            videoSize={{ width: rec.metadata.width, height: rec.metadata.height }}
            anchors={rec.calibration}
            initialTime={range[0]}
            onSave={async (t, pts) => setRec(await api.setCalibration(rec.id, t, pts))}
            onClear={async () => setRec(await api.clearCalibration(rec.id))}
          />
        </CardContent>
      </Card>

      <Card className={cn(busy && "glow-primary")}>
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <ProcessingStatus rec={rec} autoCalib={autoCalib} />
            {error && <p className="mt-2 text-xs text-danger">{error}</p>}
          </div>
          <div className="flex shrink-0 gap-2">
            {busy ? (
              <Button variant="danger" onClick={() => void api.cancel(rec.id).then(refresh)}>
                <X /> Cancel
              </Button>
            ) : status === "completed" ? (
              <>
                <Button variant="secondary" onClick={start} disabled={starting}>
                  Re-run
                </Button>
                <Button onClick={() => onDone(rec.id)}>
                  Open workspace <ArrowRight />
                </Button>
              </>
            ) : (
              <Button size="lg" onClick={start} disabled={starting || clipLen <= 0 || clipLen > maxClip}>
                {starting ? <Loader2 className="animate-spin" /> : <Cpu />} Start AI analysis
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ProcessingStatus({ rec, autoCalib }: { rec: VideoRecord; autoCalib: boolean }) {
  const j = rec.job;
  if (j.status === "uploaded")
    return (
      <div>
        <div className="font-medium">Ready to analyse</div>
        <div className="text-sm text-muted">{rec.calibration.length
            ? autoCalib
              ? "Manual calibration set (the AI model fills the frames it does not reach)."
              : "Calibration set."
            : autoCalib
              ? "Automatic calibration (AI model) — no manual points needed."
              : "No calibration yet — players will be detected and tracked, but not placed on the pitch."}</div>
      </div>
    );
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
          <div className="text-sm text-muted">Open the workspace to explore the synchronized tactical view.</div>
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
