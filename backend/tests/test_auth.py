"""Authentication and per-user isolation."""

from fastapi.testclient import TestClient

from tests.conftest import PASSWORD, signed_in_client
from tests.test_api import _mp4, _upload


def test_endpoints_require_a_session(app):
    anon = TestClient(app)
    assert anon.get("/api/health").status_code == 200  # public
    for method, path in [("get", "/api/videos"), ("get", "/api/videos/v1-abc/stream"), ("get", "/api/auth/me")]:
        r = getattr(anon, method)(path)
        assert r.status_code == 401, (path, r.status_code)
        assert r.headers["www-authenticate"] == "Bearer"


def test_register_login_me_logout(app):
    c = signed_in_client(app, "Coach@Example.com ")
    me = c.get("/api/auth/me").json()
    assert me["email"] == "coach@example.com"  # normalised
    assert me["role"] == "admin"  # first account

    c.post("/api/auth/logout")
    assert c.get("/api/auth/me").status_code == 401

    bad = c.post("/api/auth/login", json={"email": "coach@example.com", "password": "wrong-password"})
    assert bad.status_code == 401
    unknown = c.post("/api/auth/login", json={"email": "nobody@example.com", "password": PASSWORD})
    assert unknown.status_code == 401 and unknown.json()["detail"] == bad.json()["detail"]  # no account enumeration

    r = c.post("/api/auth/login", json={"email": "COACH@example.com", "password": PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["email"] == "coach@example.com" and body["token_type"] == "bearer"
    assert "httponly" in r.headers["set-cookie"].lower()
    assert c.get("/api/auth/me").status_code == 200

    # the same token works as a Bearer header for non-browser clients
    api_client = TestClient(app)
    assert api_client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"}).status_code == 200


def test_register_validation(app):
    c = TestClient(app)
    assert c.post("/api/auth/register", json={"email": "not-an-email", "password": PASSWORD}).status_code == 422
    assert c.post("/api/auth/register", json={"email": "a@b.co", "password": "short"}).status_code == 422
    assert c.post("/api/auth/register", json={"email": "a@b.co", "password": PASSWORD}).status_code == 201
    assert c.post("/api/auth/register", json={"email": "A@b.co", "password": PASSWORD}).status_code == 409


def test_tampered_token_rejected(app):
    c = signed_in_client(app, "x@example.com")
    token = c.cookies.get("tv_session")
    forged = token[:-4] + ("AAAA" if not token.endswith("AAAA") else "BBBB")
    assert TestClient(app).get("/api/auth/me", headers={"Authorization": f"Bearer {forged}"}).status_code == 401


def test_users_only_see_their_own_videos(app, tmp_path):
    admin = signed_in_client(app, "admin@example.com")  # first account → admin
    alice = signed_in_client(app, "alice@example.com")
    bob = signed_in_client(app, "bob@example.com")

    vid = _upload(alice, _mp4(tmp_path)).json()["id"]
    assert [v["id"] for v in alice.get("/api/videos").json()] == [vid]
    assert bob.get("/api/videos").json() == []

    # every per-video route answers 404 to another user (the id is not revealed)
    for method, path in [
        ("get", f"/api/videos/{vid}"),
        ("get", f"/api/videos/{vid}/stream"),
        ("get", f"/api/videos/{vid}/thumbnail"),
        ("get", f"/api/videos/{vid}/status"),
        ("get", f"/api/videos/{vid}/tactical-data"),
        ("delete", f"/api/videos/{vid}"),
        ("delete", f"/api/videos/{vid}/calibration"),
        ("post", f"/api/videos/{vid}/cancel"),
    ]:
        assert getattr(bob, method)(path).status_code == 404, path
    assert bob.patch(f"/api/videos/{vid}/tracks/1", json={"team": "A"}).status_code == 404

    # admins see everything
    assert [v["id"] for v in admin.get("/api/videos").json()] == [vid]
    assert alice.get(f"/api/videos/{vid}").status_code == 200


def test_registration_can_be_disabled(tmp_path):
    from dataclasses import replace

    from app.core.config import get_settings
    from app.main import create_app

    app = create_app(replace(get_settings(), data_dir=tmp_path, database_url=None, allow_registration=False), runner=lambda *a: None)
    r = TestClient(app).post("/api/auth/register", json={"email": "a@b.co", "password": PASSWORD})
    assert r.status_code == 403
    app.state.db.dispose()
