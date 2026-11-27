import type { AuthResponse, CalibrationPoint, HealthInfo, ProcessRequest, User, VideoRecord } from "@/types/api";
import type { TacticalData, TeamId } from "@/types/tactical";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");

/**
 * Fired when the server answers 401 to a signed-in request (session expired or revoked).
 * The AuthProvider listens for it and sends the user to the sign-in page.
 */
export const UNAUTHORIZED_EVENT = "tactivision:unauthorized";

function notifyUnauthorized(path: string) {
  if (typeof window !== "undefined" && !path.startsWith("/api/auth/")) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? 15000);
  let res: Response;
  try {
    // credentials: the session lives in an httpOnly cookie set by the API
    res = await fetch(`${API_URL}${path}`, { ...init, credentials: "include", signal: controller.signal });
  } catch (e) {
    throw new ApiError(
      (e as Error).name === "AbortError" ? "The analysis server did not respond in time." : "Cannot reach the analysis server. Is the backend running?",
      0,
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* ignore */
    }
    if (res.status === 401) notifyUnauthorized(path);
    throw new ApiError(detail || `Request failed (${res.status})`, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  health: () => request<HealthInfo>("/api/health", { timeoutMs: 4000 }),

  // ---- auth
  me: () => request<User>("/api/auth/me", { timeoutMs: 6000 }),
  login: (email: string, password: string) => request<AuthResponse>("/api/auth/login", json({ email, password })),
  register: (email: string, password: string, fullName: string) =>
    request<AuthResponse>("/api/auth/register", json({ email, password, full_name: fullName })),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),

  // ---- videos
  listVideos: () => request<VideoRecord[]>("/api/videos"),
  getVideo: (id: string) => request<VideoRecord>(`/api/videos/${encodeURIComponent(id)}`),
  getStatus: (id: string) => request<VideoRecord["job"]>(`/api/videos/${encodeURIComponent(id)}/status`),
  deleteVideo: (id: string) => request<void>(`/api/videos/${encodeURIComponent(id)}`, { method: "DELETE" }),
  cancel: (id: string) => request<VideoRecord["job"]>(`/api/videos/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  process: (id: string, body: ProcessRequest) => request<VideoRecord>(`/api/videos/${encodeURIComponent(id)}/process`, json(body)),
  setCalibration: (id: string, timestamp: number, points: CalibrationPoint[]) =>
    request<VideoRecord>(`/api/videos/${encodeURIComponent(id)}/calibration`, json({ timestamp, points })),
  clearCalibration: (id: string) => request<VideoRecord>(`/api/videos/${encodeURIComponent(id)}/calibration`, { method: "DELETE" }),
  tacticalData: (id: string) => request<TacticalData>(`/api/videos/${encodeURIComponent(id)}/tactical-data`, { timeoutMs: 60000 }),
  setTrackTeam: (id: string, trackId: number, team: TeamId | null) =>
    request<{ ok: true }>(`/api/videos/${encodeURIComponent(id)}/tracks/${trackId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ team }),
    }),
  streamUrl: (id: string) => `${API_URL}/api/videos/${encodeURIComponent(id)}/stream`,
  thumbnailUrl: (id: string) => `${API_URL}/api/videos/${encodeURIComponent(id)}/thumbnail`,

  /** Multipart upload with progress (fetch has no upload progress events). */
  upload(file: File, title: string, onProgress: (fraction: number) => void): Promise<VideoRecord> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_URL}/api/videos/upload`);
      xhr.withCredentials = true; // send the session cookie
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onerror = () => reject(new ApiError("Upload failed: cannot reach the analysis server.", 0));
      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* ignore */
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(body as VideoRecord);
        else if (xhr.status === 401) {
          notifyUnauthorized("/api/videos/upload");
          reject(new ApiError((body as { detail?: string })?.detail ?? "Please sign in to continue.", 401));
        } else reject(new ApiError((body as { detail?: string })?.detail ?? `Upload failed (${xhr.status})`, xhr.status));
      };
      const form = new FormData();
      form.append("file", file);
      form.append("title", title);
      xhr.send(form);
    });
  },
};

export const DEMO_ID = "demo";
export const DEMO_VIDEO_URL = "/demo/demo-match.mp4";
export const DEMO_DATA_URL = "/demo/demo-tactical.json";

export async function loadDemoData(): Promise<TacticalData> {
  const res = await fetch(DEMO_DATA_URL);
  if (!res.ok) throw new ApiError("Demo data is missing. Run `python backend/scripts/generate_demo.py`.", res.status);
  return (await res.json()) as TacticalData;
}
