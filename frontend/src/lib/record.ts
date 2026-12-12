/**
 * Record a canvas (the 2D tactical board) to a WebM video in the browser.
 *
 * Uses canvas.captureStream + MediaRecorder: no server work, and the file contains exactly
 * what the board shows (players, ball, trails, coach drawings).
 */

export interface CanvasRecording {
  stop(): void;
}

const TYPES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];

export function canRecordCanvas(): boolean {
  return typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && "captureStream" in HTMLCanvasElement.prototype;
}

export function recordCanvas(canvas: HTMLCanvasElement, onDone: (blob: Blob) => void, fps = 30): CanvasRecording {
  const stream = canvas.captureStream(fps);
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    if (chunks.length) onDone(new Blob(chunks, { type: mimeType ?? "video/webm" }));
  };
  recorder.start(250);
  let stopped = false;
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      if (recorder.state !== "inactive") recorder.stop();
    },
  };
}
