from datetime import timedelta

from fastapi import APIRouter

from app.config import get_settings
from app.schemas.network import Meta
from app.timeutil import DATA_END, DATA_START, madrid_date

router = APIRouter(tags=["meta"])

CREDITS = [
    {"source": "RENFE", "text": "Origen de los datos: Renfe Operadora", "licence": "CC BY 4.0",
     "url": "https://data.renfe.com"},
    {"source": "FGC", "text": "Font: Ferrocarrils de la Generalitat de Catalunya (FGC)", "licence": "CC BY 4.0",
     "url": "https://dadesobertes.fgc.cat"},
    {"source": "OpenStreetMap", "text": "© OpenStreetMap contributors", "licence": "ODbL 1.0",
     "url": "https://www.openstreetmap.org/copyright"},
]


@router.get("/meta", response_model=Meta)
async def meta() -> dict:
    """What the data set is: recorded window, data source and the credits the web must show."""
    days, day = [], DATA_START
    while day < DATA_END:
        days.append(madrid_date(day).isoformat())
        day += timedelta(days=1)
    return {
        "name": "OCEMT API",
        "version": get_settings().api_version,
        "data_source": get_settings().data_source,
        "data_window": {"start": DATA_START, "end": DATA_END, "timezone": "Europe/Madrid", "days": days},
        "credits": CREDITS,
    }
