"use client";

import { useEffect, useState } from "react";
import { Bookmark, Circle, CloudOff, Eye, Info, Layers, Loader2, Minus, MousePointerClick, MoveUpRight, PenLine, Pencil, Plus, Trash2, Type, Undo2, Users, X } from "lucide-react";
import type { TacticalData, TeamId, TrackSummary } from "@/types/tactical";
import { ANNOTATION_WINDOW_S, NEUTRAL_COLORS, type Annotation, type AnnotationKind, type KeyMoment, type ViewSettings } from "@/lib/render";
import type { BoardStatus } from "@/hooks/use-coach-board";
import { formatTime } from "@/lib/utils";
import type { FrameBus } from "./frame-bus";
import { Slider, Switch, Tip } from "@/components/ui/controls";
import { cn } from "@/lib/utils";

interface Props {
  data: TacticalData;
  settings: ViewSettings;
  onSettings: (s: ViewSettings) => void;
  bus: FrameBus;
  selectedTrack: number | null;
  onSelectTrack: (id: number | null) => void;
  overrides: Record<number, TeamId>;
  onOverride: (trackId: number, team: TeamId | null) => void;
  annotationTool: AnnotationKind | null;
  onAnnotationTool: (t: AnnotationKind | null) => void;
  annotationColor: string;
  onAnnotationColor: (c: string) => void;
  annotationPinned: boolean;
  onAnnotationPinned: (v: boolean) => void;
  annotations: Annotation[];
  onUndoAnnotation: () => void;
  onClearAnnotations: () => void;
  moments: KeyMoment[];
  onAddMoment: (title: string) => void;
  onRemoveMoment: (id: string) => void;
  boardStatus: BoardStatus;
  onRetryBoardSave: () => void;
  /** Current video time, read when a moment is added. */
  currentTime: () => number;
  onSeek: (t: number) => void;
}

function Section({ icon: Icon, title, children, right }: { icon: React.ElementType; title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-4 last:border-b-0">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-subtle">
          <Icon className="size-3.5" /> {title}
        </h4>
        {right}
      </div>
      {children}
    </section>
  );
}

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cn("flex cursor-pointer items-center justify-between gap-3 py-1.5 text-sm", disabled && "cursor-not-allowed opacity-50")}>
      <span className="flex items-center gap-1.5 text-fg/90">
        {label}
        {hint && (
          <Tip label={hint}>
            <Info className="size-3 text-subtle" />
          </Tip>
        )}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </label>
  );
}

const TOOLS: { kind: AnnotationKind; label: string; hint: string; icon: React.ElementType }[] = [
  { kind: "arrow", label: "Arrow", hint: "A run or a pass: drag from start to end", icon: MoveUpRight },
  { kind: "line", label: "Line", hint: "A line, e.g. where the defence should hold", icon: Minus },
  { kind: "zone", label: "Zone", hint: "Highlight a space: drag across it", icon: Circle },
  { kind: "pen", label: "Pen", hint: "Draw freely", icon: Pencil },
  { kind: "text", label: "Text", hint: "Click where the note should go", icon: Type },
];

const TEAM_LABELS: Record<TeamId, string> = { A: "Team A", B: "Team B", referee: "Referee", unknown: "Unknown" };

export function TacticalSidebar(p: Props) {
  const { settings: s, onSettings, data } = p;
  const set = <K extends keyof ViewSettings>(k: K, v: ViewSettings[K]) => onSettings({ ...s, [k]: v });
  const teamColor = (t: TeamId) => (t === "A" || t === "B" ? s.teamColors[t] : NEUTRAL_COLORS[t]);
  const focus: "all" | "A" | "B" = s.visibleTeams.A && s.visibleTeams.B ? "all" : s.visibleTeams.A ? "A" : s.visibleTeams.B ? "B" : "all";
  const track = data.tracks.find((t) => t.track_id === p.selectedTrack) ?? null;

  return (
    <aside className="flex flex-col overflow-hidden rounded-2xl border border-line bg-panel xl:h-full xl:min-h-0">
      <div className="xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
        <PitchStatus bus={p.bus} notes={data.summary.notes} />

        {track && <SelectedPlayer track={track} overrides={p.overrides} onOverride={p.onOverride} onClose={() => p.onSelectTrack(null)} onSeek={p.onSeek} teamColor={teamColor} />}

        <Section icon={Layers} title="Layers">
          <Toggle label="Player detections" hint="Bounding boxes on the video" checked={s.showDetections} onChange={(v) => set("showDetections", v)} />
          <Toggle label="Team markers" hint="Broadcast-style ellipses at the players' feet" checked={s.showVideoMarkers} onChange={(v) => set("showVideoMarkers", v)} />
          <Toggle label="Player IDs" checked={s.showIds} onChange={(v) => set("showIds", v)} />
          <Toggle label="Movement trails" checked={s.showTrails} onChange={(v) => set("showTrails", v)} />
          <Toggle label="Movement arrows" hint="Where each player will be 2 s later (only for players tracked continuously over that window)" checked={s.showArrows} onChange={(v) => set("showArrows", v)} />
          <Toggle label="Ball tracking" checked={s.showBall} onChange={(v) => set("showBall", v)} />
          <Toggle label="Smooth interpolation" hint="Interpolates only between consecutive frames of the same track; never across gaps or uncalibrated frames" checked={s.interpolate} onChange={(v) => set("interpolate", v)} />
          {s.showTrails && (
            <div className="mt-2">
              <div className="mb-1 flex justify-between text-xs text-muted">
                <span>Trail length</span>
                <span className="font-mono">{s.trailSeconds}s</span>
              </div>
              <Slider min={1} max={10} step={1} value={[s.trailSeconds]} onValueChange={([v]) => set("trailSeconds", v)} />
            </div>
          )}
        </Section>

        <Section icon={Users} title="Teams">
          <div className="mb-3 grid grid-cols-3 rounded-lg border border-line bg-bg/60 p-0.5 text-xs">
            {(["all", "A", "B"] as const).map((f) => (
              <button
                key={f}
                onClick={() => onSettings({ ...s, visibleTeams: { ...s.visibleTeams, A: f !== "B", B: f !== "A" } })}
                className={cn("rounded-md py-1.5 transition-colors", focus === f ? "bg-white/10 text-fg" : "text-muted hover:text-fg")}
              >
                {f === "all" ? "Both" : data.teams[f].name}
              </button>
            ))}
          </div>
          {(["A", "B", "referee", "unknown"] as TeamId[]).map((t) => (
            <div key={t} className="flex items-center justify-between py-1.5 text-sm">
              <div className="flex items-center gap-2.5">
                {t === "A" || t === "B" ? (
                  <label className="relative size-5 cursor-pointer overflow-hidden rounded-full ring-2 ring-white/20" style={{ background: s.teamColors[t] }}>
                    <input
                      type="color"
                      value={s.teamColors[t]}
                      onChange={(e) => onSettings({ ...s, teamColors: { ...s.teamColors, [t]: e.target.value } })}
                      className="absolute inset-0 cursor-pointer opacity-0"
                      aria-label={`${TEAM_LABELS[t]} colour`}
                    />
                  </label>
                ) : (
                  <span className="size-5 rounded-full ring-2 ring-white/10" style={{ background: teamColor(t) }} />
                )}
                <span className="text-fg/90">{t === "A" || t === "B" ? data.teams[t].name : TEAM_LABELS[t]}</span>
              </div>
              <Switch checked={s.visibleTeams[t]} onCheckedChange={(v) => onSettings({ ...s, visibleTeams: { ...s.visibleTeams, [t]: v } })} />
            </div>
          ))}
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-subtle">
            <MousePointerClick className="mt-px size-3 shrink-0" /> Click a player on the video or the board to inspect it and correct its team.
          </p>
        </Section>

        <KeyMoments moments={p.moments} onAdd={p.onAddMoment} onRemove={p.onRemoveMoment} onSeek={p.onSeek} currentTime={p.currentTime} />

        <Section
          icon={PenLine}
          title="Coach board"
          right={
            p.annotations.length > 0 && (
              <div className="flex items-center gap-3">
                <button onClick={p.onUndoAnnotation} className="flex items-center gap-1 text-[11px] text-muted hover:text-fg">
                  <Undo2 className="size-3" /> Undo
                </button>
                <button onClick={p.onClearAnnotations} className="flex items-center gap-1 text-[11px] text-muted hover:text-danger">
                  <Trash2 className="size-3" /> Clear
                </button>
              </div>
            )
          }
        >
          <div className="grid grid-cols-5 gap-1">
            {TOOLS.map(({ kind, label, hint, icon: Icon }) => (
              <Tip key={kind} label={hint}>
                <button
                  onClick={() => p.onAnnotationTool(p.annotationTool === kind ? null : kind)}
                  aria-pressed={p.annotationTool === kind}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-lg border py-2 text-[10px] transition",
                    p.annotationTool === kind ? "border-white/40 bg-white/10 text-fg" : "border-line text-muted hover:text-fg",
                  )}
                >
                  <Icon className="size-4" />
                  {label}
                </button>
              </Tip>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            {["#FACC15", "#F8FAFC", "#22C55E", "#38BDF8", "#F43F5E"].map((c) => (
              <button
                key={c}
                onClick={() => p.onAnnotationColor(c)}
                className={cn("size-5 rounded-full ring-offset-2 ring-offset-panel transition", p.annotationColor === c ? "ring-2 ring-white" : "ring-1 ring-white/20")}
                style={{ background: c }}
                aria-label={`Drawing colour ${c}`}
              />
            ))}
          </div>
          <div className="mt-2">
            <Toggle
              label="Keep for the whole clip"
              hint={`Off: a drawing shows for ±${ANNOTATION_WINDOW_S} s around the moment it was drawn`}
              checked={p.annotationPinned}
              onChange={p.onAnnotationPinned}
            />
          </div>
          <p className="mt-1 text-[11px] leading-snug text-subtle">
            {p.annotationTool
              ? "Draw on the tactical board — the video pauses while you draw. Esc to stop."
              : "Pick a tool, then draw on the tactical board."}{" "}
            {p.annotations.length} drawing{p.annotations.length === 1 ? "" : "s"} · included in the PNG and video exports.
          </p>
          <BoardSaveStatus status={p.boardStatus} onRetry={p.onRetryBoardSave} />
        </Section>
      </div>
    </aside>
  );
}

function KeyMoments({
  moments,
  onAdd,
  onRemove,
  onSeek,
  currentTime,
}: {
  moments: KeyMoment[];
  onAdd: (title: string) => void;
  onRemove: (id: string) => void;
  onSeek: (t: number) => void;
  currentTime: () => number;
}) {
  const [title, setTitle] = useState("");
  const add = () => {
    const t = title.trim();
    if (!t) return;
    onAdd(t.slice(0, 80));
    setTitle("");
  };
  return (
    <Section icon={Bookmark} title="Key moments" right={<span className="text-[10px] text-subtle">{moments.length}</span>}>
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={80}
          placeholder="e.g. Lost the ball, good press…"
          className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-bg/60 px-2.5 text-xs text-fg placeholder:text-subtle focus:border-white/30 focus:outline-none"
          aria-label="Key moment title"
        />
        <button
          type="submit"
          disabled={!title.trim()}
          className="flex h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-xs text-muted transition hover:text-fg disabled:opacity-40"
          title={`Mark the current moment (${formatTime(currentTime(), true)})`}
        >
          <Plus className="size-3.5" /> Mark
        </button>
      </form>
      {moments.length === 0 ? (
        <p className="mt-2 text-[11px] leading-snug text-subtle">Pause on an important moment, give it a title and press Mark. It appears on the timeline.</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {moments.map((m) => (
            <li key={m.id} className="group flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-white/5">
              <button onClick={() => onSeek(m.t)} className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs" title="Jump to this moment">
                <span className="size-2 shrink-0 rotate-45 rounded-[1px] bg-warn" />
                <span className="font-mono text-[11px] text-subtle">{formatTime(m.t, true)}</span>
                <span className="truncate text-fg/90">{m.title}</span>
              </button>
              <button onClick={() => onRemove(m.id)} className="text-subtle opacity-0 transition hover:text-danger group-hover:opacity-100" aria-label={`Remove ${m.title}`}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function BoardSaveStatus({ status, onRetry }: { status: BoardStatus; onRetry: () => void }) {
  if (status === "local") return <p className="mt-1 text-[10px] text-subtle">Demo: saved in this browser only.</p>;
  if (status === "loading" || status === "saving")
    return (
      <p className="mt-1 flex items-center gap-1 text-[10px] text-subtle">
        <Loader2 className="size-3 animate-spin" /> {status === "loading" ? "Loading your board…" : "Saving…"}
      </p>
    );
  if (status === "error")
    return (
      <p className="mt-1 flex items-center gap-1 text-[10px] text-danger">
        <CloudOff className="size-3" /> Not saved —{" "}
        <button onClick={onRetry} className="underline">
          retry
        </button>
      </p>
    );
  return <p className="mt-1 text-[10px] text-subtle">Saved to your account.</p>;
}

function PitchStatus({ bus, notes }: { bus: FrameBus; notes: string[] }) {
  const [calibrated, setCalibrated] = useState(true);
  const [inClip, setInClip] = useState(true);
  useEffect(() => {
    let last = 0;
    return bus.register((d) => {
      const now = performance.now();
      if (now - last < 200) return; // ~5 Hz is plenty for text
      last = now;
      setInClip(d.sample.frame !== null);
      setCalibrated(d.sample.calibrated);
    });
  }, [bus]);
  const state = !inClip
    ? { tone: "text-subtle", dot: "bg-subtle", text: "Outside the analysed part of the clip" }
    : calibrated
      ? { tone: "text-primary", dot: "bg-primary", text: "Camera calibrated: players placed on the pitch" }
      : { tone: "text-warn", dot: "bg-warn", text: "Camera not calibrated on this frame: pitch view paused" };
  return (
    <Section icon={Eye} title="Pitch view">
      <p className={cn("flex items-center gap-2 text-xs", state.tone)}>
        <span className={cn("size-2 shrink-0 rounded-full", state.dot)} />
        {state.text}
      </p>
      <p className="mt-2 flex items-center gap-2 text-[11px] leading-snug text-subtle">
        <span className="size-3 shrink-0 rounded-full border border-dashed border-white/70" />
        Dashed outline: position bridged over a short detection gap.
      </p>
      {notes.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {notes.map((n) => (
            <li key={n} className="flex gap-2 text-[11px] leading-snug text-muted">
              <span className="mt-1.5 size-1 shrink-0 rounded-full bg-subtle" />
              {n}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function SelectedPlayer({
  track,
  overrides,
  onOverride,
  onClose,
  onSeek,
  teamColor,
}: {
  track: TrackSummary;
  overrides: Record<number, TeamId>;
  onOverride: (id: number, t: TeamId | null) => void;
  onClose: () => void;
  onSeek: (t: number) => void;
  teamColor: (t: TeamId) => string;
}) {
  const team = overrides[track.track_id] ?? track.team;
  return (
    <section className="border-b border-line bg-accent/5 px-4 py-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-full font-mono text-xs font-semibold text-white ring-2 ring-white/40" style={{ background: teamColor(team) }}>
            {track.track_id}
          </span>
          <div>
            <div className="text-sm font-medium">Track #{track.track_id}</div>
            <div className="text-[11px] text-muted capitalize">
              {track.role} · team conf. {(track.team_confidence * 100).toFixed(0)}%
            </div>
          </div>
        </div>
        <button onClick={onClose} className="text-xs text-muted hover:text-fg">
          Close
        </button>
      </div>
      <dl className="mb-3 grid grid-cols-3 gap-2 text-center font-mono text-[11px]">
        <div className="rounded-lg bg-bg/50 py-1.5">
          <dt className="text-subtle">seen</dt>
          <dd>{track.frames_observed}f</dd>
        </div>
        <button className="rounded-lg bg-bg/50 py-1.5 hover:bg-white/10" onClick={() => onSeek(track.first_seen)}>
          <dt className="text-subtle">first</dt>
          <dd>{track.first_seen.toFixed(1)}s</dd>
        </button>
        <button className="rounded-lg bg-bg/50 py-1.5 hover:bg-white/10" onClick={() => onSeek(track.last_seen)}>
          <dt className="text-subtle">last</dt>
          <dd>{track.last_seen.toFixed(1)}s</dd>
        </button>
      </dl>
      <div className="text-[11px] uppercase tracking-wider text-subtle">Assign team</div>
      <div className="mt-1.5 grid grid-cols-4 gap-1">
        {(["A", "B", "referee", "unknown"] as TeamId[]).map((t) => (
          <button
            key={t}
            onClick={() => onOverride(track.track_id, t === track.team && !overrides[track.track_id] ? null : t)}
            className={cn("rounded-md border px-1 py-1.5 text-[11px] capitalize transition", team === t ? "border-white/40 bg-white/10 text-fg" : "border-line text-muted hover:text-fg")}
          >
            <span className="mr-1 inline-block size-1.5 rounded-full align-middle" style={{ background: teamColor(t) }} />
            {t === "A" || t === "B" ? t : t === "referee" ? "Ref" : "?"}
          </button>
        ))}
      </div>
      {overrides[track.track_id] && (
        <button onClick={() => onOverride(track.track_id, null)} className="mt-2 text-[11px] text-accent hover:underline">
          Reset to automatic ({track.team})
        </button>
      )}
    </section>
  );
}
