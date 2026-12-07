"""What the middleware asks VariantGate for one tool call."""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from typing import Any, Protocol, TypedDict

from langchain_core.messages import ToolCall

MAX_NAME = 200
"""The longest action name the API takes, in characters."""

MAX_SUMMARY = 2000
"""The longest summary the API takes, in characters."""

MAX_DETAIL = 8000
"""Arguments longer than this as JSON are cut in the details people see."""

Args = dict[str, Any]


class ToolPolicy(TypedDict, total=False):
    """How to ask about one tool. Every field is optional.

    ``action``: the action name rules match on (default ``tool.<name>``).
    ``summary``: writes the sentence people read from the call's arguments.
    ``amount`` and ``currency``: the money the call moves, so a rule's
    amount limit applies. ``ttl_seconds``: how long the request stays open.
    """

    action: str
    summary: Callable[[Args], str]
    amount: Callable[[Args], str | int | float | None]
    currency: str
    ttl_seconds: int


class Approvals(Protocol):
    """The part of ``variantgate.ApprovalClient`` the middleware uses."""

    def ask(self, action: str, summary: str, **request: Any) -> Any: ...

    def wait(self, decision: Any, timeout: float | None = None) -> Any: ...

    def report_outcome(self, request_id: str, outcome: Any, note: str | None = None) -> Any: ...


def request_fields(
    call: ToolCall, policy: ToolPolicy, agent: str | None, ttl_seconds: int | None
) -> dict[str, Any]:
    """The request for one tool call: action, summary, details and any amount."""
    name = call["name"]
    args = dict(call.get("args") or {})
    fields: dict[str, Any] = {
        "action": (policy.get("action") or f"tool.{name}")[:MAX_NAME],
        "summary": _summary(name, args, policy),
        "details": {"tool": name, "arguments": _detail(args)},
    }
    if agent:
        fields["agent"] = agent
    ttl = policy.get("ttl_seconds", ttl_seconds)
    if ttl is not None:
        fields["ttl_seconds"] = ttl
    amount = policy.get("amount")
    if amount is not None:
        fields["amount"] = amount(args)
        fields["currency"] = policy.get("currency")
    return fields


def _summary(name: str, args: Args, policy: ToolPolicy) -> str:
    write = policy.get("summary")
    text = write(args) if write is not None else f"Run the tool {name} with {_compact(args)}"
    text = text.strip() or f"Run the tool {name}"
    return text if len(text) <= MAX_SUMMARY else text[: MAX_SUMMARY - 1] + "…"


def _compact(args: Mapping[str, Any]) -> str:
    if not args:
        return "no arguments"
    return ", ".join(f"{key}={json.dumps(value, default=str)}" for key, value in args.items())


def _detail(args: Args) -> Any:
    """The arguments as sent, or their start when they are too long to show."""
    text = json.dumps(args, default=str)
    if len(text) <= MAX_DETAIL:
        return json.loads(text)
    return text[:MAX_DETAIL] + "… (cut)"
