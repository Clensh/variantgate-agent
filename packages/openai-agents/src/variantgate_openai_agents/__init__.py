"""Require a separate VariantGate decision for each function tool invocation."""

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import replace
from typing import Any

from agents import FunctionTool
from agents.tool_context import ToolContext
from variantgate import ApprovalClient, NotApprovedError, is_allowed, is_changed

_REFUSED = "Tool did not run. Approval was not granted for this exact action. Do not retry."


def _wrap(tool: FunctionTool, review: Callable[[str], Awaitable[bool]]) -> FunctionTool:
    invoke = tool.on_invoke_tool

    async def guarded(context: ToolContext[Any], arguments: str) -> Any:
        if await review(arguments):
            return await invoke(context, arguments)
        return _REFUSED

    return replace(tool, on_invoke_tool=guarded)


def require_approval(
    tool: FunctionTool,
    *,
    client: ApprovalClient,
    action: str,
    describe: Callable[[str], str],
) -> FunctionTool:
    """Return a copy that asks before each invocation. Register only this copy.

    describe receives raw JSON before SDK validation. Validate it and describe
    the exact action without including secrets. Errors abort the call.
    """

    async def review(arguments: str) -> bool:
        summary = describe(arguments)
        if not isinstance(summary, str) or not summary.strip() or summary != summary.strip():
            raise ValueError("Provide a nonempty, trimmed summary")
        try:
            decision = await asyncio.to_thread(
                client.wait_for_approval, action, summary, ttl_seconds=120
            )
        except NotApprovedError:
            return False
        return (
            is_allowed(decision)
            and not is_changed(decision)
            and decision.get("action") == action
            and decision.get("summary") == summary
            and decision.get("approved_summary") == summary
        )

    return _wrap(tool, review)
