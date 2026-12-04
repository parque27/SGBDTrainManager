"""Times: everything is UTC, minute by minute, inside the recorded window (data/README.md)."""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException

UTC = timezone.utc
MADRID = ZoneInfo("Europe/Madrid")

# Recorded data: five Madrid days, 2026-11-02 to 2026-11-06 (end exclusive).
DATA_START = datetime(2026, 11, 1, 23, 0, tzinfo=UTC)
DATA_END = datetime(2026, 11, 6, 23, 0, tzinfo=UTC)
LAST_MINUTE = DATA_END - timedelta(minutes=1)


def as_dt(value: datetime | str) -> datetime:
    """Redis/PostgreSQL time to an aware datetime ('…Z', '…+00:00' or a datetime)."""
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=UTC)
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def iso(value: datetime) -> str:
    """UTC ISO-8601 with `Z`, the format of every time the API returns."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def to_minute(value: datetime) -> datetime:
    """UTC, truncated to the minute. A time without zone is taken as UTC."""
    return as_dt(value).astimezone(UTC).replace(second=0, microsecond=0)


def check_window(value: datetime, name: str, *, end_inclusive: bool = False) -> datetime:
    """422 if `value` is outside the recorded data. Returns it as a UTC minute."""
    minute = to_minute(value)
    last = DATA_END if end_inclusive else LAST_MINUTE
    if not DATA_START <= minute <= last:
        raise HTTPException(
            status_code=422,
            detail=f"`{name}` must be between {iso(DATA_START)} and {iso(last)} (recorded data, UTC).",
        )
    return minute


def madrid_date(value: datetime):
    """Madrid calendar date of a time: `service_date` and the day of the charts are Madrid days."""
    return as_dt(value).astimezone(MADRID).date()
