"""Delay charts and counters of the simulated day (Redis TimeSeries, Query Engine, HyperLogLog)."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.live import snapshot, stats
from app.schemas.common import UNAVAILABLE
from app.schemas.events import DelaySeries, LinesNow, Today
from app.timeutil import as_dt

router = APIRouter(prefix="/stats", tags=["stats"], responses=UNAVAILABLE)

Bucket = Annotated[int, Query(ge=1, le=240, description="Minutes per point")]


async def _now():
    return as_dt((await snapshot.get_clock())["simulated_at"])


@router.get("/delay", response_model=DelaySeries)
async def delay_chart(
    service: Annotated[str | None, Query(description="`rodalies`, `regional`, `long_distance`, `fgc`")] = None,
    operator: Annotated[str | None, Query(description="`renfe`, `fgc`")] = None,
    line: Annotated[str | None, Query(description="Line name (`R1`, `AVANT EXP`); with `operator` = one line")] = None,
    bucket_min: Bucket = 15,
) -> dict:
    """Average and maximum delay of the simulated day, from Barcelona midnight up to the simulated now, one point per
    bucket. Without filters: every line (the average is the mean of the line averages). Only the minutes already
    replayed; whole past days come from `/trips/*` and `/incidents`."""
    now = await _now()
    series = await stats.delay_series(now, bucket_min, service=service, operator=operator, line=line)
    filters = {k: v for k, v in (("service", service), ("operator", operator), ("line", line)) if v}
    return {"simulated_at": now, "since": stats.day_start(now), "bucket_min": bucket_min, "filters": filters,
            **series}


@router.get("/lines/{operator}/{line}/delay", response_model=DelaySeries)
async def line_delay(operator: str, line: str, bucket_min: Bucket = 15) -> dict:
    """Average and maximum delay of one line today (`TS.RANGE ts:delay:line:{op}:{line}` and `ts:delay_max:…`)."""
    return await delay_chart(operator=operator, line=line, bucket_min=bucket_min)


@router.get("/lines", response_model=LinesNow)
async def lines_now() -> dict:
    """Delay of each line in the current minute, worst first (`FT.AGGREGATE idx:trains … GROUPBY @operator @line`)."""
    now = await _now()
    return {"simulated_at": now, "lines": await stats.lines_now()}


@router.get("/today", response_model=Today)
async def today() -> dict:
    """Counters for a header: trains now, over 15 min late now, distinct trains seen today (HyperLogLog, ±0.8 %),
    active incidents."""
    now = await _now()
    return {"simulated_at": now, **await stats.today_counters(now)}
