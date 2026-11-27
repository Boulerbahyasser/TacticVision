"""Video probing, browser-safe transcoding and thumbnails (OpenCV + FFmpeg)."""

from __future__ import annotations

import logging
import shutil
import subprocess
from functools import lru_cache
from pathlib import Path

import cv2

from ..models.video import VideoMetadata

log = logging.getLogger(__name__)

BROWSER_SAFE_CODECS = {"avc1", "h264", "x264"}


class MediaError(ValueError):
    pass


@lru_cache(maxsize=1)
def ffmpeg_exe() -> str | None:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def _fourcc(cap: cv2.VideoCapture) -> str | None:
    v = int(cap.get(cv2.CAP_PROP_FOURCC))
    if v <= 0:
        return None
    s = "".join(chr((v >> (8 * i)) & 0xFF) for i in range(4)).strip("\x00 ").lower()
    return s or None


def probe(path: Path) -> VideoMetadata:
    cap = cv2.VideoCapture(str(path))
    try:
        if not cap.isOpened():
            raise MediaError("The file could not be decoded as a video.")
        ok, frame = cap.read()
        if not ok or frame is None:
            raise MediaError("The video contains no decodable frames.")
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0)
        if not (1 <= fps <= 240):
            raise MediaError("Unsupported or missing frame rate.")
        count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) or frame.shape[1]
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)) or frame.shape[0]
        if count <= 0:
            raise MediaError("Could not determine the video length.")
        return VideoMetadata(
            width=width,
            height=height,
            fps=round(fps, 4),
            frame_count=count,
            duration=round(count / fps, 3),
            codec=_fourcc(cap),
            size_bytes=path.stat().st_size,
        )
    finally:
        cap.release()


def make_playable(src: Path, dst: Path, meta: VideoMetadata) -> bool:
    """Create an H.264/MP4 (faststart, CFR) copy the browser can play and seek precisely.

    Returns False when FFmpeg is unavailable (the source is then served as-is).
    """
    exe = ffmpeg_exe()
    if exe is None:
        log.warning("FFmpeg not available; serving original file (may not play in all browsers).")
        return False
    common = [exe, "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?"]
    if (meta.codec or "") in BROWSER_SAFE_CODECS:
        cmd = common + ["-c", "copy", "-movflags", "+faststart", "-avoid_negative_ts", "make_zero", str(dst)]
    else:
        cmd = common + [
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-fps_mode", "cfr", "-r", f"{meta.fps:.4f}",
            "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(dst),
        ]  # fmt: skip
    try:
        subprocess.run(cmd, check=True, capture_output=True, timeout=1800)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as e:
        stderr = getattr(e, "stderr", b"") or b""
        log.error("ffmpeg failed: %s", stderr.decode(errors="ignore")[-2000:])
        dst.unlink(missing_ok=True)
        raise MediaError("Video conversion failed. Try exporting the clip as H.264 MP4.") from e
    return True


def write_thumbnail(path: Path, dst: Path, at_seconds: float, max_width: int = 640) -> bool:
    cap = cv2.VideoCapture(str(path))
    try:
        cap.set(cv2.CAP_PROP_POS_MSEC, at_seconds * 1000)
        ok, frame = cap.read()
        if not ok:
            cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
            ok, frame = cap.read()
        if not ok:
            return False
        h, w = frame.shape[:2]
        if w > max_width:
            frame = cv2.resize(frame, (max_width, int(h * max_width / w)), interpolation=cv2.INTER_AREA)
        return bool(cv2.imwrite(str(dst), frame, [cv2.IMWRITE_JPEG_QUALITY, 85]))
    finally:
        cap.release()
