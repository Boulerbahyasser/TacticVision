/**
 * Presentation mode: the coach's key moments become slides.
 * Pure helpers (no DOM) so the navigation rules are unit-tested.
 */

/** "Play the action" starts a little before the moment and stops a little after it. */
export const ACTION_BEFORE_S = 3;
export const ACTION_AFTER_S = 2;

/** Time range to play for a moment at `t`, kept inside the video. */
export function actionWindow(t: number, duration: number): { start: number; end: number } {
  const d = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  const start = Math.max(0, Math.min(d, t - ACTION_BEFORE_S));
  const end = Math.max(start, Math.min(d, t + ACTION_AFTER_S));
  return { start, end };
}

/** Next/previous slide index; stops at the first and last slide (no wrap-around). */
export function stepSlide(index: number, direction: 1 | -1, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, index + direction));
}
