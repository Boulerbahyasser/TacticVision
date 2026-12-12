from fastapi.testclient import TestClient

from tests.conftest import signed_in_client
from tests.test_api import _mp4, _upload

BOARD = {
    "annotations": [
        {"id": "a1", "t": 2.5, "kind": "arrow", "from": [30, 20], "to": [45, 25], "color": "#FACC15"},
        {"id": "a2", "t": 4.0, "kind": "pen", "from": [10, 10], "to": [12, 14], "points": [[10, 10], [11, 12], [12, 14]], "color": "#22C55E", "pinned": True},
        {"id": "a3", "t": 4.0, "kind": "text", "from": [50, 30], "to": [50, 30], "text": "Press here", "color": "#F8FAFC"},
    ],
    "moments": [{"id": "m1", "t": 3.2, "title": "Lost the ball"}],
}


def _video(client, tmp_path):
    r = _upload(client, _mp4(tmp_path))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_board_requires_a_session(app, tmp_path):
    owner = signed_in_client(app, "coach@example.com")
    vid = _video(owner, tmp_path)
    anon = TestClient(app)
    assert anon.get(f"/api/videos/{vid}/board").status_code == 401
    assert anon.put(f"/api/videos/{vid}/board", json=BOARD).status_code == 401


def test_board_round_trip(app, tmp_path):
    c = signed_in_client(app, "coach@example.com")
    vid = _video(c, tmp_path)
    assert c.get(f"/api/videos/{vid}/board").json() == {"annotations": [], "moments": []}

    r = c.put(f"/api/videos/{vid}/board", json=BOARD)
    assert r.status_code == 200, r.text
    got = c.get(f"/api/videos/{vid}/board").json()
    assert [a["kind"] for a in got["annotations"]] == ["arrow", "pen", "text"]
    assert got["annotations"][0]["from"] == [30, 20]  # the JSON key stays "from"
    assert got["annotations"][1]["pinned"] is True and len(got["annotations"][1]["points"]) == 3
    assert got["moments"] == [{"id": "m1", "t": 3.2, "title": "Lost the ball"}]

    # saving again replaces the whole board
    c.put(f"/api/videos/{vid}/board", json={"annotations": [], "moments": BOARD["moments"]})
    assert c.get(f"/api/videos/{vid}/board").json()["annotations"] == []


def test_board_of_another_user_is_hidden(app, tmp_path):
    owner = signed_in_client(app, "admin@example.com")  # first user → admin
    other = signed_in_client(app, "coach@example.com")
    vid = _video(other, tmp_path)
    other.put(f"/api/videos/{vid}/board", json=BOARD)

    third = signed_in_client(app, "rival@example.com")
    assert third.get(f"/api/videos/{vid}/board").status_code == 404
    assert third.put(f"/api/videos/{vid}/board", json={"annotations": [], "moments": []}).status_code == 404
    assert len(other.get(f"/api/videos/{vid}/board").json()["annotations"]) == 3
    assert owner.get(f"/api/videos/{vid}/board").status_code == 200  # admin sees everything


def test_board_validation(app, tmp_path):
    c = signed_in_client(app, "coach@example.com")
    vid = _video(c, tmp_path)
    bad_kind = {"annotations": [{**BOARD["annotations"][0], "kind": "laser"}], "moments": []}
    assert c.put(f"/api/videos/{vid}/board", json=bad_kind).status_code == 422
    long_title = {"annotations": [], "moments": [{"id": "m", "t": 1, "title": "x" * 81}]}
    assert c.put(f"/api/videos/{vid}/board", json=long_title).status_code == 422
    bad_colour = {"annotations": [{**BOARD["annotations"][0], "color": "red; drop table"}], "moments": []}
    assert c.put(f"/api/videos/{vid}/board", json=bad_colour).status_code == 422


def test_board_is_deleted_with_its_video(app, tmp_path):
    c = signed_in_client(app, "coach@example.com")
    vid = _video(c, tmp_path)
    c.put(f"/api/videos/{vid}/board", json=BOARD)
    assert c.delete(f"/api/videos/{vid}").status_code == 204
    assert c.get(f"/api/videos/{vid}/board").status_code == 404
    store = app.state.store
    from app.db import models as m

    with store.db.Session() as s:
        assert s.get(m.CoachBoard, vid) is None


def test_browser_may_save_the_board_cross_origin(app):
    """The frontend (another origin) saves the board with PUT: the CORS preflight must allow it."""
    origin = app.state.settings.cors_origins[0]
    r = TestClient(app).options(
        "/api/videos/x/board",
        headers={"Origin": origin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,content-type"},
    )
    assert r.status_code == 200
    assert "PUT" in r.headers["access-control-allow-methods"]
