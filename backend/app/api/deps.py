"""Shared FastAPI dependencies."""

from __future__ import annotations

from fastapi import Depends, HTTPException, Query, Request

from ..core.config import Settings
from ..db.models import User
from ..services.auth import MEDIA_SCOPE, AuthError, AuthService
from ..services.jobs import JobManager
from ..services.storage import VideoStore


def get_store(request: Request) -> VideoStore:
    return request.app.state.store


def get_jobs(request: Request) -> JobManager:
    return request.app.state.jobs


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


def get_auth(request: Request) -> AuthService:
    return request.app.state.auth


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(401, detail, headers={"WWW-Authenticate": "Bearer"})


def _bearer(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip() or None
    return None


def current_user(request: Request, auth: AuthService = Depends(get_auth)) -> User:
    """The signed-in user, from the `Authorization: Bearer <access token>` header."""
    token = _bearer(request)
    if not token:
        raise _unauthorized("Please sign in to continue.")
    try:
        return auth.user_from_token(token)
    except AuthError as e:
        raise _unauthorized(str(e)) from None


def media_user(
    request: Request,
    token: str | None = Query(default=None, description="media token (for <video>/<img> URLs)"),
    auth: AuthService = Depends(get_auth),
) -> User:
    """For <video>/<img> URLs: a Bearer header, or a media-scoped token in `?token=`."""
    if _bearer(request):
        return current_user(request, auth)
    if not token:
        raise _unauthorized("Please sign in to continue.")
    try:
        return auth.user_from_token(token, scope=MEDIA_SCOPE)
    except AuthError as e:
        raise _unauthorized(str(e)) from None
