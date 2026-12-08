"""``VariantGateCapability``: a person approves a tool call before it runs.

Give it to an ``Agent`` and every tool call it covers is sent to VariantGate
first. The tool runs only when a person (or a standing rule an owner wrote)
approves it. Anything else, denied, expired, a paused workspace or an API that
cannot be reached, comes back to the model as a failed tool result it can tell
the user about, and the tool never runs.
"""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, cast

from pydantic_ai import RunContext
from pydantic_ai.capabilities import AbstractCapability, WrapToolExecuteHandler
from pydantic_ai.exceptions import ToolFailed
from pydantic_ai.messages import ToolCallPart
from pydantic_ai.tools import ToolDefinition
from variantgate import ApprovalClient, VariantGateError, is_allowed, is_changed

from ._request import Approvals, ToolPolicy, request_fields

Tools = Sequence[str] | Mapping[str, ToolPolicy | bool] | None
"""Which tools to ask about: ``None`` for all of them, names, or names with a policy."""

ASK_WAIT_SECONDS = 30
"""How long the first call holds open for a quick decision."""

NOT_ASKED = "Not done: VariantGate could not be asked, so the tool did not run ({error})."
NOT_APPROVED = (
    "Not done: a person did not approve this call (status: {status}). "
    "Do not try to reach the same result another way; tell the user."
)
CHANGED = (
    "Not done: it was approved only in a changed form: {summary}. "
    "This tool can only do what it asked; tell the user."
)
UNKNOWN_TOOLS = (
    "Not done: VariantGateCapability is set to ask about {names}, but this agent has no "
    "tool by that name, so no tool runs until the list is fixed. Tell the user."
)
NOT_DONE_AS_CHANGED = "not done: approved in a changed form, and the tool only does what it asked"


@dataclass(init=False)
class VariantGateCapability(AbstractCapability[Any]):
    """Asks a person in VariantGate before each tool call it covers runs.

    ``tools`` picks the calls: ``None`` (the default) covers every tool;
    a list of names covers those; a mapping from name to ``ToolPolicy``
    sets the action name, a summary written from the arguments, an amount
    and currency (so amount limits in rules apply), or a time limit.
    ``agent`` is the name people see, ``timeout`` the longest the agent
    waits in seconds (default: until the request expires; a request still
    open then is withdrawn), ``ttl_seconds`` how long a request stays open.
    ``client`` defaults to an ``ApprovalClient`` reading ``VARIANTGATE_KEY``.
    """

    agent: str | None = None
    timeout: float | None = None
    ttl_seconds: int | None = None
    client: Approvals = field(init=False, repr=False)
    _policies: dict[str, ToolPolicy] | None = field(init=False, repr=False)

    def __init__(
        self,
        tools: Tools = None,
        *,
        agent: str | None = None,
        client: Approvals | None = None,
        timeout: float | None = None,
        ttl_seconds: int | None = None,
    ) -> None:
        self.client = client if client is not None else cast("Approvals", ApprovalClient(agent))
        self.agent = agent
        self.timeout = timeout
        self.ttl_seconds = ttl_seconds
        self._policies = _policies(tools)

    async def wrap_tool_execute(
        self,
        ctx: RunContext[Any],
        *,
        call: ToolCallPart,
        tool_def: ToolDefinition,
        args: dict[str, Any],
        handler: WrapToolExecuteHandler,
    ) -> Any:
        """Runs the tool only after an approval, then records how it went."""
        if unknown := self._unknown_names(ctx):
            raise ToolFailed(UNKNOWN_TOOLS.format(names=unknown))
        policy = self._policy(call.tool_name)
        if policy is None:
            return await handler(args)
        refusal, approval = await asyncio.to_thread(self._ask, call.tool_name, args, policy)
        if approval is None:
            raise ToolFailed(refusal)
        try:
            result = await handler(args)
        except Exception as error:
            note = str(error) or type(error).__name__
            await asyncio.to_thread(self._report, approval, "failed", note)
            raise
        await asyncio.to_thread(self._report, approval, "succeeded", None)
        return result

    def _unknown_names(self, ctx: RunContext[Any]) -> str:
        """Names on the list that the agent has no tool for: a typo would otherwise run unasked.

        Empty when every name matches, or when the run does not say which tools exist.
        """
        available = ctx.tools
        if not self._policies or not available:
            return ""
        return ", ".join(sorted(name for name in self._policies if name not in available))

    def _policy(self, name: str) -> ToolPolicy | None:
        """The tool's policy, or ``None`` when its calls run without asking."""
        if self._policies is None:
            return ToolPolicy()
        return self._policies.get(name)

    def _ask(
        self, name: str, args: dict[str, Any], policy: ToolPolicy
    ) -> tuple[str, dict[str, Any] | None]:
        """Asks and waits. Returns the approval, or the refusal the model reads instead."""
        fields = request_fields(name, args, policy, self.agent, self.ttl_seconds)
        try:
            started = time.monotonic()
            asked = self.client.ask(wait_seconds=self._hold(), **fields)
            answer = self.client.wait(asked, self._left(started))
        except VariantGateError as error:
            return NOT_ASKED.format(error=error), None
        if not is_allowed(answer):
            return NOT_APPROVED.format(status=answer.get("status", "unknown")), None
        if is_changed(answer):
            self._report(answer, "failed", NOT_DONE_AS_CHANGED)
            return CHANGED.format(summary=answer.get("approved_summary")), None
        return "", answer

    def _hold(self) -> int:
        """How long the first call may hold open: never past the agent's own timeout."""
        if self.timeout is None:
            return ASK_WAIT_SECONDS
        return max(0, min(ASK_WAIT_SECONDS, int(self.timeout)))

    def _left(self, started: float) -> float | None:
        if self.timeout is None:
            return None
        return max(0.0, self.timeout - (time.monotonic() - started))

    def _report(self, approval: Mapping[str, Any], outcome: str, note: str | None) -> None:
        """Records how the approved call went. Best effort: the tool's result matters more.

        The tool's own output is never sent: it may hold data the record should not keep.
        """
        with contextlib.suppress(VariantGateError):
            self.client.report_outcome(approval["id"], outcome, note)


def _policies(tools: Tools) -> dict[str, ToolPolicy] | None:
    if tools is None:
        return None
    if isinstance(tools, Mapping):
        return {
            name: ToolPolicy() if policy is True else policy
            for name, policy in tools.items()
            if policy is not False
        }
    if isinstance(tools, str):
        raise TypeError("tools takes a list of tool names, not one name")
    return {name: ToolPolicy() for name in tools}
