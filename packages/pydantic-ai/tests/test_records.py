"""How an approved call is recorded, and what never reaches VariantGate."""

from typing import Any

import pytest
from pydantic import BaseModel
from pydantic_ai import Agent
from pydantic_ai.messages import ModelMessage, ModelResponse, ToolCallPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from variantgate import ApprovalApiError, ConfigurationError

from pydantic_ai_variantgate import VariantGateCapability
from support import ANA, FakeApprovals, Shop, gate, retry_once

INVOICE = ("send_invoice", ANA)


def test_a_tool_that_raises_is_recorded_as_failed_and_the_error_goes_on() -> None:
    approvals = FakeApprovals()
    shop = Shop(error=RuntimeError("card declined"))

    with pytest.raises(RuntimeError, match="card declined"):
        shop.agent(gate(approvals), INVOICE).run_sync("go")

    assert approvals.outcomes == [("req_1", "failed", "card declined")]


def test_a_tool_that_asks_the_model_to_retry_is_recorded_as_failed() -> None:
    approvals = FakeApprovals()
    shop = Shop(error=retry_once())

    result = shop.agent(gate(approvals), INVOICE).run_sync("go")

    assert "try another address" in result.output
    assert approvals.outcomes[0][1] == "failed"


def test_an_outcome_that_cannot_be_recorded_does_not_hide_the_tool_result() -> None:
    approvals = FakeApprovals()

    def broken(*args: Any, **kwargs: Any) -> Any:
        raise ApprovalApiError("gone", "unreachable", 0)

    approvals.report_outcome = broken  # type: ignore[method-assign]
    shop = Shop()

    result = shop.agent(gate(approvals), INVOICE).run_sync("go")

    assert result.output == "sent to ana@example.com"


def test_the_tool_output_is_never_sent_with_the_outcome() -> None:
    approvals = FakeApprovals()

    Shop().agent(gate(approvals), INVOICE).run_sync("go")

    assert "sent to" not in str(approvals.outcomes)


class Invoice(BaseModel):
    to: str


def test_the_final_structured_answer_is_never_held_for_approval() -> None:
    approvals = FakeApprovals()

    def respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        output_tool = info.output_tools[0].name
        return ModelResponse(parts=[ToolCallPart(output_tool, {"to": "ana@example.com"})])

    agent = Agent(FunctionModel(respond), output_type=Invoice, capabilities=[gate(approvals)])

    assert agent.run_sync("go").output == Invoice(to="ana@example.com")
    assert approvals.asked == []


def test_without_a_key_the_capability_refuses_to_start(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("VARIANTGATE_KEY", raising=False)

    with pytest.raises(ConfigurationError):
        VariantGateCapability()


def test_an_agent_spec_can_name_the_capability_and_its_tools(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("VARIANTGATE_KEY", "vg_spec_test")
    spec = {
        "model": "test",
        "capabilities": [
            {"VariantGateCapability": {"tools": ["send_invoice"], "agent": "billing"}}
        ],
    }

    agent = Agent.from_spec(spec, custom_capability_types=[VariantGateCapability])

    assert "VariantGateCapability" in repr(agent.root_capability)
