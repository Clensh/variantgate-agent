"""What the Dify tools ask VariantGate, and how they read the answer.

Everything here fails closed: only an explicit, unchanged approval that the
API marks ``allowed`` comes back with ``allowed`` true. A denial, an expiry, a
timeout, a changed approval, a refused key or an unreachable API all come back
``allowed`` false with a reason, so a workflow's IF branch on ``allowed``
never runs the action by mistake.
"""

from __future__ import annotations

import contextlib
import os
from collections.abc import Mapping
from typing import Any, Protocol

from variantgate import ApprovalClient, VariantGateError, is_allowed, is_changed
from variantgate.errors import ApprovalApiError

DEFAULT_AGENT = "Dify"
DEFAULT_WAIT_MINUTES = 5
MAX_WAIT_MINUTES = 9
"""Dify's plugin daemon stops a call after 10 minutes by default."""

MAX_ACTION = 200
MAX_SUMMARY = 2000
MAX_DETAILS = 8000
MAX_NOTE = 1000
FIRST_WAIT_SECONDS = 20
NO_SUCH_REQUEST = "00000000-0000-0000-0000-000000000000"
NOT_DONE_AS_CHANGED = (
    "Not done: approved only in a changed version, which this workflow does not act on."
)


class Approvals(Protocol):
    """The part of ``variantgate.ApprovalClient`` the tools use."""

    def ask(self, action: str, summary: str, **request: Any) -> Any: ...

    def wait(self, decision: Any, timeout: float | None = None) -> Any: ...

    def check(self, request_id: str, wait_seconds: int = 0) -> Any: ...

    def report_outcome(self, request_id: str, outcome: Any, note: str | None = None) -> Any: ...


class SetupError(Exception):
    """The plugin is set up wrongly: no key, or a key VariantGate refuses."""


def client_from(credentials: Mapping[str, Any]) -> ApprovalClient:
    """A client for the agent key saved in the Dify tool's credentials."""
    key = str(credentials.get("agent_key") or "").strip()
    if not key:
        raise SetupError(
            "Add a VariantGate agent key: sign in at https://variantgate.com/login, "
            "open Agents, make a key and paste it here."
        )
    agent = str(credentials.get("agent_name") or "").strip() or DEFAULT_AGENT
    # Only the API address is read from the environment, for local development.
    env = {"VARIANTGATE_API_URL": os.environ.get("VARIANTGATE_API_URL", "")}
    return ApprovalClient(agent[:MAX_ACTION], key=key, environ=env, timeout=30.0)


def check_key(client: Approvals) -> None:
    """Raises SetupError unless VariantGate accepts the key.

    Reads a request that cannot exist: a working key gets 404, a wrong,
    revoked or expired one gets 401. Nothing is stored and nobody is told.
    """
    try:
        client.check(NO_SUCH_REQUEST)
    except ApprovalApiError as error:
        if error.status == 404:
            return
        if error.status == 401:
            raise SetupError(
                "VariantGate did not accept this agent key. It may be mistyped, "
                "revoked or expired; make a new one under Agents."
            ) from error
        raise SetupError(f"Could not check the key with VariantGate: {error}") from error
    except VariantGateError as error:
        raise SetupError(f"Could not check the key with VariantGate: {error}") from error


def _text(params: Mapping[str, Any], name: str, limit: int) -> str:
    value = params.get(name)
    text = "" if value is None else str(value).strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


def wait_minutes(params: Mapping[str, Any]) -> int:
    """How long to wait for a person, between 1 and MAX_WAIT_MINUTES."""
    raw = params.get("wait_minutes")
    try:
        minutes = int(float(raw)) if raw not in (None, "") else DEFAULT_WAIT_MINUTES
    except (TypeError, ValueError):
        minutes = DEFAULT_WAIT_MINUTES
    return max(1, min(MAX_WAIT_MINUTES, minutes))


def request_fields(params: Mapping[str, Any]) -> dict[str, Any]:
    """The request for VariantGate from the tool's parameters."""
    action = _text(params, "action", MAX_ACTION)
    summary = _text(params, "summary", MAX_SUMMARY)
    if not action or not summary:
        raise ValueError("Both action and summary are needed to ask for approval.")
    fields: dict[str, Any] = {"action": action, "summary": summary}
    details = _text(params, "details", MAX_DETAILS)
    if details:
        fields["details"] = {"details": details, "source": "dify"}
    amount = params.get("amount")
    if amount not in (None, ""):
        fields["amount"] = str(amount)
        currency = _text(params, "currency", 3).upper()
        if currency:
            fields["currency"] = currency
    return fields


def ask_and_wait(client: Approvals, params: Mapping[str, Any]) -> dict[str, Any]:
    """Asks, waits for a decision, and says whether the action may go ahead."""
    try:
        fields = request_fields(params)
    except ValueError as error:
        return refused("invalid", str(error))
    minutes = wait_minutes(params)
    try:
        asked = client.ask(**fields, wait_seconds=FIRST_WAIT_SECONDS)
        # The first wait already counts: the whole call stays within the minutes given.
        decision = client.wait(asked, timeout=max(1, minutes * 60 - FIRST_WAIT_SECONDS))
    except VariantGateError as error:
        return refused("error", f"VariantGate could not be asked: {error}")
    result = answer(decision, minutes)
    if result["status"] == "changed":
        # The workflow acts only on what it asked, so the record says it was not done.
        with contextlib.suppress(VariantGateError):
            client.report_outcome(result["request_id"], "failed", NOT_DONE_AS_CHANGED)
    return result


def refused(status: str, reason: str, request_id: str = "") -> dict[str, Any]:
    """An answer that never lets the action go ahead."""
    return {
        "allowed": False,
        "status": status,
        "request_id": request_id,
        "decided_by": "",
        "reason": reason,
        "approved_summary": "",
        "approved_amount": "",
    }


def answer(decision: Mapping[str, Any], minutes: int) -> dict[str, Any]:
    """The tool's answer from a VariantGate decision."""
    status = str(decision.get("status") or "unknown")
    request_id = str(decision.get("id") or "")
    who = str(decision.get("decided_by") or "")
    note = str(decision.get("decision_note") or "")
    if is_allowed(decision) and not is_changed(decision):  # type: ignore[arg-type]
        reason = f"Approved by {who}." if who else "Approved."
        result = refused("approved", reason, request_id)
        return {**result, "allowed": True, "decided_by": who}
    if is_allowed(decision):  # type: ignore[arg-type]
        narrower = decision.get("approved_summary") or ""
        limit = decision.get("approved_amount") or ""
        reason = f"Approved only in a changed version: {narrower}" + (
            f" (up to {limit})" if limit else ""
        )
        result = refused("changed", reason, request_id)
        return {**result, "decided_by": who, "approved_summary": narrower, "approved_amount": limit}
    if decision.get("paused"):
        return refused("paused", "VariantGate is paused for this agent or workspace.", request_id)
    reasons = {
        "denied": f"Denied by {who or 'a person'}" + (f": {note}" if note else "."),
        "expired": "The request expired before anyone decided.",
        "withdrawn": f"Nobody decided within {_minutes(minutes)}, so the request was withdrawn.",
        "pending": f"Nobody decided within {_minutes(minutes)}.",
    }
    reason = reasons.get(status, f"Not approved ({status}).")
    return {**refused(status, reason, request_id), "decided_by": who}


def _minutes(count: int) -> str:
    return "1 minute" if count == 1 else f"{count} minutes"


def summary_text(result: Mapping[str, Any]) -> str:
    """One line a model or a person reads."""
    reason = str(result.get("reason") or "").strip()
    if reason and reason[-1] not in ".!?":
        reason += "."
    if result.get("allowed"):
        return f"ALLOWED. {reason} Go ahead with exactly what was asked."
    return f"NOT ALLOWED. {reason} Do not do it."


def report(client: Approvals, params: Mapping[str, Any]) -> dict[str, Any]:
    """Records how an approved action went."""
    request_id = _text(params, "request_id", 100)
    outcome = _text(params, "outcome", 20)
    if not request_id or outcome not in ("succeeded", "failed"):
        return {"recorded": False, "reason": "Give the request_id and succeeded or failed."}
    note = _text(params, "note", MAX_NOTE) or None
    try:
        client.report_outcome(request_id, outcome, note)
    except VariantGateError as error:
        return {"recorded": False, "reason": f"VariantGate did not record it: {error}"}
    return {"recorded": True, "reason": f"Recorded as {outcome}."}
