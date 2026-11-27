import type { SampledFrame } from "@/lib/sampling";
import type { TeamShape } from "@/lib/tactics";

/** Everything renderers need for one instant, computed once per clock tick. */
export interface DerivedFrame {
  time: number;
  sample: SampledFrame;
  shapes: TeamShape[];
  futurePitch: Map<number, [number, number]>;
  futureFeet: Map<number, [number, number]>;
}

export type Renderer = (d: DerivedFrame) => void;

export class FrameBus {
  private renderers = new Set<Renderer>();
  current: DerivedFrame | null = null;

  register(r: Renderer): () => void {
    this.renderers.add(r);
    if (this.current) r(this.current);
    return () => this.renderers.delete(r);
  }

  publish(d: DerivedFrame) {
    this.current = d;
    for (const r of this.renderers) r(d);
  }

  /** Re-draw the last frame (e.g. after a resize). */
  redraw() {
    if (this.current) for (const r of this.renderers) r(this.current);
  }
}
