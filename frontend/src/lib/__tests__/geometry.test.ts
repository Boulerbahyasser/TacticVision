import { describe, expect, it } from "vitest";
import { applyHomography, computeHomography, invert3, meanReprojectionError, type Mat3, type Pt } from "../homography";
import { PITCH_LANDMARKS, computePitchViewport, pitchToPx, pxToPitch } from "../pitch";

const H_TRUE: Mat3 = [8.2, -3.1, 420, 0.4, 2.6, 180, 0.0004, -0.006, 1];

describe("homography (coordinate projection)", () => {
  const pitchPts: Pt[] = [
    [0, 0],
    [52.5, 0],
    [52.5, 68],
    [16.5, 13.84],
    [16.5, 54.16],
    [0, 68],
  ];
  const imgPts = pitchPts.map((p) => applyHomography(H_TRUE, p)!);

  it("recovers a known homography from >= 4 correspondences", () => {
    const H = computeHomography(pitchPts, imgPts)!;
    expect(H).not.toBeNull();
    for (let i = 0; i < 9; i++) expect(H[i]).toBeCloseTo(H_TRUE[i], 4);
  });

  it("projects image foot points back onto the pitch through the inverse", () => {
    const Himg2pitch = computeHomography(imgPts, pitchPts)!;
    const foot = applyHomography(H_TRUE, [30, 40])!;
    const back = applyHomography(Himg2pitch, foot)!;
    expect(back[0]).toBeCloseTo(30, 3);
    expect(back[1]).toBeCloseTo(40, 3);
    expect(meanReprojectionError(Himg2pitch, imgPts, pitchPts)).toBeLessThan(1e-6);
  });

  it("invert3 is a true inverse", () => {
    const inv = invert3(H_TRUE)!;
    const p = applyHomography(inv, applyHomography(H_TRUE, [12, 34])!)!;
    expect(p[0]).toBeCloseTo(12, 6);
    expect(p[1]).toBeCloseTo(34, 6);
  });

  it("rejects degenerate (collinear) configurations", () => {
    const line: Pt[] = [[0, 0], [1, 0], [2, 0], [3, 0]];
    expect(computeHomography(line, line)).toBeNull();
  });

  it("rejects fewer than 4 points", () => {
    expect(computeHomography(pitchPts.slice(0, 3), imgPts.slice(0, 3))).toBeNull();
  });
});

describe("pitch model", () => {
  it("landmarks lie within the pitch and are unique", () => {
    const ids = new Set(PITCH_LANDMARKS.map((l) => l.id));
    expect(ids.size).toBe(PITCH_LANDMARKS.length);
    for (const l of PITCH_LANDMARKS) {
      expect(l.x).toBeGreaterThanOrEqual(0);
      expect(l.x).toBeLessThanOrEqual(105);
      expect(l.y).toBeGreaterThanOrEqual(0);
      expect(l.y).toBeLessThanOrEqual(68);
    }
  });
  it("viewport mapping round-trips and preserves aspect ratio", () => {
    const vp = computePitchViewport(800, 600);
    const [px, py] = pitchToPx(vp, 52.5, 34);
    expect(px).toBeCloseTo(400);
    expect(py).toBeCloseTo(300);
    const [x, y] = pxToPitch(vp, ...pitchToPx(vp, 10, 20));
    expect(x).toBeCloseTo(10);
    expect(y).toBeCloseTo(20);
  });
});
