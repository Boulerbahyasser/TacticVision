"""Shared fixtures: an app on a throw-away SQLite database and a signed-in client."""

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app
from app.models.tactical import ClipRange, FrameData, PitchPosition, PlayerObservation, TacticalData, VideoSize
from app.services.tactics import summarize

PASSWORD = "correct-horse-battery"


def signed_in_client(app, email):
    """A TestClient that sends the Bearer token of a freshly registered user."""
    c = TestClient(app)
    r = c.post("/api/auth/register", json={"email": email, "password": PASSWORD, "full_name": email.split("@")[0]})
    assert r.status_code == 201, r.text
    c.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return c


@pytest.fixture()
def app(tmp_path):
    # database_url=None → a SQLite file inside tmp_path, so every test starts empty
    settings = replace(get_settings(), data_dir=tmp_path, max_clip_seconds=60, database_url=None, secret_key=None, allow_registration=True)

    def fake_runner(video_id, req, progress, cancel):
        progress(0.5, "halfway")
        frames = [
            FrameData(
                frame_index=i,
                timestamp=i / 10,
                calibration_valid=True,
                calibration_source="manual",
                players=[PlayerObservation(track_id=1, team="A", bbox=(1, 2, 3, 4), pitch_position=PitchPosition(x=10 + i * 0.1, y=20))],
            )
            for i in range(5)
        ]
        data = TacticalData(video_id=video_id, fps=10, frame_interval=0.1, duration=1, clip=ClipRange(start=0, end=0.4), video_size=VideoSize(width=64, height=48), frames=frames)
        summarize(data)
        app.state.store.write_artifact(video_id, "tactical.json", data.model_dump_json())
        app.state.store.write_artifact(video_id, "tracking.json", "{}")

    app = create_app(settings, runner=fake_runner)
    yield app
    app.state.db.dispose()


@pytest.fixture()
def client(app):
    with signed_in_client(app, "owner@example.com") as c:
        yield c
