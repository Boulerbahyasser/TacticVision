/** Imperative media helpers (keeps DOM mutation out of React render scope). */

export function seekVideo(v: HTMLVideoElement | null, t: number) {
  if (!v) return;
  const d = Number.isFinite(v.duration) ? v.duration : Infinity;
  v.currentTime = Math.max(0, Math.min(d, t));
}

export function togglePlay(v: HTMLVideoElement | null) {
  if (!v) return;
  if (v.paused) void v.play().catch(() => {});
  else v.pause();
}

export function setPlaybackRate(v: HTMLVideoElement | null, rate: number) {
  if (v) v.playbackRate = rate;
}

export function pauseVideo(v: HTMLVideoElement | null) {
  v?.pause();
}

export function playVideo(v: HTMLVideoElement | null) {
  if (v) void v.play().catch(() => {});
}
