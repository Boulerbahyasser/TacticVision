from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.concurrency import run_in_threadpool

from ..core.config import Settings
from ..db.models import User
from ..models.auth import AuthResponse, LoginRequest, MediaTokenResponse, RegisterRequest, UserOut
from ..services.auth import AuthError, AuthService, EmailTaken, user_out
from .deps import current_user, get_auth, get_settings_dep

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _session(auth: AuthService, settings: Settings, user: User) -> AuthResponse:
    return AuthResponse(user=user_out(user), access_token=auth.issue_token(user), expires_in=settings.token_ttl_minutes * 60)


@router.post("/register", response_model=AuthResponse, status_code=201)
async def register(body: RegisterRequest, auth: AuthService = Depends(get_auth), settings: Settings = Depends(get_settings_dep)) -> AuthResponse:
    if not settings.allow_registration:
        raise HTTPException(403, "Registration is disabled on this server.")
    try:
        user = await run_in_threadpool(auth.register, body.email, body.password, body.full_name)
    except EmailTaken:
        raise HTTPException(409, "An account with this email already exists.") from None
    return _session(auth, settings, user)


@router.post("/login", response_model=AuthResponse)
async def login(body: LoginRequest, auth: AuthService = Depends(get_auth), settings: Settings = Depends(get_settings_dep)) -> AuthResponse:
    try:
        user = await run_in_threadpool(auth.authenticate, body.email, body.password)  # bcrypt is slow: keep it off the event loop
    except AuthError as e:
        raise HTTPException(401, str(e)) from None
    return _session(auth, settings, user)


@router.post("/logout", status_code=204)
def logout(_: User = Depends(current_user)) -> Response:
    """Tokens are stateless: the client signs out by discarding its tokens."""
    return Response(status_code=204)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)) -> UserOut:
    return user_out(user)


@router.get("/media-token", response_model=MediaTokenResponse)
def media_token(user: User = Depends(current_user), auth: AuthService = Depends(get_auth), settings: Settings = Depends(get_settings_dep)) -> MediaTokenResponse:
    """A token for <video>/<img> URLs (`?token=`): it can only read the user's media files."""
    return MediaTokenResponse(token=auth.issue_media_token(user), expires_in=settings.token_ttl_minutes * 60)
