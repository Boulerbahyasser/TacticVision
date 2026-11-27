import type { FrameData, PlayerObservation, TacticalData } from "@/types/tactical";

export function player(track_id: number, x: number | null, y: number | null, extra: Partial<PlayerObservation> = {}): PlayerObservation {
  return {
    track_id,
    team: "A",
    role: "player",
    bbox: [100, 100, 120, 160],
    foot_point: [110, 160],
    pitch_position: x === null || y === null ? null : { x, y },
    confidence: 0.9,
    observed: true,
    ...extra,
  };
}

export function frame(frame_index: number, fps: number, players: PlayerObservation[], calibrated = true): FrameData {
  return {
    frame_index,
    timestamp: frame_index / fps,
    calibration_valid: calibrated,
    calibration_source: calibrated ? "manual" : "none",
    calibration_error: null,
    players,
    ball: null,
  };
}

export function dataset(frames: FrameData[], fps = 25, stride = 1): TacticalData {
  return {
    schema_version: "1.1",
    video_id: "test",
    source: "analysis",
    fps,
    frame_interval: stride / fps,
    duration: 10,
    clip: { start: 0, end: 10 },
    video_size: { width: 1280, height: 720 },
    pitch: { length: 105, width: 68, units: "m" },
    teams: { A: { name: "A", color: "#f00" }, B: { name: "B", color: "#00f" } },
    tracks: [],
    frames,
    summary: { frames_total: frames.length, frames_calibrated: 0, mean_visible_players: 0, tracks_total: 0, team_counts: { A: 0, B: 0, referee: 0, unknown: 0 }, notes: [] },
    pipeline: {},
  };
}
