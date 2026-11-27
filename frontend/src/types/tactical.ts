/**
 * Tactical data contract shared with the backend.
 * Mirrors `backend/app/models/tactical.py` (schema_version "1.1").
 *
 * Coordinate conventions
 * - Video coordinates: pixels in the ORIGINAL video resolution, origin top-left.
 * - Pitch coordinates: metres. x ∈ [0, length] from the left goal line to the right
 *   goal line, y ∈ [0, width] from the top touchline to the bottom touchline
 *   (as seen on the 2D board).
 */

export type TeamId = "A" | "B" | "referee" | "unknown";
export type PlayerRole = "player" | "goalkeeper" | "referee" | "unknown";

export interface PitchPosition {
  x: number;
  y: number;
}

/** [x1, y1, x2, y2] in original video pixels */
export type BBox = [number, number, number, number];

export interface PlayerObservation {
  track_id: number;
  team: TeamId;
  role: PlayerRole;
  bbox: BBox | null;
  /** Estimated ground contact point in video pixels (bottom-centre of bbox). */
  foot_point: [number, number] | null;
  /** Null when the frame is uncalibrated or the projection was rejected. */
  pitch_position: PitchPosition | null;
  confidence: number;
  /**
   * true  = directly detected in this frame
   * false = inferred (e.g. tracker-predicted through a short occlusion)
   */
  observed: boolean;
}

export interface BallObservation {
  bbox: BBox | null;
  pitch_position: PitchPosition | null;
  confidence: number;
  observed: boolean;
  /** Ball projection assumes ground contact; airborne balls project incorrectly. */
  assumes_ground_contact: boolean;
}

export type CalibrationSource = "manual" | "propagated" | "keypoint_model" | "synthetic" | "none";

export interface FrameData {
  frame_index: number;
  /** Seconds, in the time base of the ORIGINAL video (matches HTMLVideoElement.currentTime). */
  timestamp: number;
  calibration_valid: boolean;
  calibration_source: CalibrationSource;
  /** Mean reprojection / consistency error in metres when known. */
  calibration_error: number | null;
  players: PlayerObservation[];
  ball: BallObservation | null;
}

export interface TeamInfo {
  name: string;
  color: string;
}

export interface TrackSummary {
  track_id: number;
  team: TeamId;
  role: PlayerRole;
  /** Fraction of the track's frames that voted for `team`. */
  team_confidence: number;
  first_seen: number;
  last_seen: number;
  frames_observed: number;
  /** Metres covered over calibrated, consecutive observations only. */
  distance_m: number | null;
  manual_override: boolean;
}

export interface AnalysisSummary {
  frames_total: number;
  frames_calibrated: number;
  mean_visible_players: number;
  tracks_total: number;
  team_counts: Record<TeamId, number>;
  notes: string[];
}

export interface TacticalData {
  schema_version: string;
  video_id: string;
  /** "demo" data is SIMULATED. "analysis" comes from the computer vision pipeline. */
  source: "demo" | "analysis";
  fps: number;
  /** Interval between consecutive analysed frames, in seconds (fps * stride). */
  frame_interval: number;
  duration: number;
  clip: { start: number; end: number };
  video_size: { width: number; height: number };
  pitch: { length: number; width: number; units: "m" };
  teams: { A: TeamInfo; B: TeamInfo };
  tracks: TrackSummary[];
  frames: FrameData[];
  summary: AnalysisSummary;
  pipeline: Record<string, string | number | boolean | null>;
}
