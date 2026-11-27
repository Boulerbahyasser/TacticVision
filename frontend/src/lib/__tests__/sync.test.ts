import { describe, expect, it } from "vitest";
import { SyncEngine, stepFrame, type ClockSource, type ClockState, type FrameScheduler } from "../sync";
import { sampleAt } from "../sampling";
import { dataset, frame, player } from "./fixtures";

class FakeVideo implements ClockSource {
  currentTime = 0;
  paused = true;
  playbackRate = 1;
  duration = 30;
  private listeners = new Map<string, Set<() => void>>();
  addEventListener(t: string, l: () => void) {
    if (!this.listeners.has(t)) this.listeners.set(t, new Set());
    this.listeners.get(t)!.add(l);
  }
  removeEventListener(t: string, l: () => void) {
    this.listeners.get(t)?.delete(l);
  }
  emit(t: string) {
    this.listeners.get(t)?.forEach((l) => l());
  }
  listenerCount() {
    let n = 0;
    this.listeners.forEach((s) => (n += s.size));
    return n;
  }
}

class FakeScheduler implements FrameScheduler {
  queue = new Map<number, () => void>();
  next = 1;
  request(cb: () => void) {
    const h = this.next++;
    this.queue.set(h, cb);
    return h;
  }
  cancel(h: number) {
    this.queue.delete(h);
  }
  flush() {
    const cbs = [...this.queue.values()];
    this.queue.clear();
    cbs.forEach((cb) => cb());
  }
}

function setup() {
  const video = new FakeVideo();
  const sched = new FakeScheduler();
  const engine = new SyncEngine(video, sched);
  const seen: ClockState[] = [];
  engine.subscribe((s) => seen.push(s));
  engine.start();
  return { video, sched, engine, seen };
}

describe("SyncEngine", () => {
  it("follows the video clock while playing, frame by frame", () => {
    const { video, sched, seen } = setup();
    video.paused = false;
    video.emit("play");
    video.currentTime = 0.04;
    sched.flush();
    video.currentTime = 0.08;
    sched.flush();
    expect(seen.map((s) => s.time).slice(-2)).toEqual([0.04, 0.08]);
  });

  it("stops scheduling frames when paused (no independent timer)", () => {
    const { video, sched } = setup();
    video.paused = false;
    video.emit("play");
    sched.flush();
    expect(sched.queue.size).toBe(1);
    video.paused = true;
    video.emit("pause");
    sched.flush();
    expect(sched.queue.size).toBe(0);
  });

  it("reflects seeks immediately while paused", () => {
    const { video, seen } = setup();
    video.currentTime = 12.5;
    video.emit("seeked");
    expect(seen[seen.length - 1].time).toBe(12.5);
  });

  it("reports playback-rate changes; time keeps coming from the video", () => {
    const { video, sched, seen } = setup();
    video.paused = false;
    video.emit("play");
    video.playbackRate = 2;
    video.emit("ratechange");
    video.currentTime = 1;
    sched.flush();
    const last = seen[seen.length - 1];
    expect(last.rate).toBe(2);
    expect(last.time).toBe(1);
  });

  it("does not notify when nothing changed", () => {
    const { video, sched, seen } = setup();
    video.paused = false;
    video.emit("play");
    sched.flush();
    const n = seen.length;
    sched.flush();
    sched.flush();
    expect(seen.length).toBe(n);
  });

  it("invalidate() forces a redraw at the same time", () => {
    const { engine, seen } = setup();
    const n = seen.length;
    engine.invalidate();
    expect(seen.length).toBe(n + 1);
  });

  it("removes all listeners on stop", () => {
    const { video, engine } = setup();
    engine.stop();
    expect(video.listenerCount()).toBe(0);
  });

  it("pitch sampling at the reported time matches the frame shown by the video", () => {
    const FPS = 25;
    const data = dataset(Array.from({ length: 100 }, (_, i) => frame(i, FPS, [player(1, i * 0.2, 30)])));
    const { video, seen } = setup();
    for (const t of [0, 1.0, 2.36, 3.99]) {
      video.currentTime = t;
      video.emit("seeked");
      const s = sampleAt(data, seen[seen.length - 1].time, { interpolate: false });
      expect(s.frame?.frame_index).toBe(Math.floor(t * FPS + 1e-9));
    }
  });
});

describe("stepFrame", () => {
  it("steps forward and backward by exactly one frame", () => {
    const t1 = stepFrame(1.0, 25, 1, 10);
    expect(Math.floor(t1 * 25)).toBe(26);
    const t0 = stepFrame(t1, 25, -1, 10);
    expect(Math.floor(t0 * 25)).toBe(25);
  });
  it("clamps at the bounds", () => {
    expect(stepFrame(0, 25, -1, 10)).toBeCloseTo(0.5 / 25);
    expect(stepFrame(10, 25, 1, 10)).toBeLessThanOrEqual(10);
  });
});
