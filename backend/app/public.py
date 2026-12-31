"""Small, single-process limits for the public dashboard behind the local proxy."""
from collections import OrderedDict
from time import monotonic

from starlette.responses import PlainTextResponse


class PublicLimits:
    def __init__(self, app):
        self.app = app
        self.clients = OrderedDict()

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            if scope["method"] not in ("GET", "HEAD"):
                return await PlainTextResponse("Method not allowed", 405)(scope, receive, send)
            if len(scope["query_string"]) > 8192:
                return await PlainTextResponse("Query too long", 414)(scope, receive, send)
            if scope["path"].startswith("/api/"):
                # Caddy overwrites X-Forwarded-For; Uvicorn trusts loopback only.
                ip = (scope.get("client") or ("unknown", 0))[0]
                now = monotonic()
                tokens, last = self.clients.pop(ip, (60, now))
                tokens = min(60, tokens + (now - last) * 5)
                self.clients[ip] = (max(0, tokens - 1) if tokens >= 1 else tokens, now)
                if len(self.clients) > 4096:
                    self.clients.popitem(last=False)
                if tokens < 1:
                    return await PlainTextResponse("Too many requests", 429,
                                                   headers={"Retry-After": "1"})(scope, receive, send)
        await self.app(scope, receive, send)
