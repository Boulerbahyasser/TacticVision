import { describe, expect, it } from "vitest";
import { buildTrackIndex, findFrameIndex, sampleAt, trailSegments } from "../sampling";
import { dataset, frame, player } from "./fixtures";

const FPS = 25;

describe("findFrameIndex", () => {
  const frames = [0, 1, 2, 3, 4].map((i) => frame(i, FPS, []));
  it("returns -1 before the first frame", () => expect(findFrameIndex(frames, -0.01)).toBe(-1));
  it("returns exact matches", () => expect(findFrameIndex(frames, 2 / FPS)).toBe(2));
  it("returns the last frame at or before t", () => expect(findFrameIndex(frames, 2.6 / FPS)).toBe(2));
  it("clamps after the end", () => expect(findFrameIndex(frames, 100)).toBe(4));
  it("handles empty input", () => expect(findFrameIndex([], 1)).toBe(-1));
});

describe("sampleAt", () => {
  const data = dataset([frame(0, FPS, [player(1, 10, 10)]), frame(1, FPS, [player(1, 10.4, 10)])]);

  it("interpolates consistent tracks between consecutive calibrated frames", () => {
    const s = sampleAt(data, 0.5 / FPS, { interpolate: true });
    expect(s.players[0].x).toBeCloseTo(10.2, 6);
    expect(s.players[0].interpolated).toBe(true);
  });

  it("does not interpolate when disabled", () => {
    const s = sampleAt(data, 0.5 / FPS, { interpolate: false });
    expect(s.players[0].x).toBe(10);
    expect(s.players[0].interpolated).toBe(false);
  });

  it("never interpolates across a gap of missing frames", () => {
    const gap = dataset([frame(0, FPS, [player(1, 10, 10)]), frame(5, FPS, [player(1, 12, 10)])]);
    const s = sampleAt(gap, 0.5 / FPS, { interpolate: true });
    expect(s.players[0].x).toBe(10);
    // inside the hole the frame is considered stale: nothing is shown
    expect(sampleAt(gap, 3 / FPS, { interpolate: true }).players).toHaveLength(0);
  });

  it("never interpolates into or out of an uncalibrated frame", () => {
    const d = dataset([frame(0, FPS, [player(1, 10, 10)]), frame(1, FPS, [player(1, 11, 10)], false)]);
    expect(sampleAt(d, 0.5 / FPS, { interpolate: true }).players[0].x).toBe(10);
    const s = sampleAt(d, 1.2 / FPS, { interpolate: true });
    expect(s.calibrated).toBe(false);
    expect(s.players[0].x).toBeNull();
  });

  it("refuses physically implausible jumps (likely ID switch)", () => {
    const d = dataset([frame(0, FPS, [player(1, 10, 10)]), frame(1, FPS, [player(1, 40, 10)])]);
    expect(sampleAt(d, 0.5 / FPS, { interpolate: true }).players[0].x).toBe(10);
  });

  it("does not interpolate a track that disappears in the next frame", () => {
    const d = dataset([frame(0, FPS, [player(1, 10, 10), player(2, 20, 20)]), frame(1, FPS, [player(1, 10.2, 10)])]);
    const s = sampleAt(d, 0.5 / FPS, { interpolate: true });
    expect(s.players.find((p) => p.track_id === 2)?.x).toBe(20);
  });

  it("supports strided analysis (frame_interval > 1/fps)", () => {
    const d = dataset([frame(0, FPS, [player(1, 10, 10)]), frame(2, FPS, [player(1, 10.4, 10)])], FPS, 2);
    expect(sampleAt(d, 1 / FPS, { interpolate: true }).players[0].x).toBeCloseTo(10.2, 6);
  });

  it("applies manual team overrides", () => {
    const s = sampleAt(data, 0, { interpolate: true, teamOverrides: { 1: "B" } });
    expect(s.players[0].team).toBe("B");
  });

  it("returns empty before the clip and after it ends", () => {
    expect(sampleAt(data, -1, { interpolate: true }).frame).toBeNull();
    expect(sampleAt(data, 5, { interpolate: true }).players).toHaveLength(0);
  });
});

describe("trailSegments", () => {
  it("splits trails at gaps and implausible jumps", () => {
    const d = dataset([
      frame(0, FPS, [player(1, 0, 0)]),
      frame(1, FPS, [player(1, 0.2, 0)]),
      frame(2, FPS, [player(1, 0.4, 0)]),
      frame(3, FPS, [player(1, 30, 0)]), // jump
      frame(4, FPS, [player(1, 30.2, 0)]),
      frame(9, FPS, [player(1, 30.4, 0)]), // gap
      frame(10, FPS, [player(1, 30.6, 0)]),
    ]);
    const idx = buildTrackIndex(d);
    const segs = trailSegments(idx.get(1), 10 / FPS, 10, 1 / FPS);
    expect(segs.map((s) => s.length)).toEqual([3, 2, 2]);
  });

  it("only includes the requested time window", () => {
    const frames = Array.from({ length: 50 }, (_, i) => frame(i, FPS, [player(1, i * 0.1, 0)]));
    const idx = buildTrackIndex(dataset(frames));
    const segs = trailSegments(idx.get(1), 49 / FPS, 0.4, 1 / FPS);
    expect(segs[0][0].t).toBeGreaterThanOrEqual(49 / FPS - 0.4 - 1e-9);
    expect(segs[0][segs[0].length - 1].t).toBeCloseTo(49 / FPS);
  });
});
