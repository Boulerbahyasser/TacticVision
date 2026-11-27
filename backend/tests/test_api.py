"""API tests with a stub analysis runner (no model weights needed)."""

import time

import cv2
import numpy as np
import pytest


def _mp4(tmp_path, seconds=1.0, fps=10):
    p = tmp_path / "clip.mp4"
    vw = cv2.VideoWriter(str(p), cv2.VideoWriter_fourcc(*"mp4v"), fps, (64, 48))
    for i in range(int(seconds * fps)):
        vw.write(np.full((48, 64, 3), i * 10 % 255, np.uint8))
    vw.release()
    return p


def _upload(client, path):
    with open(path, "rb") as fh:
        return client.post("/api/videos/upload", files={"file": ("clip.mp4", fh, "video/mp4")}, data={"title": "Test clip"})


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_rejects_wrong_extension(client, tmp_path):
    p = tmp_path / "x.txt"
    p.write_text("hello")
    with open(p, "rb") as fh:
        r = client.post("/api/videos/upload", files={"file": ("x.txt", fh, "text/plain")})
    assert r.status_code == 415


def test_rejects_corrupt_video(client, tmp_path):
    p = tmp_path / "bad.mp4"
    p.write_bytes(b"not a video at all" * 100)
    with open(p, "rb") as fh:
        r = client.post("/api/videos/upload", files={"file": ("bad.mp4", fh, "video/mp4")})
    assert r.status_code == 422
    assert client.get("/api/videos").json() == []


def test_full_flow(client, tmp_path):
    r = _upload(client, _mp4(tmp_path))
    assert r.status_code == 201, r.text
    rec = r.json()
    vid = rec["id"]
    assert rec["metadata"]["fps"] == pytest.approx(10, abs=0.1)
    assert rec["metadata"]["duration"] == pytest.approx(1.0, abs=0.15)
    assert client.get("/api/videos").json()[0]["id"] == vid

    # streaming supports HTTP range requests (needed for seeking)
    s = client.get(f"/api/videos/{vid}/stream", headers={"Range": "bytes=0-99"})
    assert s.status_code == 206 and len(s.content) == 100

    # results not available before processing
    assert client.get(f"/api/videos/{vid}/tactical-data").status_code == 404

    # calibration: valid 4-point correspondence
    pts = [
        {"image": [5, 40], "pitch": [0, 68]},
        {"image": [60, 40], "pitch": [105, 68]},
        {"image": [50, 10], "pitch": [105, 0]},
        {"image": [14, 10], "pitch": [0, 0]},
    ]
    r = client.post(f"/api/videos/{vid}/calibration", json={"timestamp": 0.2, "points": pts})
    assert r.status_code == 200, r.text
    assert len(r.json()["calibration"]) == 1
    # out-of-frame point rejected
    bad = [dict(p) for p in pts]
    bad[0] = {"image": [500, 40], "pitch": [0, 68]}
    assert client.post(f"/api/videos/{vid}/calibration", json={"timestamp": 0.2, "points": bad}).status_code == 422

    r = client.post(f"/api/videos/{vid}/process", json={"start": 0, "end": 1, "stride": 1, "detection_confidence": 0.3})
    assert r.status_code == 202, r.text
    for _ in range(100):
        st = client.get(f"/api/videos/{vid}/status").json()
        if st["status"] in ("completed", "failed"):
            break
        time.sleep(0.05)
    assert st["status"] == "completed", st

    td = client.get(f"/api/videos/{vid}/tactical-data").json()
    assert td["frames"][0]["players"][0]["team"] == "A"
    assert td["schema_version"] == "1.1"

    # manual team correction persists and is applied
    assert client.patch(f"/api/videos/{vid}/tracks/1", json={"team": "B"}).status_code == 200
    td = client.get(f"/api/videos/{vid}/tactical-data").json()
    assert td["frames"][0]["players"][0]["team"] == "B"
    assert td["tracks"][0]["manual_override"] is True

    assert client.delete(f"/api/videos/{vid}").status_code == 204
    assert client.get(f"/api/videos/{vid}").status_code == 404


def test_clip_length_limit(client, tmp_path):
    vid = _upload(client, _mp4(tmp_path)).json()["id"]
    r = client.post(f"/api/videos/{vid}/process", json={"start": 0.5, "end": 0.4})
    assert r.status_code == 422


def test_unknown_video_and_path_traversal(client):
    assert client.get("/api/videos/does-not-exist").status_code == 404
    assert client.get("/api/videos/..%2F..%2Fetc").status_code == 404
