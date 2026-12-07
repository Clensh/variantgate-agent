"""A scripted stand-in for the approvals client, a scripted model, and helpers."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from langchain.agents import create_agent
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage, ToolMessage
from langchain_core.tools import BaseTool, tool
from langgraph.prebuilt.tool_node import ToolCallRequest
from variantgate import ApprovalApiError

from langchain_variantgate import VariantGateMiddleware

CALL_ID = "call_1"


def answer(**fields: Any) -> dict[str, Any]:
    """A decided request as the API sends it: approved and allowed unless the test says."""
    base: dict[str, Any] = {
        "id": "req_1",
        "status": "approved",
        "allowed": True,
        "paused": False,
        "changed": False,
        "approved_summary": "as asked",
    }
    return {**base, **fields}


class FakeApprovals:
    """Answers every ask with one scripted decision and records what it was told."""

    def __init__(self, decision: dict[str, Any] | None = None, *, fail: bool = False) -> None:
        self.decision = decision if decision is not None else answer()
        self.fail = fail
        self.asked: list[dict[str, Any]] = []
        self.waits: list[float | None] = []
        self.outcomes: list[tuple[str, Any, str | None]] = []

    def ask(self, action: str, summary: str, **request: Any) -> Any:
        if self.fail:
            raise ApprovalApiError("connection refused", "unreachable", 0)
        self.asked.append({"action": action, "summary": summary, **request})
        return {"id": "req_1", "status": "pending"}

    def wait(self, decision: Any, timeout: float | None = None) -> Any:
        self.waits.append(timeout)
        return self.decision

    def report_outcome(self, request_id: str, outcome: Any, note: str | None = None) -> Any:
        self.outcomes.append((request_id, outcome, note))
        return {}


class Ran:
    """Counts how often the tool really ran."""

    def __init__(self, result: Any = "ok", error: Exception | None = None) -> None:
        self.count = 0
        self.result = result
        self.error = error

    def __call__(self, request: ToolCallRequest) -> ToolMessage:
        self.count += 1
        if self.error is not None:
            raise self.error
        if isinstance(self.result, ToolMessage):
            return self.result
        return ToolMessage(content=self.result, tool_call_id=CALL_ID, name="send_invoice")


def call_request(name: str = "send_invoice", args: dict[str, Any] | None = None) -> Any:
    """A tool call request as the agent's tool node builds it."""
    call = {"name": name, "args": args or {"to": "ana@example.com"}, "id": CALL_ID}
    return ToolCallRequest(tool_call=call, tool=None, state={}, runtime=None)  # type: ignore[arg-type]


def middleware(
    approvals: FakeApprovals, tools: Any = None, **options: Any
) -> VariantGateMiddleware:
    return VariantGateMiddleware(tools, client=approvals, **options)


class ScriptedModel(GenericFakeChatModel):
    """Answers from a script and accepts any tools, so a real agent can run on it."""

    def bind_tools(self, tools: Sequence[Any], **kwargs: Any) -> Any:
        return self


def invoice_agent(approvals: FakeApprovals, sent: list[str], tools_to_ask: Any = None) -> Any:
    """A real LangChain agent whose model asks to send one invoice, then answers."""

    @tool
    def send_invoice(to: str) -> str:
        """Email an invoice."""
        sent.append(to)
        return "sent"

    tools: list[BaseTool] = [send_invoice]
    script = iter(
        [
            AIMessage(
                content="",
                tool_calls=[
                    {"name": "send_invoice", "args": {"to": "ana@example.com"}, "id": CALL_ID}
                ],
            ),
            AIMessage(content="done"),
        ]
    )
    model = ScriptedModel(messages=script)
    return create_agent(model, tools=tools, middleware=[middleware(approvals, tools_to_ask)])


def text(result: Any) -> str:
    """The content of the tool message a wrapped call returned."""
    assert isinstance(result, ToolMessage)
    return str(result.content)
