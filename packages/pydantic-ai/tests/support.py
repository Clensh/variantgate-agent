"""A scripted stand-in for the approvals client, a scripted model, and helpers."""

from __future__ import annotations

from typing import Any

from pydantic_ai import Agent, ModelRetry
from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    TextPart,
    ToolCallPart,
)
from pydantic_ai.models.function import AgentInfo, FunctionModel
from variantgate import ApprovalApiError

from pydantic_ai_variantgate import VariantGateCapability

ANA = {"to": "ana@example.com", "total": "120.00"}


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


def scripted(*calls: tuple[str, dict[str, Any]]) -> FunctionModel:
    """A model that makes these tool calls in its first turn, then repeats what it was told."""

    def respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        if len(messages) == 1:
            return ModelResponse(parts=[ToolCallPart(name, args) for name, args in calls])
        told = [_content(part) for part in _last_request(messages).parts]
        return ModelResponse(parts=[TextPart(" | ".join(told))])

    return FunctionModel(respond)


def _last_request(messages: list[ModelMessage]) -> ModelRequest:
    last = messages[-1]
    assert isinstance(last, ModelRequest)
    return last


def _content(part: Any) -> str:
    return str(getattr(part, "content", ""))


class Shop:
    """Tools that record what they did, so a test sees whether a call really ran."""

    def __init__(self, error: Exception | None = None) -> None:
        self.sent: list[str] = []
        self.searched: list[str] = []
        self.error = error

    def agent(self, capability: VariantGateCapability, *calls: tuple[str, dict[str, Any]]) -> Agent:
        agent = Agent(scripted(*calls), capabilities=[capability])

        @agent.tool_plain
        def send_invoice(to: str, total: str) -> str:
            """Email an invoice."""
            if self.error is not None:
                raise self.error
            self.sent.append(to)
            return f"sent to {to}"

        @agent.tool_plain
        def search_docs(query: str) -> str:
            """Search the docs."""
            self.searched.append(query)
            return "found"

        return agent


def gate(approvals: FakeApprovals, tools: Any = None, **options: Any) -> VariantGateCapability:
    return VariantGateCapability(tools, client=approvals, **options)


def retry_once() -> ModelRetry:
    return ModelRetry("try another address")
