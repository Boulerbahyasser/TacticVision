import { describe, expect, it } from "vitest";
import { ACTION_AFTER_S, ACTION_BEFORE_S, actionWindow, stepSlide } from "../presentation";

describe("presentation mode", () => {
  it("plays the action around a moment", () => {
    expect(actionWindow(10, 30)).toEqual({ start: 10 - ACTION_BEFORE_S, end: 10 + ACTION_AFTER_S });
  });

  it("keeps the action inside the video", () => {
    expect(actionWindow(1, 30)).toEqual({ start: 0, end: 1 + ACTION_AFTER_S });
    expect(actionWindow(29.5, 30)).toEqual({ start: 29.5 - ACTION_BEFORE_S, end: 30 });
    expect(actionWindow(5, Number.NaN)).toEqual({ start: 5 - ACTION_BEFORE_S, end: 5 + ACTION_AFTER_S }); // duration not known yet
  });

  it("moves between slides without wrapping around", () => {
    expect(stepSlide(0, 1, 3)).toBe(1);
    expect(stepSlide(2, 1, 3)).toBe(2);
    expect(stepSlide(0, -1, 3)).toBe(0);
    expect(stepSlide(1, -1, 3)).toBe(0);
    expect(stepSlide(0, 1, 0)).toBe(0);
  });
});
