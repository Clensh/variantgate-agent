"""The middleware inside a real LangChain agent, sync and async."""

import asyncio

import pytest
from langchain_core.messages import ToolMessage
from langgraph.prebuilt.tool_node import ToolCallRequest
from variantgate import ConfigurationError

from langchain_variantgate import VariantGateMiddleware
from support import FakeApprovals, Ran, answer, call_request, invoice_agent, middleware


def test_an_agent_sends_the_invoice_after_an_approval() -> None:
    sent: list[str] = []

    invoice_agent(FakeApprovals(answer()), sent).invoke({"messages": [("user", "invoice ana")]})

    assert sent == ["ana@example.com"]


def test_an_agent_gets_the_refusal_as_the_tool_result_and_sends_nothing() -> None:
    sent: list[str] = []
    approvals = FakeApprovals(answer(status="denied", allowed=False))

    state = invoice_agent(approvals, sent).invoke({"messages": [("user", "invoice ana")]})

    tool_result = state["messages"][2]
    assert sent == []
    assert "did not approve" in tool_result.content


def test_an_async_agent_waits_for_the_same_approval() -> None:
    sent: list[str] = []
    agent = invoice_agent(FakeApprovals(answer()), sent)

    asyncio.run(agent.ainvoke({"messages": [("user", "invoice ana")]}))

    assert sent == ["ana@example.com"]


def test_an_async_denial_never_runs_the_tool() -> None:
    approvals = FakeApprovals(answer(status="denied", allowed=False))
    ran = Ran()

    async def handler(request: ToolCallRequest) -> ToolMessage:
        return ran(request)

    asyncio.run(middleware(approvals).awrap_tool_call(call_request(), handler))

    assert ran.count == 0


def test_an_async_tool_left_off_the_list_runs_without_asking() -> None:
    approvals = FakeApprovals()
    ran = Ran()

    async def handler(request: ToolCallRequest) -> ToolMessage:
        return ran(request)

    asyncio.run(middleware(approvals, ["other"]).awrap_tool_call(call_request(), handler))

    assert (ran.count, approvals.asked) == (1, [])


def test_an_async_tool_that_raises_is_recorded_as_failed() -> None:
    approvals = FakeApprovals()

    async def handler(request: ToolCallRequest) -> ToolMessage:
        raise ValueError

    with pytest.raises(ValueError):  # noqa: PT011
        asyncio.run(middleware(approvals).awrap_tool_call(call_request(), handler))

    assert approvals.outcomes == [("req_1", "failed", "ValueError")]


def test_without_a_key_the_middleware_refuses_to_start(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("VARIANTGATE_KEY", raising=False)

    with pytest.raises(ConfigurationError):
        VariantGateMiddleware()


def test_a_misspelled_tool_name_refuses_the_call_instead_of_running_it_unasked() -> None:
    sent: list[str] = []
    approvals = FakeApprovals(answer())

    state = invoice_agent(approvals, sent, ["send_invoise"]).invoke(
        {"messages": [("user", "invoice ana")]}
    )

    assert sent == []
    assert approvals.asked == []
    assert "send_invoise" in state["messages"][2].content


def test_a_misspelled_tool_name_refuses_the_call_when_run_async() -> None:
    sent: list[str] = []
    agent = invoice_agent(FakeApprovals(answer()), sent, ["send_invoise"])

    asyncio.run(agent.ainvoke({"messages": [("user", "invoice ana")]}))

    assert sent == []


def test_listed_names_that_all_exist_are_asked_about_as_usual() -> None:
    sent: list[str] = []

    invoice_agent(FakeApprovals(answer()), sent, ["send_invoice"]).invoke(
        {"messages": [("user", "invoice ana")]}
    )

    assert sent == ["ana@example.com"]
