import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { TacticalData } from "@/types/tactical";
import { futurePositions } from "../sampling";
import { dataset, frame, player } from "./fixtures";

describe("futurePositions", () => {
  it("returns positions ahead only for continuously tracked players", () => {
    const FPS = 25;
    const frames = Array.from({ length: 40 }, (_, i) => frame(i, FPS, [player(1, i * 0.2, 10), ...(i === 10 ? [] : [player(2, 50, 10)])]));
    const d = dataset(frames);
    const f = futurePositions(d, 0, 1.0);
    expect(f.pitch.get(1)?.[0]).toBeCloseTo(25 * 0.2);
    expect(f.pitch.has(2)).toBe(false); // gap at frame 10
  });

  it("works on the demo dataset", () => {
    const p = path.resolve(import.meta.dirname, "../../../public/demo/demo-tactical.json");
    const data = JSON.parse(readFileSync(p, "utf8")) as TacticalData;
    const f = futurePositions(data, 13.99, 1.0);
    expect(f.pitch.size).toBeGreaterThan(5);
  });
});
