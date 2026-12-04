"""`/live/events`: Pub/Sub `ocemt:clock` → Server-Sent Events.

The replay publishes a small JSON (`simulated_at`, `status`, `speed`, `snapshot_id`) on every new minute, right away
when pause/speed change, and every 30 s while paused. The web fetches the map only when `simulated_at` changes.
"""

import json
import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable

from redis.asyncio import Redis
from redis.exceptions import RedisError

log = logging.getLogger(__name__)

CHANNEL = "ocemt:clock"
KEEPALIVE_S = 15  # comment line so proxies and browsers do not close an idle stream


def sse(data: str, event: str | None = None) -> str:
    head = f"event: {event}\n" if event else ""
    return f"{head}data: {data}\n\n"


async def clock_events(
    r: Redis,
    is_disconnected: Callable[[], Awaitable[bool]],
    first: dict | None = None,
) -> AsyncIterator[str]:
    """Yield SSE lines until the client goes away. `first` (current clock) is sent at once, so the web does not
    wait up to a minute for the first message."""
    if first is not None:
        yield sse(json.dumps({k: first.get(k) for k in ("simulated_at", "status", "speed", "snapshot_id")}))
    pubsub = r.pubsub()
    await pubsub.subscribe(CHANNEL)
    last_sent = time.monotonic()
    try:
        while not await is_disconnected():
            try:
                # get_message with a timeout: no clash with the client's socket_timeout=2 when nobody publishes
                msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
            except RedisError as exc:
                log.warning("Redis Pub/Sub failed, closing the event stream: %s", exc)
                yield sse(json.dumps({"detail": "Redis is not available"}), event="error")
                return
            if msg:
                yield sse(msg["data"])
                last_sent = time.monotonic()
            elif time.monotonic() - last_sent > KEEPALIVE_S:
                yield ": keep-alive\n\n"
                last_sent = time.monotonic()
    finally:
        try:
            await pubsub.unsubscribe(CHANNEL)
            await pubsub.aclose()
        except RedisError:
            pass
