"""What is recorded after an approved call, and what is never in the way."""

import asyncio

import pytest
from langchain_core.messages import ToolMessage
from langgraph.errors import GraphInterrupt
from langgraph.prebuilt.tool_node import ToolCallRequest
from variantgate import ApprovalApiError

from support import FakeApprovals, Ran, call_request, middleware, text


class Unrecordable(FakeApprovals):
    def report_outcome(self, request_id: str, outcome: object, note: object = None) -> object:
        raise ApprovalApiError("down", "unreachable", 0)


def test_an_outcome_that_cannot_be_recorded_does_not_hide_the_tool_result() -> None:
    result = middleware(Unrecordable()).wrap_tool_call(call_request(), Ran("sent"))

    assert text(result) == "sent"


def test_an_interrupt_inside_an_approved_tool_passes_through_unrecorded() -> None:
    approvals = FakeApprovals()

    with pytest.raises(GraphInterrupt):
        middleware(approvals).wrap_tool_call(call_request(), Ran(error=GraphInterrupt()))

    assert approvals.outcomes == []


def test_an_async_interrupt_passes_through_unrecorded() -> None:
    approvals = FakeApprovals()

    async def handler(request: ToolCallRequest) -> ToolMessage:
        raise GraphInterrupt

    with pytest.raises(GraphInterrupt):
        asyncio.run(middleware(approvals).awrap_tool_call(call_request(), handler))

    assert approvals.outcomes == []


def test_the_tool_output_is_never_sent_with_the_outcome() -> None:
    approvals = FakeApprovals()

    middleware(approvals).wrap_tool_call(call_request(), Ran("IBAN DE89 3704 0044"))

    assert approvals.outcomes == [("req_1", "succeeded", None)]
