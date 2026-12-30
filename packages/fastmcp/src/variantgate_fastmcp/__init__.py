"""Approval middleware for FastMCP server tools."""

import asyncio
from collections.abc import Callable, Mapping
from copy import deepcopy
from dataclasses import dataclass
from typing import Protocol

from fastmcp.exceptions import ToolError
from fastmcp.server.middleware import CallNext, Middleware, MiddlewareContext
from fastmcp.tools.base import ToolResult
from mcp_types import CallToolRequestParams
from variantgate import Decision, NotApprovedError, is_allowed, is_changed


class Reviewer(Protocol):
    def wait_for_approval(self, action: str, summary: str, *, ttl_seconds: int) -> Decision: ...


@dataclass(frozen=True)
class Review:
    """One fixed action with a trusted, validating description of its arguments."""

    action: str
    describe: Callable[[dict[str, object]], str]


class ApprovalMiddleware(Middleware):
    """Ask once per tool call. Tools missing from the review map cannot run."""

    def __init__(self, client: Reviewer, reviews: Mapping[str, Review]) -> None:
        self._client = client
        self._reviews = dict(reviews)

    async def on_call_tool(
        self,
        context: MiddlewareContext[CallToolRequestParams],
        call_next: CallNext[CallToolRequestParams, ToolResult],
    ) -> ToolResult:
        # Keep the caller and the description callback away from the actual
        # arguments dispatched after a potentially long wait.
        message = context.message.model_copy(deep=True)
        review = self._reviews.get(message.name)
        if review is None:
            raise ToolError("No approval policy for this tool.")
        try:
            summary = review.describe(deepcopy(message.arguments or {}))
            if not isinstance(summary, str) or not summary or summary != summary.strip():
                raise ValueError("Invalid description")
            decision = await asyncio.to_thread(
                self._client.wait_for_approval, review.action, summary, ttl_seconds=120
            )
            accepted = (
                is_allowed(decision)
                and not is_changed(decision)
                and decision.get("action") == review.action
                and decision.get("summary") == decision.get("approved_summary") == summary
            )
        except NotApprovedError:
            accepted = False
        except Exception:
            raise ToolError("Approval check failed. Do not retry automatically.") from None
        if not accepted:
            raise ToolError("Tool stopped. No unchanged approval.")
        return await call_next(context.copy(message=message))
