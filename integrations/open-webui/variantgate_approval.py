"""
title: VariantGate approvals
author: VariantGate
author_url: https://variantgate.com/docs/integrations/open-webui
git_url: https://github.com/Clensh/variantgate-agent
description: Ask a person on their phone, Slack, Telegram or email before the model sends, pays, deletes or publishes something. Returns ALLOWED only after an explicit yes.
required_open_webui_version: 0.6.0
requirements: variantgate>=0.9.1
version: 0.1.0
license: MIT
"""

from __future__ import annotations

import asyncio
import contextlib
import os
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

from pydantic import BaseModel, Field
from variantgate import ApprovalClient, VariantGateError, is_allowed, is_changed

DEFAULT_AGENT = "Open WebUI"
MAX_ACTION = 200
MAX_SUMMARY = 2000
MAX_DETAILS = 8000
FIRST_WAIT_SECONDS = 20
NO_KEY = (
    "NOT ALLOWED. VariantGate has no agent key yet: an admin adds one under "
    "Workspace > Tools > VariantGate approvals > Valves (make it at "
    "https://variantgate.com/login, under Agents). Do not do it."
)
NOT_DONE_AS_CHANGED = (
    "Not done: approved only in a changed version, which the chat does not act on."
)

Emitter = Callable[[dict[str, Any]], Awaitable[None]] | None


def _text(value: Any, limit: int) -> str:
    text = "" if value is None else str(value).strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


def request_fields(
    action: str, summary: str, details: str = "", amount: str = "", currency: str = ""
) -> dict[str, Any]:
    """The request for VariantGate; raises ValueError without action and summary."""
    fields: dict[str, Any] = {
        "action": _text(action, MAX_ACTION),
        "summary": _text(summary, MAX_SUMMARY),
    }
    if not fields["action"] or not fields["summary"]:
        raise ValueError("Both action and summary are needed to ask for approval.")
    if _text(details, MAX_DETAILS):
        fields["details"] = {"details": _text(details, MAX_DETAILS), "source": "open-webui"}
    if _text(amount, 40):
        fields["amount"] = _text(amount, 40)
        if _text(currency, 3):
            fields["currency"] = _text(currency, 3).upper()
    return fields


def answer_text(decision: Mapping[str, Any], minutes: int) -> str:
    """What the model reads. Only an explicit, unchanged approval starts with ALLOWED."""
    who = str(decision.get("decided_by") or "") or "a person"
    if is_allowed(decision) and not is_changed(decision):  # type: ignore[arg-type]
        return f"ALLOWED. Approved by {who}. Go ahead with exactly what was asked, nothing more."
    if is_allowed(decision):  # type: ignore[arg-type]
        narrower = decision.get("approved_summary") or ""
        return (
            f"NOT ALLOWED. {who} approved only a changed version: {narrower}. "
            "Do not do it; tell the user what was approved instead."
        )
    if decision.get("paused"):
        return "NOT ALLOWED. VariantGate is paused for this agent or workspace. Do not do it."
    status = str(decision.get("status") or "unknown")
    note = str(decision.get("decision_note") or "")
    waited = "1 minute" if minutes == 1 else f"{minutes} minutes"
    reasons = {
        "denied": f"Denied by {who}" + (f": {note}" if note else ""),
        "expired": "The request expired before anyone decided",
        "withdrawn": f"Nobody decided within {waited}, so the request was withdrawn",
        "pending": f"Nobody decided within {waited}",
    }
    return f"NOT ALLOWED. {reasons.get(status, f'Not approved ({status})')}. Do not do it."


def ask_and_wait(client: Any, fields: Mapping[str, Any], minutes: int) -> str:
    """Asks, waits for the decision and says whether the model may go ahead."""
    try:
        asked = client.ask(**fields, wait_seconds=FIRST_WAIT_SECONDS)
        # The first wait counts: the whole call stays within the minutes set.
        decision = client.wait(asked, timeout=max(1, minutes * 60 - FIRST_WAIT_SECONDS))
    except VariantGateError as error:
        return f"NOT ALLOWED. VariantGate could not be asked: {error}. Do not do it."
    text = answer_text(decision, minutes)
    if is_allowed(decision) and is_changed(decision):  # type: ignore[arg-type]
        with contextlib.suppress(VariantGateError):
            client.report_outcome(str(decision.get("id") or ""), "failed", NOT_DONE_AS_CHANGED)
    return text


class Tools:
    class Valves(BaseModel):
        agent_key: str = Field(
            default="",
            description="VariantGate agent key (Agents page). It can ask, never approve.",
        )
        agent_name: str = Field(
            default=DEFAULT_AGENT, description="The name people see on each request."
        )
        wait_minutes: int = Field(
            default=5, ge=1, le=30, description="How long to wait for an answer (1-30)."
        )

    def __init__(self) -> None:
        self.valves = self.Valves()

    async def ask_for_approval(
        self,
        action: str,
        summary: str,
        details: str = "",
        amount: str = "",
        currency: str = "",
        __event_emitter__: Emitter = None,
    ) -> str:
        """
        Ask a person to approve an action BEFORE doing it. Call this before you send,
        pay, delete, publish or change anything outside this chat, and go ahead only
        if the answer starts with ALLOWED. Anything else means: do not do it.
        :param action: A short, stable name for the kind of action, such as email.send.
        :param summary: One sentence the person reads before deciding, with the concrete values.
        :param details: Optional longer text they can open, such as the full email.
        :param amount: Optional amount of money the action moves, such as 40.00.
        :param currency: Optional three-letter currency of the amount, such as EUR.
        """
        key = self.valves.agent_key.strip()
        if not key:
            return NO_KEY
        try:
            fields = request_fields(action, summary, details, amount, currency)
        except ValueError as error:
            return f"NOT ALLOWED. {error} Do not do it."
        name = _text(self.valves.agent_name, MAX_ACTION) or DEFAULT_AGENT
        # Only the API address is read from the environment, for local testing.
        env = {"VARIANTGATE_API_URL": os.environ.get("VARIANTGATE_API_URL", "")}
        client = ApprovalClient(name, key=key, environ=env, timeout=30.0)
        minutes = max(1, min(30, int(self.valves.wait_minutes)))
        await _status(__event_emitter__, "Waiting for a person to approve…", done=False)
        text = await asyncio.to_thread(ask_and_wait, client, fields, minutes)
        await _status(__event_emitter__, text.split(".")[0].capitalize(), done=True)
        return text


async def _status(emit: Emitter, description: str, done: bool) -> None:
    if emit is not None:
        with contextlib.suppress(Exception):
            await emit({"type": "status", "data": {"description": description, "done": done}})
