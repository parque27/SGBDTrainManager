"""`sim:control`: the only key the server writes for the replay (pause, speed, seek). The replay reads it every
0.5 s and announces the new state on `ocemt:clock`."""

from datetime import datetime

from fastapi import HTTPException

from app.live.client import live_redis as get_redis
from app.timeutil import DATA_START, LAST_MINUTE, as_dt, iso

CONTROL_KEY = "sim:control"


def check_seek(seek: datetime, range_: dict | None) -> str:
    """Whole minute, UTC, inside the replay's range (or the recorded window if there is no snapshot)."""
    seek = as_dt(seek)
    if seek.second or seek.microsecond:
        raise HTTPException(422, "seek must be a whole minute (seconds = 0), e.g. 2026-11-05T07:00:00Z")
    first = as_dt(range_["first"]) if range_ else DATA_START
    last = as_dt(range_["last"]) if range_ else LAST_MINUTE
    if not first <= seek <= last:
        raise HTTPException(422, f"seek must be between {iso(first)} and {iso(last)}")
    return iso(seek)


async def write_control(status: str | None, speed: float | None, seek: str | None) -> dict:
    """HSET the given fields; returns them as accepted (numbers as numbers)."""
    accepted = {k: v for k, v in (("status", status), ("speed", speed), ("seek", seek)) if v is not None}
    stored = {k: (f"{v:g}" if k == "speed" else v) for k, v in accepted.items()}
    await get_redis().hset(CONTROL_KEY, mapping=stored)
    return accepted
