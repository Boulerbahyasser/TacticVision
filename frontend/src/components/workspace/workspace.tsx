"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronLeft, Download, FileJson, FileSpreadsheet, Film, FlaskConical, Image as ImageIcon, Keyboard, Presentation, RotateCcw, Settings2, Square } from "lucide-react";
import type { TacticalData, TeamId } from "@/types/tactical";
import { LogoMark } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/controls";
import { useSyncEngine } from "@/hooks/use-sync-engine";
import { useCoachBoard } from "@/hooks/use-coach-board";
import { DEFAULT_SETTINGS, type Annotation, type AnnotationKind, type ViewSettings } from "@/lib/render";
import { buildTrackIndex, futurePositions, sampleAt } from "@/lib/sampling";
import { stepFrame } from "@/lib/sync";
import { downloadBlob, exportCanvasPng, exportCsv, exportJson } from "@/lib/export";
import { canRecordCanvas, recordCanvas, type CanvasRecording } from "@/lib/record";
import { pauseVideo, playVideo, seekVideo, togglePlay } from "@/lib/media";
import { FrameBus } from "./frame-bus";
import { VideoPanel } from "./video-panel";
import { TacticalPitch, type TacticalPitchHandle } from "./tactical-pitch";
import { WhatIf } from "./what-if";
import { Timeline } from "./timeline";
import { TacticalSidebar } from "./tactical-sidebar";
import { PresentationControls, PresentationHeader, usePresentation } from "./presentation";

interface Props {
  data: TacticalData;
  videoSrc: string;
  title: string;
  /** Persist manual team corrections (backend for real analyses; local for the demo). */
  onTeamOverride?: (trackId: number, team: TeamId | null) => Promise<void> | void;
}

const ARROW_LOOKAHEAD_S = 2.0;

function loadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function saveLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: settings simply won't persist */
  }
}

export function Workspace({ data, videoSrc, title, onTeamOverride }: Props) {
  const [review,setReview]=useState<number|null>(null);
  const isDemo = data.source === "demo";
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const engine = useSyncEngine(video);
  const bus = useMemo(() => new FrameBus(), []);
  const pitchRef = useRef<TacticalPitchHandle>(null);

  // The workspace only mounts client-side (after data loads), so reading localStorage
  // in lazy initialisers cannot cause a hydration mismatch.
  const [settings, setSettings] = useState<ViewSettings>(() => {
    const base: ViewSettings = { ...DEFAULT_SETTINGS, teamColors: { A: data.teams.A.color, B: data.teams.B.color } };
    const saved = loadLocal<Partial<ViewSettings> | null>("tv:settings", null);
    return saved
      ? { ...base, ...saved, teamColors: { ...base.teamColors, ...(saved.teamColors ?? {}) }, visibleTeams: { ...base.visibleTeams, ...(saved.visibleTeams ?? {}) } }
      : base;
  });
  const [overrides, setOverrides] = useState<Record<number, TeamId>>(() =>
    isDemo
      ? loadLocal<Record<number, TeamId>>("tv:demo-overrides", {})
      : Object.fromEntries(data.tracks.filter((t) => t.manual_override).map((t) => [t.track_id, t.team])),
  );
  const [selectedTrack, setSelectedTrack] = useState<number | null>(null);
  const { board, status: boardStatus, update: updateBoard, retry: retryBoardSave } = useCoachBoard(data.video_id, isDemo);
  const annotations = board.annotations;
  const [recording, setRecording] = useState<CanvasRecording | null>(null);
  const [annotationTool, setAnnotationTool] = useState<AnnotationKind | null>(null);
  const [annotationPinned, setAnnotationPinned] = useState(false);
  const [annotationColor, setAnnotationColor] = useState("#FACC15");
  const [error, setError] = useState<string | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const presentation = usePresentation({ video, engine, moments: board.moments, container: boardRef });
  const presenting = presentation.active;

  useEffect(() => saveLocal("tv:settings", settings), [settings]);

  const trackIndex = useMemo(() => buildTrackIndex(data), [data]);

  // Trails must reflect team overrides; positions don't change so the index stays valid.
  // Single subscription: derive the frame once, publish to every renderer.
  useEffect(() => {
    if (!engine) return;
    return engine.subscribe(({ time }) => {
      const sample = sampleAt(data, time, { interpolate: settings.interpolate, teamOverrides: overrides });
      const fut = settings.showArrows ? futurePositions(data, time, ARROW_LOOKAHEAD_S) : { pitch: new Map(), feet: new Map() };
      bus.publish({ time, sample, futurePitch: fut.pitch, futureFeet: fut.feet });
    });
  }, [engine, data, settings.interpolate, settings.showArrows, overrides, bus]);

  const handleOverride = useCallback(
    async (trackId: number, team: TeamId | null) => {
      setOverrides((o) => {
        const next = { ...o };
        if (team === null) delete next[trackId];
        else next[trackId] = team;
        if (isDemo) saveLocal("tv:demo-overrides", next);
        return next;
      });
      try {
        await onTeamOverride?.(trackId, team);
      } catch (e) {
        setError(`Could not save the team correction: ${(e as Error).message}`);
      }
    },
    [isDemo, onTeamOverride],
  );

  const seek = useCallback((t: number) => seekVideo(video, t), [video]);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!video || presenting || review!==null) return; // presentation mode has its own keys
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable) return;
      if (e.key === " " || e.key === "k") {
        e.preventDefault();
        togglePlay(video);
      } else if (e.key === "," || e.key === ".") {
        pauseVideo(video);
        seekVideo(video, stepFrame(video.currentTime, data.fps, e.key === "." ? 1 : -1, video.duration || data.duration));
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        seekVideo(video, video.currentTime + (e.key === "ArrowRight" ? 5 : -5));
      } else if (e.key === "Escape") {
        setSelectedTrack(null);
        setAnnotationTool(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [video, presenting, review, data.fps, data.duration]);

  const addAnnotation = useCallback(
    (a: Omit<Annotation, "id" | "t">) => updateBoard((b) => ({ ...b, annotations: [...b.annotations, { ...a, id: crypto.randomUUID(), t: video?.currentTime ?? 0 }] })),
    [video, updateBoard],
  );
  const addMoment = useCallback(
    (title: string) => {
      const t = video?.currentTime ?? 0;
      updateBoard((b) => ({ ...b, moments: [...b.moments, { id: crypto.randomUUID(), t, title }].sort((x, y) => x.t - y.t) }));
    },
    [video, updateBoard],
  );
  const removeMoment = useCallback((id: string) => updateBoard((b) => ({ ...b, moments: b.moments.filter((m) => m.id !== id) })), [updateBoard]);

  // Record the 2D board to a WebM file while the video plays; pausing or reaching the end stops it.
  const startRecording = useCallback(() => {
    const canvas = pitchRef.current?.snapshot();
    if (!canvas || !video || recording) return;
    if (!canRecordCanvas()) {
      setError("This browser cannot record the board (needs Chrome, Edge or Firefox).");
      return;
    }
    if (video.ended || video.duration - video.currentTime < 0.5) seekVideo(video, 0);
    const rec = recordCanvas(canvas, (blob) => downloadBlob(blob, `${data.video_id}-board.webm`));
    const stop = () => {
      video.removeEventListener("pause", stop);
      video.removeEventListener("ended", stop);
      rec.stop();
      setRecording(null);
    };
    video.addEventListener("pause", stop);
    video.addEventListener("ended", stop);
    setRecording({ stop: () => (video.paused ? stop() : pauseVideo(video)) });
    playVideo(video);
  }, [video, recording, data.video_id]);

  const calibratedPct = data.summary.frames_total ? Math.round((100 * data.summary.frames_calibrated) / data.summary.frames_total) : 0;
  const sourceBadge = isDemo ? (
    <Badge variant="warn">
      <FlaskConical /> SIMULATED
    </Badge>
  ) : (
    <Badge variant="info">CV analysis</Badge>
  );

  return (
    <div className="flex h-dvh flex-col bg-bg">
      {/* top navigation */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-panel/60 px-3 backdrop-blur-xl sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/dashboard" className="flex items-center gap-1 rounded-lg p-1.5 text-muted hover:bg-white/5 hover:text-fg" aria-label="Back to dashboard">
            <ChevronLeft className="size-4" />
            <LogoMark className="size-6" />
          </Link>
          <div className="h-5 w-px bg-line" />
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-semibold">{title}</div>
            <div className="hidden text-[11px] text-subtle sm:block">
              {data.video_size.width}×{data.video_size.height} · {data.fps.toFixed(2)} fps · clip {data.clip.start.toFixed(1)}–{data.clip.end.toFixed(1)} s
            </div>
          </div>
          {sourceBadge}
          <Badge variant={calibratedPct > 80 ? "success" : calibratedPct > 0 ? "warn" : "danger"} className="hidden md:inline-flex">
            {calibratedPct}% calibrated
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={!video || !!recording || !data.frames.length} onClick={()=>{
            pauseVideo(video);
            setReview(video?.currentTime ?? 0);
          }}>What If?</Button>
          {review!==null && <WhatIf data={data} colors={settings.teamColors} overrides={overrides} select={selectedTrack ?? undefined} time={review} seek={seek} close={()=>setReview(null)}/>}
          {recording && (
            <Button size="sm" variant="danger" onClick={() => recording.stop()}>
              <span className="size-2 animate-pulse rounded-full bg-danger" /> <Square className="fill-current" /> Stop recording
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => presentation.start(0)}
            disabled={board.moments.length === 0 || !!recording}
            title={board.moments.length ? "Present the key moments full screen" : "Mark key moments first (sidebar → Key moments)"}
          >
            <Presentation /> Present
          </Button>
          <Dropdown>
            <DropdownTrigger asChild>
              <Button size="sm" variant="secondary">
                <Download /> Export
              </Button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownLabel>Export analysis</DropdownLabel>
              <DropdownItem onSelect={() => exportJson(data, overrides)}>
                <FileJson /> Tactical data (JSON)
              </DropdownItem>
              <DropdownItem onSelect={() => exportCsv(data, overrides)}>
                <FileSpreadsheet /> Player positions (CSV)
              </DropdownItem>
              <DropdownSeparator />
              <DropdownItem
                onSelect={() => {
                  const c = pitchRef.current?.snapshot();
                  if (c) exportCanvasPng(c, `${data.video_id}-board-${(video?.currentTime ?? 0).toFixed(2)}s.png`);
                }}
              >
                <ImageIcon /> Board snapshot (PNG)
              </DropdownItem>
              <DropdownItem onSelect={startRecording} disabled={!!recording}>
                <Film /> Board video (WebM) — plays &amp; records
              </DropdownItem>
            </DropdownContent>
          </Dropdown>
          <Dropdown>
            <DropdownTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="Settings">
                <Settings2 />
              </Button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownLabel>Workspace</DropdownLabel>
              <DropdownItem onSelect={() => setShowKeys((v) => !v)}>
                <Keyboard /> Keyboard shortcuts
              </DropdownItem>
              <DropdownItem onSelect={() => setSettings({ ...DEFAULT_SETTINGS, teamColors: { A: data.teams.A.color, B: data.teams.B.color } })}>
                <RotateCcw /> Reset view settings
              </DropdownItem>
            </DropdownContent>
          </Dropdown>
        </div>
      </header>

      {isDemo && (
        <div className="flex items-center justify-center gap-2 border-b border-warn/20 bg-warn/10 px-4 py-1.5 text-xs text-warn">
          <FlaskConical className="size-3.5 shrink-0" />
          <span>
            Demo analysis — the footage and all positions are <strong className="font-semibold">simulated</strong> (synthetic trajectories), not computer-vision output.
          </span>
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between gap-2 border-b border-danger/30 bg-danger/10 px-4 py-1.5 text-xs text-danger">
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-3.5" /> {error}
          </span>
          <button onClick={() => setError(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}
      {showKeys && (
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 border-b border-line bg-panel px-4 py-1.5 font-mono text-[11px] text-muted">
          <span>Space play/pause</span>
          <span>, / . frame step</span>
          <span>← / → ±5 s</span>
          <span>Esc deselect</span>
          <button onClick={() => setShowKeys(false)} className="text-accent">
            close
          </button>
        </div>
      )}

      {/* main workspace */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 xl:grid-cols-[minmax(0,1fr)_320px] xl:overflow-hidden">
        <div className="flex flex-col gap-3 xl:min-h-0">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:min-h-0 xl:flex-1">
            <div className="aspect-[16/10] xl:aspect-auto xl:min-h-0">
              <VideoPanel
                src={videoSrc}
                bus={bus}
                settings={settings}
                selectedTrack={selectedTrack}
                onSelectTrack={setSelectedTrack}
                onVideo={setVideo}
                onError={setError}
              />
            </div>
            {/* The same board element goes full screen while presenting (no remount: the canvas keeps its state). */}
            <div
              ref={boardRef}
              className={
                presenting
                  ? "fixed inset-0 z-50 grid grid-rows-[auto_minmax(0,1fr)_auto] gap-4 bg-bg p-4 sm:p-6"
                  : "aspect-[113/86] xl:aspect-auto xl:min-h-0"
              }
            >
              {presenting && <PresentationHeader p={presentation} />}
              <TacticalPitch
                ref={pitchRef}
                bus={bus}
                settings={settings}
                trackIndex={trackIndex}
                frameInterval={data.frame_interval}
                selectedTrack={selectedTrack}
                onSelectTrack={setSelectedTrack}
                annotations={annotations}
                annotationTool={presenting ? null : annotationTool}
                annotationColor={annotationColor}
                annotationPinned={annotationPinned}
                onAddAnnotation={addAnnotation}
                onDrawStart={() => pauseVideo(video)}
              />
              {presenting && <PresentationControls p={presentation} moments={board.moments} />}
            </div>
          </div>
          <Timeline engine={engine} video={video} data={data} moments={board.moments} />
        </div>
        <div className="xl:min-h-0">
          <TacticalSidebar
            data={data}
            settings={settings}
            onSettings={setSettings}
            bus={bus}
            selectedTrack={selectedTrack}
            onSelectTrack={setSelectedTrack}
            overrides={overrides}
            onOverride={handleOverride}
            annotationTool={annotationTool}
            onAnnotationTool={setAnnotationTool}
            annotationColor={annotationColor}
            onAnnotationColor={setAnnotationColor}
            annotationPinned={annotationPinned}
            onAnnotationPinned={setAnnotationPinned}
            annotations={annotations}
            onUndoAnnotation={() => updateBoard((b) => ({ ...b, annotations: b.annotations.slice(0, -1) }))}
            onClearAnnotations={() => updateBoard((b) => ({ ...b, annotations: [] }))}
            moments={board.moments}
            onAddMoment={addMoment}
            onRemoveMoment={removeMoment}
            boardStatus={boardStatus}
            onRetryBoardSave={() => void retryBoardSave()}
            currentTime={() => video?.currentTime ?? 0}
            onSeek={seek}
          />
        </div>
      </main>
    </div>
  );
}
