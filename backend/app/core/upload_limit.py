import re

from starlette.datastructures import Headers
from starlette.formparsers import MultiPartException
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import get_settings
from app.core.errors import error_body

UPLOAD_PATH = re.compile(r"/api/v1/contracts(?:/[^/]+/versions)?/?")
BRIEF_UPLOAD_PATH = re.compile(r"/api/v1/(?:ai/project-draft|projects/[^/]+/ai/extract-brief)/?")
MAX_BRIEF_BYTES = 10 * 1024 * 1024
MULTIPART_OVERHEAD = 64 * 1024


class ContractUploadLimitMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] != "POST":
            await self.app(scope, receive, send)
            return

        path = scope["path"]
        if BRIEF_UPLOAD_PATH.fullmatch(path):
            max_bytes = MAX_BRIEF_BYTES
            detail = "요구서 파일은 10MB 이하로 올려 주세요."
        elif UPLOAD_PATH.fullmatch(path):
            max_mb = get_settings().max_upload_mb
            max_bytes = max_mb * 1024 * 1024
            detail = f"the file exceeds {max_mb}MB"
        else:
            await self.app(scope, receive, send)
            return

        limit = max_bytes + MULTIPART_OVERHEAD
        response = JSONResponse(error_body("file_too_large", detail), status_code=413)
        length = Headers(scope=scope).get("content-length", "").strip().lstrip("0")
        max_length = str(limit)
        if length.isdecimal() and (len(length), length) > (len(max_length), max_length):
            await response(scope, receive, send)
            return

        total = 0
        exceeded = False

        async def limited_receive() -> Message:
            nonlocal total, exceeded
            message = await receive()
            if message["type"] == "http.request":
                total += len(message.get("body", b""))
                if total > limit:
                    exceeded = True
                    # Starlette closes the multipart parser's temporary files on this exception.
                    raise MultiPartException("upload exceeds the request limit")
            return message

        async def limited_send(message: Message) -> None:
            if not exceeded:
                await send(message)
            elif message["type"] == "http.response.start":
                await response(scope, receive, send)

        await self.app(scope, limited_receive, limited_send)
