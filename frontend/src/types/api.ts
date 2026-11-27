export type VideoStatus = "uploaded" | "queued" | "processing" | "completed" | "failed";

export interface VideoMetadata {
  width: number;
  height: number;
  fps: number;
  frame_count: number;
  duration: number;
  codec: string | null;
  size_bytes: number;
}

export interface JobInfo {
  status: VideoStatus;
  progress: number; // 0..1
  stage: string | null;
  message: string | null;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface CalibrationPoint {
  image: [number, number];
  pitch: [number, number];
  label?: string | null;
}

export interface CalibrationAnchor {
  timestamp: number;
  points: CalibrationPoint[];
  reprojection_error_m: number | null;
}

export interface VideoRecord {
  id: string;
  title: string;
  original_filename: string;
  created_at: string;
  metadata: VideoMetadata;
  job: JobInfo;
  clip: { start: number; end: number } | null;
  calibration: CalibrationAnchor[];
  has_thumbnail: boolean;
  has_tactical_data: boolean;
}

export interface ProcessRequest {
  start: number;
  end: number;
  stride: number;
  detection_confidence: number;
}

export interface HealthInfo {
  status: "ok";
  version: string;
  capabilities: {
    detector_available: boolean;
    detector_model: string;
    detector_error: string | null;
    tracker: string;
    ffmpeg_available: boolean;
    keypoint_calibrator: boolean;
    device: string;
  };
  auth?: { registration_open: boolean };
  limits: { max_upload_mb: number; max_clip_seconds: number; allowed_extensions: string[] };
}

/* ------------------------------------------------------------------ auth */
export type UserRole = "user" | "admin";

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  created_at: string;
}

export interface AuthResponse {
  user: User;
  access_token: string;
  token_type: "bearer";
  expires_in: number;
}
