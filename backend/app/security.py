"""MVP protection of the clock controls (design §2): there is no login, so `POST /clock` needs the header
`X-Admin-Token` equal to `ADMIN_TOKEN` from `.env`. Empty `ADMIN_TOKEN` = controls disabled."""

import secrets
from typing import Annotated

from fastapi import Header, HTTPException

from app.config import get_settings


async def require_admin(x_admin_token: Annotated[str | None, Header(description="= ADMIN_TOKEN in .env")] = None):
    expected = get_settings().admin_token
    if not expected:
        raise HTTPException(403, "Clock controls are disabled: set ADMIN_TOKEN in .env and restart the backend.")
    if not x_admin_token or not secrets.compare_digest(x_admin_token, expected):
        raise HTTPException(403, "Clock controls are for the admin: missing or wrong X-Admin-Token header.")
