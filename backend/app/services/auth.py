"""Users, password hashing and session tokens.

- Passwords: bcrypt (salted, slow by design).
- Sessions: signed JWT (HS256) with the user id, a scope and an expiry, sent by the client as
  `Authorization: Bearer <token>` on every API request.
- Media token: <video> and <img> tags cannot send headers, so video streaming and thumbnails
  accept a second JWT in the URL (`?token=`) whose scope is "media": it can only read media
  files of its owner and is refused by every other endpoint. The access token never goes in a URL.
- Tokens are stateless: signing out discards them on the client; a copied token stays valid
  until it expires (TACTIVISION_TOKEN_TTL_MINUTES).
"""

from __future__ import annotations

import logging
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

import bcrypt
import jwt
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from ..db import Database
from ..db import models as m
from ..models.auth import UserOut

log = logging.getLogger(__name__)

ACCESS_SCOPE = "access"
MEDIA_SCOPE = "media"
ALGORITHM = "HS256"
_DUMMY_HASH = bcrypt.hashpw(b"timing-equaliser", bcrypt.gensalt()).decode()


class AuthError(Exception):
    pass


class EmailTaken(Exception):
    pass


def resolve_secret(configured: str | None, data_dir: Path) -> str:
    """Use the configured secret, or create one once and keep it next to the data."""
    if configured:
        if len(configured) < 32:
            log.warning("TACTIVISION_SECRET_KEY is shorter than 32 characters; use a long random value.")
        return configured
    path = data_dir / ".secret_key"
    if path.is_file():
        return path.read_text(encoding="utf-8").strip()
    data_dir.mkdir(parents=True, exist_ok=True)
    secret = secrets.token_urlsafe(48)
    path.write_text(secret, encoding="utf-8")
    log.info("generated a new session secret in %s", path)
    return secret


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed.encode())
    except ValueError:
        return False


def user_out(u: m.User) -> UserOut:
    created = u.created_at if u.created_at.tzinfo else u.created_at.replace(tzinfo=timezone.utc)
    return UserOut(id=u.id, email=u.email, full_name=u.full_name, role=u.role, created_at=created.isoformat())  # type: ignore[arg-type]


class AuthService:
    def __init__(self, db: Database, secret: str, ttl_minutes: int) -> None:
        self.db = db
        self.secret = secret
        self.ttl = timedelta(minutes=ttl_minutes)

    # ---- users ---------------------------------------------------------------
    def register(self, email: str, password: str, full_name: str) -> m.User:
        with self.db.Session.begin() as s:
            if s.scalar(select(m.User.id).where(m.User.email == email)) is not None:
                raise EmailTaken(email)
            first = (s.scalar(select(func.count(m.User.id))) or 0) == 0
            user = m.User(email=email, full_name=full_name, password_hash=hash_password(password), role="admin" if first else "user")
            s.add(user)
            try:
                s.flush()
            except IntegrityError:
                raise EmailTaken(email) from None
            return user

    def authenticate(self, email: str, password: str) -> m.User:
        with self.db.Session() as s:
            user = s.scalar(select(m.User).where(m.User.email == email))
        if user is None:
            verify_password(password, _DUMMY_HASH)  # same cost whether or not the email exists
            raise AuthError("Invalid email or password.")
        if not verify_password(password, user.password_hash):
            raise AuthError("Invalid email or password.")
        if not user.is_active:
            raise AuthError("This account is disabled.")
        return user

    def get_user(self, user_id: int) -> m.User | None:
        with self.db.Session() as s:
            return s.get(m.User, user_id)

    def get_by_email(self, email: str) -> m.User | None:
        with self.db.Session() as s:
            return s.scalar(select(m.User).where(m.User.email == email.strip().lower()))

    # ---- tokens --------------------------------------------------------------
    def issue_token(self, user: m.User, scope: str = ACCESS_SCOPE) -> str:
        now = datetime.now(timezone.utc)
        payload = {"sub": str(user.id), "scope": scope, "iat": now, "exp": now + self.ttl}
        return jwt.encode(payload, self.secret, algorithm=ALGORITHM)

    def issue_media_token(self, user: m.User) -> str:
        return self.issue_token(user, MEDIA_SCOPE)

    def user_from_token(self, token: str, scope: str = ACCESS_SCOPE) -> m.User:
        try:
            payload = jwt.decode(token, self.secret, algorithms=[ALGORITHM], options={"require": ["exp", "sub"]})
            user_id = int(payload["sub"])
        except (jwt.PyJWTError, ValueError, KeyError):
            raise AuthError("Your session is invalid or has expired. Please sign in again.") from None
        if payload.get("scope", ACCESS_SCOPE) != scope:  # a media token cannot call the API
            raise AuthError("This token cannot be used here.")
        user = self.get_user(user_id)
        if user is None or not user.is_active:
            raise AuthError("Your session is invalid or has expired. Please sign in again.")
        return user
