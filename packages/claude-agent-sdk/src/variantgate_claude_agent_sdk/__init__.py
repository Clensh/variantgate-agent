"""Approval for individual Python Claude Agent SDK tools."""

import asyncio
from collections.abc import Awaitable, Callable
from copy import deepcopy
from typing import Any, Protocol

from claude_agent_sdk import SdkMcpTool, tool
from variantgate import Decision, NotApprovedError, is_allowed, is_changed

Arguments = dict[str, object]
Result = dict[str, Any]
Handler = Callable[[Arguments], Awaitable[Result]]


class Reviewer(Protocol):
    def wait_for_approval(self, action: str, summary: str, *, ttl_seconds: int) -> Decision: ...


def _stop(reason: str) -> Result:
    return {"is_error": True, "content": [{"type": "text", "text": reason}]}


def reviewed_tool(
    name: str,
    description: str,
    input_schema: dict[str, Any],
    *,
    client: Reviewer,
    action: str,
    describe: Callable[[Arguments], str],
) -> Callable[[Handler], SdkMcpTool[Arguments]]:
    """Decorate an SDK handler. Validate every argument in describe before returning a summary."""

    def register(handler: Handler) -> SdkMcpTool[Arguments]:
        @tool(name, description, input_schema)
        async def guarded(args: Arguments) -> Result:
            try:
                # The caller and the formatter may both hold mutable nested data.
                frozen = deepcopy(args)
                summary = describe(deepcopy(frozen))
                if not isinstance(summary, str) or not summary or summary != summary.strip():
                    raise ValueError("Invalid summary")
                decision = await asyncio.to_thread(
                    client.wait_for_approval, action, summary, ttl_seconds=120
                )
                accepted = (
                    is_allowed(decision)
                    and not is_changed(decision)
                    and decision.get("action") == action
                    and decision.get("summary") == summary == decision.get("approved_summary")
                )
            except NotApprovedError:
                accepted = False
            except Exception:
                return _stop("Review failed. Do not retry automatically.")
            if not accepted:
                return _stop("Tool stopped. No unchanged approval.")
            # Keep handler errors separate. An effect may already have occurred.
            return await handler(frozen)

        return guarded

    return register
