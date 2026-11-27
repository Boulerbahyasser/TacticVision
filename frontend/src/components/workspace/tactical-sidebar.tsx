"use client";

import { useEffect, useState } from "react";
import { Activity, Eye, Info, Layers, MousePointerClick, PenLine, Trash2, Users } from "lucide-react";
import type { TacticalData, TeamId, TrackSummary } from "@/types/tactical";
import { NEUTRAL_COLORS, type Annotation, type ViewSettings } from "@/lib/render";
import type { TeamShape } from "@/lib/tactics";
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
  annotateMode: boolean;
  onAnnotateMode: (v: boolean) => void;
  annotationColor: string;
  onAnnotationColor: (c: string) => void;
  annotations: Annotation[];
  onClearAnnotations: () => void;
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

const TEAM_LABELS: Record<TeamId, string> = { A: "Team A", B: "Team B", referee: "Referee", unknown: "Unknown" };

export function TacticalSidebar(p: Props) {
  const { settings: s, onSettings, data } = p;
  const set = <K extends keyof ViewSettings>(k: K, v: ViewSettings[K]) => onSettings({ ...s, [k]: v });
  const teamColor = (t: TeamId) => (t === "A" || t === "B" ? s.teamColors[t] : NEUTRAL_COLORS[t]);
  const focus: "all" | "A" | "B" = s.visibleTeams.A && s.visibleTeams.B ? "all" : s.visibleTeams.A ? "A" : s.visibleTeams.B ? "B" : "all";
  const calibratedPct = data.summary.frames_total ? Math.round((100 * data.summary.frames_calibrated) / data.summary.frames_total) : 0;
  const track = data.tracks.find((t) => t.track_id === p.selectedTrack) ?? null;

  return (
    <aside className="flex flex-col overflow-hidden rounded-2xl border border-line bg-panel xl:h-full xl:min-h-0">
      <div className="xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
        <Section icon={Activity} title="Analysis">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat label="Calibrated" value={`${calibratedPct}%`} tone={calibratedPct > 80 ? "good" : calibratedPct > 0 ? "warn" : "bad"} />
            <Stat label="Tracks" value={String(data.summary.tracks_total)} />
            <Stat label="Avg visible" value={data.summary.mean_visible_players.toFixed(1)} />
          </div>
          {data.summary.notes.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {data.summary.notes.map((n) => (
                <li key={n} className="flex gap-2 text-[11px] leading-snug text-muted">
                  <span className="mt-1.5 size-1 shrink-0 rounded-full bg-subtle" />
                  {n}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <LiveMetrics bus={p.bus} settings={s} />

        {track && <SelectedPlayer track={track} overrides={p.overrides} onOverride={p.onOverride} onClose={() => p.onSelectTrack(null)} onSeek={p.onSeek} teamColor={teamColor} />}

        <Section icon={Layers} title="Layers">
          <Toggle label="Player detections" hint="Bounding boxes on the video" checked={s.showDetections} onChange={(v) => set("showDetections", v)} />
          <Toggle label="Team markers" hint="Broadcast-style ellipses at the players' feet" checked={s.showVideoMarkers} onChange={(v) => set("showVideoMarkers", v)} />
          <Toggle label="Player IDs" checked={s.showIds} onChange={(v) => set("showIds", v)} />
          <Toggle label="Movement trails" checked={s.showTrails} onChange={(v) => set("showTrails", v)} />
          <Toggle label="Movement arrows" hint="Where each player will be 2 s later (only for players tracked continuously over that window)" checked={s.showArrows} onChange={(v) => set("showArrows", v)} />
          <Toggle label="Team lines" hint="Last-defender line of each team, from visible players only" checked={s.showTeamLines} onChange={(v) => set("showTeamLines", v)} />
          <Toggle label="Team shape" hint="Convex hull of each team's visible players" checked={s.showShapes} onChange={(v) => set("showShapes", v)} />
          <Toggle label="Formations" hint="Estimated only when ≥ 9 outfield players of a team are visible" checked={s.showFormations} onChange={(v) => set("showFormations", v)} />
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
                <span className="font-mono text-[11px] text-subtle">{data.summary.team_counts[t] ?? 0}</span>
              </div>
              <Switch checked={s.visibleTeams[t]} onCheckedChange={(v) => onSettings({ ...s, visibleTeams: { ...s.visibleTeams, [t]: v } })} />
            </div>
          ))}
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-subtle">
            <MousePointerClick className="mt-px size-3 shrink-0" /> Click a player on the video or the board to inspect it and correct its team.
          </p>
        </Section>

        <Section
          icon={PenLine}
          title="Annotations"
          right={
            p.annotations.length > 0 && (
              <button onClick={p.onClearAnnotations} className="flex items-center gap-1 text-[11px] text-muted hover:text-danger">
                <Trash2 className="size-3" /> Clear
              </button>
            )
          }
        >
          <Toggle label="Draw arrows on the board" checked={p.annotateMode} onChange={p.onAnnotateMode} />
          <div className="mt-2 flex items-center gap-2">
            {["#FACC15", "#F8FAFC", "#22C55E", "#38BDF8", "#F43F5E"].map((c) => (
              <button
                key={c}
                onClick={() => p.onAnnotationColor(c)}
                className={cn("size-5 rounded-full ring-offset-2 ring-offset-panel transition", p.annotationColor === c ? "ring-2 ring-white" : "ring-1 ring-white/20")}
                style={{ background: c }}
                aria-label={`Annotation colour ${c}`}
              />
            ))}
          </div>
          <p className="mt-2 text-[11px] text-subtle">
            {p.annotations.length} arrow{p.annotations.length === 1 ? "" : "s"} · each is shown for ±3 s around the moment it was drawn.
          </p>
        </Section>
      </div>
    </aside>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className="rounded-xl border border-line bg-bg/50 px-2 py-2">
      <div className={cn("font-display text-lg font-semibold tabular", tone === "good" && "text-primary", tone === "warn" && "text-warn", tone === "bad" && "text-danger")}>{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-subtle">{label}</div>
    </div>
  );
}

function LiveMetrics({ bus, settings }: { bus: FrameBus; settings: ViewSettings }) {
  const [shapes, setShapes] = useState<TeamShape[]>([]);
  const [calibrated, setCalibrated] = useState(true);
  const [visible, setVisible] = useState(0);
  useEffect(() => {
    let last = 0;
    return bus.register((d) => {
      const now = performance.now();
      if (now - last < 200) return; // ~5 Hz is plenty for text
      last = now;
      setShapes(d.shapes);
      setCalibrated(d.sample.calibrated);
      setVisible(d.sample.players.length);
    });
  }, [bus]);
  const fmt = (v: number | null, unit = "m") => (v === null ? "—" : `${v.toFixed(1)}${unit}`);
  return (
    <Section icon={Eye} title="Live metrics" right={<span className="text-[10px] text-subtle">{visible} visible · observed only</span>}>
      {!calibrated ? (
        <p className="text-xs text-warn">This frame is not calibrated. Metrics require pitch coordinates.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {shapes.map((sh) => (
            <div key={sh.team} className="rounded-xl border border-line bg-bg/50 p-2.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium">
                <span className="size-2 rounded-full" style={{ background: settings.teamColors[sh.team] }} />
                Team {sh.team}
                <span className="ml-auto font-mono text-[10px] text-subtle">{sh.visible} vis.</span>
              </div>
              <dl className="space-y-0.5 font-mono text-[11px]">
                <Row k="Width" v={fmt(sh.width)} />
                <Row k="Depth" v={fmt(sh.depth)} />
                <Row k="Last line" v={sh.defensiveLineX === null ? "—" : `x ${sh.defensiveLineX.toFixed(1)}`} />
                <Row k="Shape" v={sh.formation ?? "n/a"} />
              </dl>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-subtle">{k}</dt>
      <dd className="text-fg">{v}</dd>
    </div>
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
        <div className="rounded-lg bg-bg/50 py-1.5">
          <dt className="text-subtle">distance</dt>
          <dd>{track.distance_m === null ? "—" : `${track.distance_m.toFixed(0)}m`}</dd>
        </div>
        <button className="rounded-lg bg-bg/50 py-1.5 hover:bg-white/10" onClick={() => onSeek(track.first_seen)}>
          <dt className="text-subtle">first</dt>
          <dd>{track.first_seen.toFixed(1)}s</dd>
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
