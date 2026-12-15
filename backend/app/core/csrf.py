"""Validate the source of browser requests that change state."""

from urllib.parse import urlsplit

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.config import get_settings
from app.core.errors import error_body

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
LOCAL_ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173"}


def is_allowed_origin(source: str, host: str | None, scheme: str, *, referer: bool = False) -> bool:
    try:
        parts = urlsplit(source)
    except ValueError:
        return False
    if (
        parts.scheme not in {"http", "https"}
        or parts.scheme != scheme
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
    ):
        return False
    if not referer and (parts.path or parts.query or parts.fragment):
        return False
    origin = f"{parts.scheme}://{parts.netloc.lower()}"
    settings = get_settings()
    return (
        parts.netloc.lower() == (host or "").lower()
        or origin in settings.allowed_origins
        or (settings.environment in ("local", "test") and origin in LOCAL_ORIGINS)
    )


class OriginCheckMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        if request.method not in SAFE_METHODS:
            origin = request.headers.get("origin")
            referer = request.headers.get("referer")
            fetch_site = request.headers.get("sec-fetch-site")
            browser = fetch_site is not None or request.headers.get("user-agent", "").startswith("Mozilla/")
            has_cookie = get_settings().session_cookie_name in request.cookies
            # The reverse proxy supplies the public scheme when it terminates TLS.
            raw_proto = request.headers.get("x-forwarded-proto") or request.url.scheme
            scheme = raw_proto.split(",")[0].strip().lower()
            raw_host = request.headers.get("x-forwarded-host") or request.headers.get("host")
            host = raw_host.split(",")[0].strip() if raw_host else None
            source = origin if origin is not None else referer
            untrusted = (
                source is not None
                and not is_allowed_origin(source, host, scheme, referer=origin is None)
            )
            if fetch_site == "cross-site" or untrusted or (source is None and browser and has_cookie):
                return JSONResponse(
                    error_body("csrf_rejected", "request origin is not allowed"), status_code=403
                )
        return await call_next(request)
