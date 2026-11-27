from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.concurrency import run_in_threadpool

from ..core.config import Settings
from ..db.models import User
from ..models.auth import AuthResponse, LoginRequest, RegisterRequest, UserOut
from ..services.auth import COOKIE_NAME, AuthError, AuthService, EmailTaken, user_out
from .deps import current_user, get_auth, get_settings_dep

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _start_session(response: Response, auth: AuthService, settings: Settings, user: User) -> AuthResponse:
    token = auth.issue_token(user)
    max_age = settings.token_ttl_minutes * 60
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=max_age,
        httponly=True,  # not readable from JavaScript
        secure=settings.cookie_secure,
        samesite="lax",  # not sent on cross-site POSTs (CSRF protection)
        path="/",
    )
    return AuthResponse(user=user_out(user), access_token=token, expires_in=max_age)


@router.post("/register", response_model=AuthResponse, status_code=201)
async def register(
    body: RegisterRequest,
    response: Response,
    auth: AuthService = Depends(get_auth),
    settings: Settings = Depends(get_settings_dep),
) -> AuthResponse:
    if not settings.allow_registration:
        raise HTTPException(403, "Registration is disabled on this server.")
    try:
        user = await run_in_threadpool(auth.register, body.email, body.password, body.full_name)
    except EmailTaken:
        raise HTTPException(409, "An account with this email already exists.") from None
    return _start_session(response, auth, settings, user)


@router.post("/login", response_model=AuthResponse)
async def login(
    body: LoginRequest,
    response: Response,
    auth: AuthService = Depends(get_auth),
    settings: Settings = Depends(get_settings_dep),
) -> AuthResponse:
    try:
        user = await run_in_threadpool(auth.authenticate, body.email, body.password)  # bcrypt is slow: keep it off the event loop
    except AuthError as e:
        raise HTTPException(401, str(e)) from None
    return _start_session(response, auth, settings, user)


@router.post("/logout", status_code=204)
def logout(settings: Settings = Depends(get_settings_dep)) -> Response:
    response = Response(status_code=204)
    response.delete_cookie(COOKIE_NAME, path="/", secure=settings.cookie_secure, httponly=True, samesite="lax")
    return response


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)) -> UserOut:
    return user_out(user)
