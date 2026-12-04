"""Reject control characters (NUL, newlines, …) in the path or the query string before any endpoint runs.

PostgreSQL text cannot hold NUL bytes (psycopg raises DataError → it was a 500) and the Redis search syntax rejects
them (→ it was a 503). No id, name or filter of this data set contains control characters, so 422 is the honest
answer.
"""

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware


def has_control_chars(text: str) -> bool:
    return any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in text)


class RejectControlCharsMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        values = [request.url.path, *request.query_params.keys(), *request.query_params.values()]
        if any(has_control_chars(v) for v in values):
            return JSONResponse(
                {"detail": "The path and the query parameters cannot contain control characters (NUL, newlines…)."},
                status_code=422,
            )
        return await call_next(request)
