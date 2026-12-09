"""Asks a person in VariantGate before Hermes runs a gated tool.

Only an explicit, unchanged approval lets a call run. Everything else, an
error included, blocks it. A question nobody has answered yet stays open,
so the same call made again later runs once a person has approved it.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import threading
import time
from collections.abc import Callable, Mapping
from typing import Any

from variantgate import in_cancel_window, is_allowed, is_changed

DEFAULT_TOOLS = ("terminal", "execute_code")
DEFAULT_WAIT_SECONDS = 25
LONGEST_POLL_SECONDS = 30
OPEN_SECONDS = 900
MAX_SUMMARY = 300
MAX_DETAILS = 8000
NOT_DONE_AS_CHANGED = "Not done: approved only in a changed version, which the hook does not run."


class NoKeyError(Exception):
    """The plugin has no agent key."""


def gated(tool_name: str, tools: Any) -> bool:
    """True when the setting names this tool, exactly or as a `prefix*`."""
    names = tools if isinstance(tools, (list, tuple)) else DEFAULT_TOOLS
    for name in (str(item) for item in names):
        if name == tool_name or (name.endswith("*") and tool_name.startswith(name[:-1])):
            return True
    return False


def wait_seconds(value: Any) -> int:
    """The wait setting as whole seconds from 1 to 600; anything unreadable is the default."""
    try:
        return max(1, min(600, int(value)))
    except (TypeError, ValueError):
        return DEFAULT_WAIT_SECONDS


def _cut(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[: limit - 1] + "…"


def summary_of(tool_name: str, args: Mapping[str, Any]) -> str:
    """One line the person reads before deciding."""
    command = args.get("command") if tool_name == "terminal" else None
    if isinstance(command, str) and command.strip():
        return _cut(f"Run in the terminal: {' '.join(command.split())}", MAX_SUMMARY)
    code = args.get("code") if tool_name == "execute_code" else None
    if isinstance(code, str) and code.strip():
        first = code.strip().splitlines()[0]
        return _cut(f"Run code: {first}", MAX_SUMMARY)
    return _cut(f"Use the {tool_name} tool", MAX_SUMMARY)


def request_of(tool_name: str, args: Mapping[str, Any]) -> dict[str, Any]:
    """The request sent to VariantGate for this call."""
    arguments = json.dumps(args, sort_keys=True, default=str, ensure_ascii=False)
    return {
        "action": f"hermes.{tool_name}",
        "summary": summary_of(tool_name, args),
        "details": {"tool": tool_name, "arguments": _cut(arguments, MAX_DETAILS)},
    }


def fingerprint(session: str, tool_name: str, args: Mapping[str, Any]) -> str:
    """Names one exact call in one session."""
    text = json.dumps([session, tool_name, args], sort_keys=True, default=str)
    return hashlib.sha256(text.encode()).hexdigest()


def refusal(decision: Mapping[str, Any]) -> str:
    """Why a decided request does not let the call run."""
    who = str(decision.get("decided_by") or "") or "a person"
    if is_allowed(decision) and is_changed(decision):  # type: ignore[arg-type]
        narrower = str(decision.get("approved_summary") or "")
        return (
            f"Blocked: {who} approved only a changed version in VariantGate: {narrower}. "
            "Nothing was run. Tell the user what was approved instead."
        )
    if decision.get("paused") is not False:
        return "Blocked: VariantGate is paused for this agent or workspace. Nothing was run."
    status = str(decision.get("status") or "unknown")
    if status == "denied":
        note = str(decision.get("decision_note") or "")
        said = f": {note}" if note else ""
        return (
            f"Blocked: {who} denied this in VariantGate{said}. "
            "Do not run it or try another way to do the same thing."
        )
    return (
        f"Blocked: the request is {status} in VariantGate, so this call may not run. "
        "Nothing was run. Ask the user before trying again."
    )


def waiting(request_id: str) -> str:
    """The message while a person has not answered yet."""
    return (
        f"Not run yet: waiting for a person to approve this in VariantGate (request {request_id}). "
        "Tell the user it is waiting for their approval. When they say it is approved, "
        "make exactly the same call again; any other call is asked about separately."
    )


class Gate:
    """Asks about calls and remembers the questions still open."""

    def __init__(
        self, client_for: Callable[[], Any], now: Callable[[], float] = time.monotonic
    ) -> None:
        self._client_for = client_for
        self._now = now
        self._open: dict[str, tuple[str, float]] = {}
        self._lock = threading.Lock()

    def decide(
        self, tool_name: str, args: Mapping[str, Any], session: str, wait: int
    ) -> str | None:
        """None when the call may run, otherwise the message that blocks it."""
        key = fingerprint(session, tool_name, args)
        open_id = self._take(key)
        client = self._client_for()
        deadline = self._now() + wait
        if open_id is None:
            first = min(wait, LONGEST_POLL_SECONDS)
            fields = request_of(tool_name, args)
            decision = client.ask(**fields, wait_seconds=first, ttl_seconds=OPEN_SECONDS)
        else:
            decision = client.check(open_id, min(wait, LONGEST_POLL_SECONDS))
        while _waitable(decision) and (left := deadline - self._now()) >= 1:
            decision = client.check(str(decision["id"]), min(int(left), LONGEST_POLL_SECONDS))
        return self._answer(client, key, decision)

    def _answer(self, client: Any, key: str, decision: Mapping[str, Any]) -> str | None:
        if is_allowed(decision) and not is_changed(decision):  # type: ignore[arg-type]
            return None
        request_id = str(decision.get("id") or "")
        if decision.get("paused") is not False:
            return refusal(decision)
        if _undecided(decision) and request_id:
            with self._lock:
                self._open[key] = (request_id, self._now())
            return waiting(request_id)
        if is_allowed(decision) and request_id:  # type: ignore[arg-type]
            # Approved only as changed: say on the record that it was not done.
            with contextlib.suppress(Exception):
                client.report_outcome(request_id, "failed", NOT_DONE_AS_CHANGED)
        return refusal(decision)

    def _take(self, key: str) -> str | None:
        with self._lock:
            found = self._open.pop(key, None)
            stale = [k for k, (_, at) in self._open.items() if self._now() - at > OPEN_SECONDS]
            for old in stale:
                del self._open[old]
        if found is None or self._now() - found[1] > OPEN_SECONDS:
            return None
        return found[0]


def _waitable(decision: Mapping[str, Any]) -> bool:
    """Still worth waiting for: undecided, and the workspace is not paused."""
    return _undecided(decision) and decision.get("paused") is False


def _undecided(decision: Mapping[str, Any]) -> bool:
    return decision.get("status") == "pending" or in_cancel_window(decision)  # type: ignore[arg-type]
