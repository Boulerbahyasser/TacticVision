"""Authentication request/response models."""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

Role = Literal["user", "admin"]


def _email(v: str) -> str:
    v = v.strip().lower()
    if not _EMAIL_RE.match(v) or len(v) > 254:
        raise ValueError("Enter a valid email address.")
    return v


class RegisterRequest(BaseModel):
    email: str
    password: str = Field(..., min_length=8, max_length=128)
    full_name: str = Field("", max_length=120)

    @field_validator("email")
    @classmethod
    def _norm_email(cls, v: str) -> str:
        return _email(v)

    @field_validator("password")
    @classmethod
    def _bcrypt_limit(cls, v: str) -> str:
        if len(v.encode("utf-8")) > 72:  # bcrypt only uses the first 72 bytes
            raise ValueError("Password is too long (max 72 bytes).")
        return v

    @field_validator("full_name")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()


class LoginRequest(BaseModel):
    email: str
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def _norm(cls, v: str) -> str:
        return v.strip().lower()


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: Role
    created_at: str


class AuthResponse(BaseModel):
    """The client keeps `access_token` and sends it as `Authorization: Bearer <token>`."""

    user: UserOut
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int


class MediaTokenResponse(BaseModel):
    """Token for <video>/<img> URLs, which cannot send an Authorization header."""

    token: str
    expires_in: int
