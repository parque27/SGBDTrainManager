"""The shared simulated clock. One replay, one clock: pausing it pauses it for everybody, so only the admin can."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from app.errors import LiveUnavailable
from app.live import control, events, snapshot
from app.live.client import live_redis
from app.schemas.common import UNAVAILABLE, Message
from app.schemas.live import Clock, ClockControl, ControlAccepted
from app.security import require_admin

router = APIRouter(tags=["live"], responses=UNAVAILABLE)


@router.get("/clock", response_model=Clock)
async def get_clock() -> dict:
    """Simulated time, status (`playing` / `paused`), speed and the range a time picker can use."""
    return await snapshot.get_clock()


@router.post(
    "/clock",
    status_code=202,
    response_model=ControlAccepted,
    dependencies=[Depends(require_admin)],
    responses={403: {"model": Message, "description": "Missing or wrong `X-Admin-Token`"}},
)
async def control_clock(body: ClockControl) -> dict:
    """**Admin only.** Pause / play, change the speed or jump to a minute. Answers **202**: the replay applies it
    within 0.5 s and announces the new state on `/live/events` (reading `/clock` right away may still show the old
    one)."""
    try:
        range_ = (await snapshot.get_clock())["range"]
    except LiveUnavailable:
        range_ = None  # replay stopped: still accept the order, it is applied when it starts
    seek = control.check_seek(body.seek, range_) if body.seek else None
    written = await control.write_control(body.status, body.speed, seek)
    return {"accepted": written, "detail": "The replay applies it within 0.5 s and announces it on /live/events."}


@router.get(
    "/live/events",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}, "description": "One `data:` JSON per clock message"}},
)
async def live_events(request: Request) -> StreamingResponse:
    """Server-Sent Events: `{"simulated_at", "status", "speed", "snapshot_id"}` on every new minute, at once on a
    pause/speed change and every 30 s while paused. The current clock is sent first. Use `EventSource` in the web
    and fetch `/live/positions` only when `simulated_at` changes."""
    first = await snapshot.get_clock()
    return StreamingResponse(
        events.clock_events(live_redis(), request.is_disconnected, first),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
