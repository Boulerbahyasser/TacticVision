/**
 * SyncEngine — one requestAnimationFrame loop that reads the <video>'s currentTime
 * (the single source of truth) and fans it out to every renderer (overlay, pitch, timeline).
 *
 * There is deliberately NO independent timer: pause, seek and playbackRate changes all
 * propagate automatically because renderers only ever see the video's own clock.
 */

export interface ClockSource {
  readonly currentTime: number;
  readonly paused: boolean;
  readonly playbackRate: number;
  readonly duration: number;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface ClockState {
  time: number;
  paused: boolean;
  rate: number;
  duration: number;
}

export type ClockListener = (state: ClockState) => void;

export interface FrameScheduler {
  request(cb: () => void): number;
  cancel(handle: number): void;
}

const defaultScheduler: FrameScheduler = {
  request: (cb) => requestAnimationFrame(cb),
  cancel: (h) => cancelAnimationFrame(h),
};

const MEDIA_EVENTS = ["play", "playing", "pause", "seeking", "seeked", "ratechange", "loadedmetadata", "loadeddata", "timeupdate", "ended", "durationchange"];

export class SyncEngine {
  private listeners = new Set<ClockListener>();
  private handle: number | null = null;
  private last: ClockState | null = null;
  private dirty = true;
  private running = false;

  constructor(
    private readonly source: ClockSource,
    private readonly scheduler: FrameScheduler = defaultScheduler,
  ) {}

  private onMediaEvent = () => {
    this.dirty = true;
    if (this.source.paused) {
      // Loop is idle while paused: render immediately so seeks/steps show without delay.
      if (this.handle === null) this.tick();
    } else if (this.handle === null && this.running) {
      // (Re)start the rAF loop on play / playing.
      this.handle = this.scheduler.request(this.loop);
    }
  };

  start() {
    if (this.running) return;
    this.running = true;
    for (const e of MEDIA_EVENTS) this.source.addEventListener(e, this.onMediaEvent);
    this.dirty = true;
    this.loop();
  }

  stop() {
    this.running = false;
    for (const e of MEDIA_EVENTS) this.source.removeEventListener(e, this.onMediaEvent);
    if (this.handle !== null) this.scheduler.cancel(this.handle);
    this.handle = null;
  }

  subscribe(listener: ClockListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  /** Force a re-render with the current time (e.g. after a settings change). */
  invalidate() {
    this.dirty = true;
    if (!this.handle) this.tick();
  }

  snapshot(): ClockState {
    const d = this.source.duration;
    return {
      time: this.source.currentTime || 0,
      paused: this.source.paused,
      rate: this.source.playbackRate || 1,
      duration: Number.isFinite(d) ? d : 0,
    };
  }

  /** Exposed for tests. Reads the clock and notifies listeners if anything changed. */
  tick() {
    const s = this.snapshot();
    const l = this.last;
    const changed = this.dirty || !l || l.time !== s.time || l.paused !== s.paused || l.rate !== s.rate || l.duration !== s.duration;
    if (changed) {
      this.last = s;
      this.dirty = false;
      for (const fn of this.listeners) fn(s);
    }
  }

  private loop = () => {
    this.handle = null;
    if (!this.running) return;
    this.tick();
    // Keep the loop alive while playing; idle when paused (events wake it up).
    if (!this.source.paused) {
      this.handle = this.scheduler.request(this.loop);
    }
  };
}

/** Snap a time to the nearest frame boundary (used for frame stepping). */
export function stepFrame(time: number, fps: number, direction: 1 | -1, duration: number): number {
  // Frame n is displayed for t ∈ [n/fps, (n+1)/fps).
  const frame = Math.floor(time * fps + 1e-6);
  const next = Math.min(Math.max(frame + direction, 0), Math.floor(duration * fps));
  // Seek to the middle of the target frame to avoid landing on a boundary rounding error.
  return Math.min(duration, (next + 0.5) / fps);
}
