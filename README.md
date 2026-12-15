# TactiVision AI
Web app URL : https://tacticvision.onrender.com
AI-assisted football tactical analysis: upload a broadcast clip and explore it as a **synchronized
pair of views** — the original footage (with detection/tracking overlays) on the left and an animated
top-down **2D tactical board** on the right.

- **Frontend**: Next.js 16 · TypeScript (strict) · Tailwind CSS 4 · shadcn-style Radix components · Lucide · Framer Motion · Canvas/SVG
- **Backend**: FastAPI · OpenCV · FFmpeg (bundled via `imageio-ffmpeg`) · NumPy
- **Data & auth**: PostgreSQL (SQLite for local dev) via SQLAlchemy · bcrypt passwords · JWT Bearer tokens
- **Deployment**: Docker Compose (frontend, backend, PostgreSQL)
- **Vision**: Ultralytics YOLO (detection) · ByteTrack (tracking) · jersey-colour k-means (teams) ·
  homography calibration with optical-flow propagation and pitch-line refinement

> **Demo mode** (`/analysis/demo`) uses a *simulated* match — synthetic trajectories rendered from a virtual
> broadcast camera. It is labelled SIMULATED everywhere in the UI and needs no models or backend.
> Real uploads go through the actual computer-vision pipeline; nothing is silently faked.

---

## Quick start

### Option A — Docker (recommended)

Prerequisites: Docker Desktop (or Docker Engine + Compose v2).

```bash
cp .env.example .env        # set POSTGRES_PASSWORD and TACTIVISION_SECRET_KEY
docker compose up --build   # first build downloads PyTorch (CPU) — a few minutes
```

Open <http://localhost:3000> (use `localhost`, not `127.0.0.1`: the API only accepts requests from that origin (CORS)),
create an account — **the first account becomes the administrator** — and upload a clip.
API docs: <http://localhost:8000/docs>. Data lives in the `db-data` and `media-data` volumes
(`docker compose down -v` deletes them). GPU: see `docker-compose.gpu.yml`.

### Option B — local development

Prerequisites: **Node.js ≥ 20**, **Python 3.10–3.12**. No GPU required. FFmpeg is optional (a bundled
binary from `imageio-ffmpeg` is used when `ffmpeg` is not on `PATH`).

### 1. Backend (FastAPI, port 8000)

```bash
cd backend
python -m venv .venv
# Windows:  .venv\Scripts\activate        macOS/Linux:  source .venv/bin/activate

# CPU-only PyTorch (skip this line if you have CUDA and want the GPU build)
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt

uvicorn app.main:app --port 8000          # add --reload while developing
```

The first analysis downloads the default YOLO weights (`yolo11s.pt`, ~19 MB) automatically.
Without `TACTIVISION_DATABASE_URL`, records go to a SQLite file (`storage/tactivision.db`) — no database
server needed. Videos analysed before accounts existed can be attached to a user with
`python scripts/import_file_store.py you@example.com` (register first).

### 2. Frontend (Next.js, port 3000)

```bash
cd frontend
npm install
npm run dev                                 # or: npm run build && npm start
```

Open <http://localhost:3000>. The demo works even if the backend is not running.

### 3. Tests & checks

```bash
cd backend  && python -m pytest             # 39 tests: API, Bearer auth & media tokens, per-user isolation, coach board, projection, calibration, teams, gap filling, end-to-end pipeline
cd frontend && npm test                     # 38 tests: sync engine, sampling/interpolation, homography, pitch geometry, coach drawings
cd frontend && npm run typecheck && npm run lint && npm run build
```

### Regenerating the simulated demo (optional)

```bash
cd backend && python scripts/generate_demo.py      # writes frontend/public/demo/demo-match.mp4 + demo-tactical.json
```

---

## Using the app

1. **Upload** (`/upload`) — MP4/MOV/WebM. The file is validated (extension, MIME, size, decodability),
   probed, converted to a browser-safe H.264 MP4 if needed, and thumbnailed.
2. **Clip & calibrate** — choose a clip of up to 60 s, a frame stride and a detection threshold. Then
   calibrate: click a landmark on the mini-pitch, click the same point in the frame, repeat (≥ 4, ideally
   6+ spread out). The fitted pitch lines are drawn over the frame live so you can check the fit. You can
   save anchors at several moments (useful after big camera moves).
3. **Process** — runs in a background job; progress and errors are shown live (and on the dashboard).
4. **Workspace** (`/analysis/<id>`) — synchronized video + 2D pitch view, shared timeline, layer toggles,
   live calibration status, click-to-inspect players, one-click team correction (persisted), a coach
   board (arrows, lines, zones, freehand, text — for a moment or the whole clip) and key moments on the
   timeline, both saved to your account, and
   export (JSON, CSV, PNG snapshot of the board, WebM video of the 2D board).

Keyboard: `Space` play/pause · `,` / `.` frame step · `←` / `→` ±5 s · `Esc` deselect.

---

## Architecture

```text
tactivision-ai/
  docker-compose.yml              frontend + backend + PostgreSQL (docker-compose.gpu.yml: NVIDIA override)
  .env.example                    Compose settings (DB password, session secret, URLs)
  models/                         optional custom detector weights, mounted read-only at /models
  frontend/
    Dockerfile                    multi-stage build → Next.js standalone server
    src/app/                      landing, dashboard, upload flow, analysis workspace (routes)
    src/components/workspace/    video panel, tactical pitch, timeline, sidebar, frame bus
    src/components/upload/       calibration editor
    src/components/auth/         AuthProvider, RequireAuth, login/register form
    src/components/{ui,pitch,…}   shadcn-style primitives, pitch SVG, branding
    src/lib/                      sync engine, sampling/interpolation, homography, tactics, render, api
    src/types/                    shared data contract (mirrors backend models)
    public/demo/                  simulated demo clip + data
  backend/
    Dockerfile                    python:3.12-slim + FFmpeg + CPU PyTorch + baked YOLO weights
    docs/uml/                     PlantUML diagrams (use case, class, sequence, activity, state, ERD, deployment)
    app/main.py                   FastAPI app factory, CORS, error handling, /api/health
    app/api/videos.py             REST endpoints (per-user)
    app/api/auth.py               register / login / logout / me
    app/db/                       SQLAlchemy engine + tables (users, videos, jobs, calibration, overrides)
    app/core/config.py            env-based settings
    app/models/                   Pydantic data contract (tactical.py, video.py)
    app/services/                 auth (bcrypt, JWT), storage (DB + files), media (probe/transcode/thumbnail), jobs, analysis glue, tactics summary, synthetic demo
    app/vision/
      detection/                  YOLO detector (COCO or football-specific weights)
      tracking/                   ByteTrack wrapper + ball tracker
      classification/             jersey-colour team classifier
      calibration/                pitch model, homography fit/validation, camera motion, line refinement,
                                  propagation, optional keypoint-model calibrator
      projection/                 foot-point → pitch projection
      pipeline.py                 orchestration
    scripts/generate_demo.py
    scripts/import_file_store.py  attach videos from the old file-only storage to a user
    tests/
  sample-data/                    notes + keypoint-config template (no footage is bundled)
```

### API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | capabilities (device, detector, FFmpeg) and limits — **public** |
| `POST` | `/api/auth/register` | create an account `{email, password, full_name}` → `{user, access_token, token_type: "bearer"}` — **public** |
| `POST` | `/api/auth/login` | `{email, password}` → `{user, access_token, token_type: "bearer"}` — **public** |
| `POST` | `/api/auth/logout` | 204; the client discards its tokens (JWTs are stateless) |
| `GET` | `/api/auth/media-token` | token for `<video>`/`<img>` URLs (`?token=`): can only read the user's media files |
| `GET` | `/api/auth/me` | the signed-in user |
| `POST` | `/api/videos/upload` | multipart upload (`file`, `title`) |
| `GET` | `/api/videos` | list videos |
| `GET` | `/api/videos/{id}` | video record (metadata, job, calibration anchors) |
| `DELETE` | `/api/videos/{id}` | delete video and results |
| `GET` | `/api/videos/{id}/stream` | browser-playable video (HTTP Range → precise seeking) |
| `GET` | `/api/videos/{id}/thumbnail` | JPEG thumbnail |
| `POST` / `DELETE` | `/api/videos/{id}/calibration` | add a calibration anchor (≥ 4 correspondences) / clear |
| `POST` | `/api/videos/{id}/process` | start analysis `{start, end, stride, detection_confidence}` → 202 |
| `POST` | `/api/videos/{id}/cancel` | cancel a running job |
| `GET` | `/api/videos/{id}/status` | job status / progress / stage / error |
| `GET` | `/api/videos/{id}/tracking` | raw per-frame tracks, camera-motion quality, homographies |
| `GET` | `/api/videos/{id}/tactical-data` | tactical data contract (with manual team corrections applied) |
| `PATCH` | `/api/videos/{id}/tracks/{track_id}` | manual team correction `{team: "A"\|"B"\|"referee"\|"unknown"\|null}` |
| `GET` / `PUT` | `/api/videos/{id}/board` | coach board: drawings (arrow, line, zone, pen, text) and key moments; saved automatically by the workspace |

All `/api/videos` routes require `Authorization: Bearer <access token>`. Video streaming and thumbnails
also accept `?token=<media token>`, because `<video>`/`<img>` tags cannot send headers.
Users only see their own videos — another user's video answers 404; administrators see all.
Interactive docs: <http://localhost:8000/docs>. Processing runs on a single local worker thread
(`services/jobs.py`); records (users, videos, jobs, calibration, team corrections) are in the database,
large files (videos, `tactical.json`, `tracking.json`) in `<data dir>/videos/<id>/`. Jobs interrupted by a
restart are marked failed on startup.

### Data contract (`schema_version` 1.1)

Defined once per side — `backend/app/models/tactical.py` and `frontend/src/types/tactical.ts` — and kept identical.

```jsonc
{
  "schema_version": "1.1",
  "video_id": "v20261114…",
  "source": "analysis",                 // "demo" = SIMULATED
  "fps": 25, "frame_interval": 0.08,    // seconds between analysed frames (stride / fps)
  "duration": 30.0, "clip": { "start": 0, "end": 10 },
  "video_size": { "width": 1280, "height": 720 },
  "pitch": { "length": 105, "width": 68, "units": "m" },
  "teams": { "A": { "name": "Team A", "color": "#EF4444" }, "B": { … } },
  "tracks": [ { "track_id": 7, "team": "A", "role": "player", "team_confidence": 0.97,
                "first_seen": 0.0, "last_seen": 9.9, "frames_observed": 120, "distance_m": 41.3,
                "manual_override": false } ],
  "frames": [ {
    "frame_index": 250, "timestamp": 10.0,          // original-video time base (= <video>.currentTime)
    "calibration_valid": true, "calibration_source": "propagated", "calibration_error": 0.12,
    "players": [ { "track_id": 7, "team": "A", "role": "player",
                   "bbox": [300, 120, 350, 240], "foot_point": [325, 240],
                   "pitch_position": { "x": 42.5, "y": 31.2 },   // metres; null if uncalibrated
                   "confidence": 0.94, "observed": true } ],
    "ball": { "bbox": […], "pitch_position": { … }, "confidence": 0.41, "observed": true, "assumes_ground_contact": true }
  } ],
  "summary": { "frames_total": 125, "frames_calibrated": 125, "mean_visible_players": 14.2, … , "notes": [ … ] },
  "pipeline": { "detector": "ultralytics:yolo11n.pt", "tracker": "ByteTrack (ultralytics)", … }
}
```

Pitch coordinates: `x ∈ [0, 105]` from the left goal line, `y ∈ [0, 68]` from the top touchline.

---

## Synchronization design

- The `<video>` element's `currentTime` is the **only clock**. There is no independent animation timer.
- `SyncEngine` (`src/lib/sync.ts`) runs a single `requestAnimationFrame` loop **while the video plays** and
  goes idle when paused; media events (`seeked`, `ratechange`, `pause`, …) trigger an immediate redraw, so
  seeking, frame stepping and speed changes are reflected instantly.
- On each tick the workspace derives the frame **once** (`sampleAt` → look-ahead) and
  publishes it on a `FrameBus` to every renderer (video overlay, 2D pitch, sidebar status), so all
  views always show the same instant.
- `sampleAt(data, t)` picks the last analysed frame `≤ t` (binary search) and **interpolates only when safe**:
  the same track ID exists in both neighbouring frames, both frames are calibrated, no analysed frame is
  missing in between, and the implied speed is ≤ 12 m/s (otherwise it's treated as an ID switch). Trails
  break at gaps under the same rules. Outside the analysed clip, or inside a gap, nothing is drawn.
- Unit tests cover all of the above with a fake video clock and scheduler (`src/lib/__tests__/`).

---

## Computer-vision pipeline

| Step | Implementation | Notes |
| --- | --- | --- |
| 1. Video | OpenCV decode of the browser-playable copy | Analysing the same file the browser plays keeps both on one time base. Timestamps = `frame_index / fps` (constant frame rate; non-H.264 inputs are transcoded to CFR). |
| 2. Detection | Ultralytics YOLO (`yolo11s.pt` at 1280 px by default, CPU) | COCO weights give `person` + `sports ball`. Football-specific weights with `player/goalkeeper/referee/ball` classes are mapped automatically (`TACTIVISION_DETECTOR_MODEL`). |
| 3. Tracking | ByteTrack (Ultralytics' maintained implementation), decoupled from the detector | Buffer ≈ 1.5 s for occlusions; ball: single-candidate tracker with motion gating. |
| 4. Teams | Torso crop → grass pixels removed → median CIE-Lab → per-track aggregation → k-means (k = 2) | Tracks far from both kit centroids become `unknown` (typically referees/keepers). Detector-provided `referee` classes win. Manual correction in the UI. |
| 5. Calibration | Manual anchors (≥ 4 landmark clicks, RANSAC fit, validation) → frame-to-frame camera motion (LK optical flow on static structure, people masked, forward-backward check, RANSAC homography) → **pitch-line refinement** (white-line mask → ICP against the 105 × 68 line model) | A refinement is only accepted when well-constrained (≥ 2 marking elements, 2-D spread, low residual, consistent with prediction); it resets drift. Frames where motion is lost (cuts/replays), the result is implausible, or the drift budget is exceeded are marked **uncalibrated** — no coordinates are fabricated. Optional automatic anchors from a pitch-keypoint model. |
| 6. Projection | Bottom-centre of the bbox → homography → metres | Points > 4 m outside the pitch are rejected. Ball projection assumes ground contact (flagged in data). |
| 7. Tactics | Visible-player counts, trajectories, distance (calibrated consecutive frames only), team width/depth, convex hull, last-defender line (≥ 3 visible outfield players), formation estimate (≥ 9 visible outfield players) | All metrics state they use **observed players only**. Attack direction is inferred from where each team spends the clip. |

### Validation results (this machine: CPU only)

- **Synthetic ground-truth test** (`tests/test_pipeline_synthetic.py`, oracle detector, real tracking /
  teams / calibration / projection on a rendered panning-zooming broadcast clip): ≥ 95 % of frames
  calibrated, median position error < 0.4 m, p90 < 1 m, team labels > 90 % consistent, < 1.5 track IDs per
  player.
  Without pitch-line refinement, chained camera motion drifted to ~3.5 m error within 4 s — the refinement
  keeps it at ~0.2 m.
- **Full stack through the API with the real YOLO model** on the synthetic clip (10 s, stride 2): 52 s on
  CPU, 126/126 frames calibrated (125 line-refined), projected positions within **0.40 m median / 0.64 m
  p90** of ground truth. YOLO detected only ~3 of ~19 visible *stylised* players per frame — expected for
  synthetic figures, so **detection quality on real footage has not been measured here** (no real clip was
  available, and none is bundled).

---

## Limitations (honest status)

- **Automatic calibration is optional and not perfect.** With `models/pitch-keypoints.pt` present (a
  third-party 29-point YOLO11-pose model trained on SoccerNet, not bundled: see `models/README.md`), the
  pipeline calibrates frames by itself; it needs ≥ 4 confident landmarks, so close-ups and mid-pitch
  shots often fail. **Manual anchors always take priority**: the model only fills frames they do not reach.
  Check the keypoint map on your clip with `docker compose exec backend python scripts/check_keypoint_map.py`.
  Without the model, calibration needs one manual anchor (≥ 4 clicks) per continuous camera shot.
- **Scene cuts / replays / close-ups** break calibration (frames become uncalibrated) until the next anchor.
- **Scoreboard/overlay graphics** are static in the image and can bias camera-motion estimation if they
  dominate the textured area; the line refinement usually corrects this, but not always.
- **COCO YOLO** cannot distinguish referees/goalkeepers; they become `unknown` or get a team by colour.
  Use football-specific weights or the manual correction for better results. Small, distant players and
  the ball are often missed at `imgsz=960`; raise `TACTIVISION_DETECTOR_IMGSZ` (slower) if needed.
- **Foot point = bottom of the box**: off by ~0.3–1 m when the box is cut by occlusion or the player jumps.
- **Ball height** is unknown; airborne balls project to the wrong place (flagged `assumes_ground_contact`).
- **Off-screen players are never estimated.** Short detection gaps (≤ 0.6 s for players, ≤ 0.8 s for the ball)
  are bridged by linear interpolation and drawn with a dashed outline; longer gaps stay empty.
- **No statistics**: the project's output is the synchronized 2D visualisation only.
- Single analysis worker (in-process thread) — run the backend as **one** process; assumes constant frame rate.
- Database tables are created on startup; there is no migration tool (Alembic) yet, so schema changes
  need a fresh database. Sessions are stateless JWTs: signing out discards the token on the client, but a copied token
  stays valid until it expires. No password reset or e-mail verification yet; no login rate-limiting.

## Remaining work / roadmap

1. Train our own pitch-keypoint model on a dataset with a clear licence (replacing the third-party weights).
2. Football-specific detector weights (players/goalkeepers/referees/ball) and a better ball tracker
   (interpolation over short gaps, height estimation).
3. Re-identification across cuts and longer occlusions; jersey-number OCR.
4. Persisted annotations on the backend; video export with overlays burned in.
5. Job queue with multiple workers (e.g. Redis + a worker container) and cancellation checkpoints in detection batches.
6. Alembic migrations, password reset, login rate-limiting, HTTPS reverse proxy for deployment.

## Configuration

Docker: copy `.env.example` → `.env` (database password, session secret, public URLs, detector).
Backend: copy `backend/.env.example` → `backend/.env` (all optional; documented inline).
Frontend: copy `frontend/.env.example` → `frontend/.env.local` to point at a different API URL.

## Licensing notes

Uses open-source libraries under their own licences — note that **Ultralytics YOLO is AGPL-3.0**; review
it before any non-local/commercial deployment. No third-party footage is included; the demo is synthetic.
