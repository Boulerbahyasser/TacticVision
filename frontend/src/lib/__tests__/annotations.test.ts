import { describe, expect, it } from "vitest";
import { ANNOTATION_WINDOW_S, annotationVisible, type Annotation } from "../render";

const base: Annotation = { id: "a", t: 10, kind: "arrow", from: [0, 0], to: [5, 5], color: "#FACC15" };

describe("coach drawings", () => {
  it("shows an unpinned drawing only around its moment", () => {
    expect(annotationVisible(base, 10)).toBe(true);
    expect(annotationVisible(base, 10 + ANNOTATION_WINDOW_S)).toBe(true);
    expect(annotationVisible(base, 10 + ANNOTATION_WINDOW_S + 0.1)).toBe(false);
    expect(annotationVisible(base, 0)).toBe(false);
  });

  it("shows a pinned drawing for the whole clip", () => {
    expect(annotationVisible({ ...base, pinned: true }, 0)).toBe(true);
    expect(annotationVisible({ ...base, pinned: true }, 500)).toBe(true);
  });

  it("keeps drawings saved before the toolbox (no kind) working", () => {
    const legacy: Annotation = { id: "b", t: 2, from: [1, 1], to: [2, 2], color: "#fff" };
    expect(annotationVisible(legacy, 2)).toBe(true);
  });
});
