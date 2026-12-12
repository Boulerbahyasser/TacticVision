import type { TacticalData, TeamId } from "@/types/tactical";

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function applyOverrides(data: TacticalData, overrides: Record<number, TeamId>): TacticalData {
  if (Object.keys(overrides).length === 0) return data;
  return {
    ...data,
    tracks: data.tracks.map((t) => (overrides[t.track_id] ? { ...t, team: overrides[t.track_id], manual_override: true } : t)),
    frames: data.frames.map((f) => ({
      ...f,
      players: f.players.map((p) => (overrides[p.track_id] ? { ...p, team: overrides[p.track_id] } : p)),
    })),
  };
}

export function exportJson(data: TacticalData, overrides: Record<number, TeamId>) {
  const out = applyOverrides(data, overrides);
  download(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }), `${data.video_id}-tactical.json`);
}

export function toCsv(data: TacticalData, overrides: Record<number, TeamId>): string {
  const rows = ["frame_index,timestamp,calibration_valid,track_id,team,role,observed,confidence,bbox_x1,bbox_y1,bbox_x2,bbox_y2,pitch_x,pitch_y"];
  for (const f of data.frames) {
    for (const p of f.players) {
      const b = p.bbox ?? [NaN, NaN, NaN, NaN];
      rows.push(
        [
          f.frame_index,
          f.timestamp.toFixed(3),
          f.calibration_valid,
          p.track_id,
          overrides[p.track_id] ?? p.team,
          p.role,
          p.observed,
          p.confidence.toFixed(3),
          ...b.map((v) => (Number.isNaN(v) ? "" : v.toFixed(1))),
          p.pitch_position ? p.pitch_position.x.toFixed(2) : "",
          p.pitch_position ? p.pitch_position.y.toFixed(2) : "",
        ].join(","),
      );
    }
  }
  return rows.join("\n");
}

export function exportCsv(data: TacticalData, overrides: Record<number, TeamId>) {
  download(new Blob([toCsv(data, overrides)], { type: "text/csv" }), `${data.video_id}-positions.csv`);
}

export function exportCanvasPng(canvas: HTMLCanvasElement, filename: string) {
  canvas.toBlob((blob) => blob && download(blob, filename), "image/png");
}

export function downloadBlob(blob: Blob, filename: string) {
  download(blob, filename);
}
