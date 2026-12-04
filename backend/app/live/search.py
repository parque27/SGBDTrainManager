"""Redis Query Engine helpers (idx:trains, idx:stations, created by the replay on start)."""

import re

from redis.commands.search.query import Query
from redis.exceptions import ResponseError

from app.live.client import live_redis as get_redis
from app.errors import LiveUnavailable


def tag(value: str) -> str:
    """Escape a value for a TAG field ('AVANT EXP' -> 'AVANT\\ EXP', 'renfe:71801' -> 'renfe\\:71801')."""
    return re.sub(r"([^\w])", r"\\\1", value)


def missing_index(exc: ResponseError, index: str) -> LiveUnavailable:
    return LiveUnavailable(f"The search index {index} does not exist yet (the replay creates it on start): {exc}")


async def stations_autocomplete(text: str, limit: int = 10) -> list[dict]:
    """Prefix search on the station names: "barc sants" -> Barcelona-Sants."""
    words = re.findall(r"\w{2,}", text)  # the engine wants at least 2 characters per prefix
    if not words:
        return []
    query = Query(" ".join(f"{w}*" for w in words)).return_fields("name", "operator").paging(0, limit)
    try:
        res = await get_redis().ft("idx:stations").search(query)
    except ResponseError as exc:
        if "no such index" in str(exc).lower():
            raise missing_index(exc, "idx:stations") from exc
        raise
    return [
        {"station_id": d.id.removeprefix("station:"), "name": d.name, "operator": getattr(d, "operator", None)}
        for d in res.docs
    ]
