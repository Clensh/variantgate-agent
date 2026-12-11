"""A local stand-in for the approvals API, and helpers the tests share.

The fake answers from a script the test writes and records every call, so
tests run against real HTTP without touching the network.
"""

import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Optional

from variantgate import ApprovalClient, Decision

DROP = object()
"""An answer that closes the connection without responding."""

KEY = "gl_test_key"


class Redirect:
    """An answer that sends the caller to another address."""

    def __init__(self, location: str) -> None:
        self.location = location


FAR_FUTURE = "2100-01-01T00:00:00.123456789Z"


def decision(**fields: Any) -> Decision:
    """A request as the API sends it, pending unless the test says otherwise."""
    base: dict[str, Any] = {
        "action": "payment.refund",
        "agent": "bot",
        "allowed": False,
        "amount": None,
        "approved_amount": None,
        "approved_summary": "Refund 49.00 EUR",
        "approvals": [],
        "approvals_needed": 1,
        "by_rule": False,
        "changed": False,
        "created_at": "2026-11-13T10:00:00Z",
        "currency": None,
        "decided_at": None,
        "decided_by": None,
        "decision_note": None,
        "details": {},
        "expires_at": FAR_FUTURE,
        "id": "req-1",
        "key_name": "billing",
        "outcome": None,
        "outcome_note": None,
        "paused": False,
        "status": "pending",
        "summary": "Refund 49.00 EUR",
    }
    base.update(fields)
    result: Decision = base  # type: ignore[assignment]
    return result


def approved(**fields: Any) -> Decision:
    given = {"allowed": True, "decided_by": "ana@example.com", **fields}
    return decision(**given, status="approved")


def denied(**fields: Any) -> Decision:
    return decision(status="denied", **fields)


class Call:
    """One call the fake received."""

    def __init__(self, method: str, path: str, headers: Any, body: Any) -> None:
        self.method = method
        self.path = path
        self.headers = headers
        self.body = body


class FakeApi:
    """Answers each call with the next scripted answer, and records it."""

    def __init__(self) -> None:
        self.answers: list[tuple[int, Any]] = []
        self.calls: list[Call] = []
        self.on_call: Callable[[], None] = lambda: None
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), _handler(self))
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        # A short poll keeps shutting the server down fast.
        serve = lambda: self.server.serve_forever(poll_interval=0.01)  # noqa: E731
        threading.Thread(target=serve, daemon=True).start()

    def answer(self, *answers: Any, status: int = 200) -> None:
        self.answers.extend((status, body) for body in answers)

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def respond(self, handler: BaseHTTPRequestHandler) -> None:
        length = int(handler.headers.get("content-length") or 0)
        raw = handler.rfile.read(length) if length else b""
        body = json.loads(raw) if raw else None
        self.calls.append(Call(handler.command, handler.path, handler.headers, body))
        self.on_call()
        status, answer = self.answers.pop(0) if self.answers else (500, None)
        if answer is DROP:
            handler.close_connection = True
            return
        if isinstance(answer, Redirect):
            handler.send_response(status)
            handler.send_header("location", answer.location)
            handler.send_header("content-length", "0")
            handler.end_headers()
            return
        payload = answer if isinstance(answer, bytes) else json.dumps(answer).encode()
        handler.send_response(status)
        handler.send_header("content-length", str(len(payload)))
        handler.end_headers()
        handler.wfile.write(payload)


def _handler(api: FakeApi) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            api.respond(self)

        def do_POST(self) -> None:
            api.respond(self)

        def do_PUT(self) -> None:
            api.respond(self)

        def log_message(self, format: str, *args: Any) -> None:
            pass

    return Handler


class Clock:
    """A clock that moves only when told to."""

    def __init__(self, start: float = 1_790_000_000.0) -> None:
        self.time = start

    def __call__(self) -> float:
        return self.time


class ApiTest(unittest.TestCase):
    """A test with a fresh fake API and a client pointed at it."""

    def setUp(self) -> None:
        self.api = FakeApi()
        self.addCleanup(self.api.close)
        self.clock = Clock()
        self.client = self.make_client()

    def make_client(self, agent: Optional[str] = "bot") -> ApprovalClient:
        return ApprovalClient(
            agent, api_url=self.api.url, key=KEY, environ={}, now=self.clock, timeout=5
        )

    def last_call(self) -> Call:
        return self.api.calls[-1]
