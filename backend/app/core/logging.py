"""요청 ID가 붙은 로그. 요청·응답 본문은 기록하지 않는다(계약서 본문·개인정보 보호)."""

import logging
import re
import time
import uuid
from contextvars import ContextVar

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

request_id_var: ContextVar[str] = ContextVar("request_id", default="-")

logger = logging.getLogger("app.access")
_TOKEN_PATH = re.compile(r"(/(?:public/(?:p|share|portfolio)|share|invitations?|invite)/)[^/]+", re.I)


def access_path(request: Request) -> str:
    route = request.scope.get("route")
    template = getattr(route, "path", None)
    if isinstance(template, str):
        return template
    return _TOKEN_PATH.sub(r"\1{token}", request.url.path)


class RequestIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id_var.get()
        return True


def configure_logging() -> None:
    handler = logging.StreamHandler()
    handler.addFilter(RequestIdFilter())
    handler.setFormatter(
        logging.Formatter("%(asctime)s %(levelname)s [%(request_id)s] %(name)s: %(message)s")
    )
    root = logging.getLogger("app")
    root.handlers = [handler]
    root.setLevel(logging.INFO)
    root.propagate = False
    # Uvicorn's duplicate access log uses the raw path and query string.
    logging.getLogger("uvicorn.access").disabled = True
    # PDF 파서가 글꼴 정보마다 남기는 무해한 경고는 숨긴다
    logging.getLogger("pdfminer").setLevel(logging.ERROR)


class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        incoming = request.headers.get("x-request-id", "")
        request_id = incoming if 0 < len(incoming) <= 64 else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        started = time.perf_counter()
        try:
            try:
                response = await call_next(request)
            except Exception:
                elapsed_ms = (time.perf_counter() - started) * 1000
                logger.info("%s %s 500 %.1fms", request.method, access_path(request), elapsed_ms)
                raise
            elapsed_ms = (time.perf_counter() - started) * 1000
            response.headers["X-Request-ID"] = request_id
            logger.info(
                "%s %s %s %.1fms", request.method, access_path(request), response.status_code, elapsed_ms
            )
            return response
        finally:
            request_id_var.reset(token)
