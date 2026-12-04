"""Unit tests for the time and bbox helpers (no database needed)."""

from datetime import datetime, timezone

import pytest
from fastapi import HTTPException

from app.geo import parse_bbox
from app.timeutil import DATA_END, DATA_START, check_window, iso, madrid_date, to_minute


def test_bbox_rounds_out_to_hundredths():
    bbox = parse_bbox("2.104,41.301,2.251,41.449")
    assert bbox == (2.10, 41.30, 2.26, 41.45)
    assert bbox.key == "2.10,41.30,2.26,41.45"


def test_bbox_without_rounding_keeps_values():
    assert parse_bbox("2.104,41.301,2.251,41.449", round_out=False) == (2.104, 41.301, 2.251, 41.449)


@pytest.mark.parametrize(
    "text",
    ["", "1,2,3", "a,b,c,d", "2.2,41,2.1,42", "2.1,42,2.2,41", "2,41,200,42", "nan,1,2,3", "1,2,3,4,5"],
)
def test_bad_bbox_is_422(text):
    with pytest.raises(HTTPException) as err:
        parse_bbox(text)
    assert err.value.status_code == 422


def test_bbox_contains():
    bbox = parse_bbox("2,41,3,42")
    assert bbox.contains(2.5, 41.5)
    assert not bbox.contains(1.9, 41.5)
    assert not bbox.contains(None, 41.5)


def test_to_minute_truncates_and_assumes_utc():
    assert to_minute(datetime(2026, 11, 5, 7, 0, 59, 999)) == datetime(2026, 11, 5, 7, 0, tzinfo=timezone.utc)
    assert iso(to_minute("2026-11-05T08:00:30+01:00")) == "2026-11-05T07:00:00Z"


def test_check_window_bounds():
    assert check_window(DATA_START, "at") == DATA_START
    assert iso(check_window(datetime(2026, 11, 6, 22, 59, tzinfo=timezone.utc), "at")) == "2026-11-06T22:59:00Z"
    assert check_window(DATA_END, "to", end_inclusive=True) == DATA_END
    for outside in (DATA_END, datetime(2026, 11, 1, 22, 59, tzinfo=timezone.utc)):
        with pytest.raises(HTTPException) as err:
            check_window(outside, "at")
        assert err.value.status_code == 422


def test_madrid_date_is_local_day():
    # 23:30Z on the 4th is already the 5th in Barcelona (UTC+1 in November)
    assert madrid_date("2026-11-04T23:30:00Z").isoformat() == "2026-11-05"
