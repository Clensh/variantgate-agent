import asyncio
from unittest.mock import Mock

import pytest
from fastmcp import Client, FastMCP
from fastmcp.exceptions import ToolError
from fastmcp.server.middleware import MiddlewareContext
from mcp_types import CallToolRequestParams
from variantgate import ApprovalClient, NotApprovedError

from variantgate_fastmcp import ApprovalMiddleware, Review
from variantgate_fastmcp.demo import Offline, describe, trial


def approve(action, summary, *, ttl_seconds):
    assert ttl_seconds == 120
    return {
        "action": action,
        "summary": summary,
        "approved_summary": summary,
        "status": "approved",
        "allowed": True,
        "paused": False,
        "changed": False,
    }


@pytest.mark.parametrize(
    "change",
    [
        {"allowed": False},
        {"allowed": 1},
        {"status": "pending"},
        {"status": "expired"},
        {"status": "denied"},
        {"paused": True},
        {"paused": None},
        {"changed": True},
        {"changed": None},
        {"action": "other"},
        {"approved_summary": "other"},
        {"summary": "other"},
    ],
)
def test_inconsistent_decision_leaves_ticket_open(change):
    reviewer = Mock(spec=ApprovalClient)
    reviewer.wait_for_approval.side_effect = lambda *a, **kw: approve(*a, **kw) | change
    assert not asyncio.run(trial(reviewer))


def test_unavailable_reviewer_leaves_ticket_open():
    assert not asyncio.run(trial(Offline()))


@pytest.mark.parametrize("args", [{}, {"ticket": "T43"}, {"ticket": "T42", "extra": True}])
def test_demo_refuses_unexpected_input(args):
    with pytest.raises(ValueError):
        describe(args)


def setup_server(reviewer, calls, policies):
    server = FastMCP("Queue")

    @server.tool
    def move(queue: str) -> str:
        calls.append(queue)
        return queue

    server.add_middleware(ApprovalMiddleware(reviewer, policies))
    return server


def test_a_second_call_needs_a_fresh_approval():
    calls = []
    reviewer = Mock(spec=ApprovalClient)
    reviewer.wait_for_approval.side_effect = [
        approve("queue.move", "Move to A", ttl_seconds=120),
        NotApprovedError({"status": "denied"}),
    ]
    server = setup_server(reviewer, calls, {"move": Review("queue.move", lambda a: "Move to A")})

    async def invoke():
        async with Client(server) as client:
            assert [tool.name for tool in await client.list_tools()] == ["move"]
            await client.call_tool("move", {"queue": "A"})
            with pytest.raises(ToolError, match="stopped"):
                await client.call_tool("move", {"queue": "A"})

    asyncio.run(invoke())
    assert calls == ["A"]
    assert reviewer.wait_for_approval.call_count == 2


@pytest.mark.parametrize("description", [None, "", " ", " untrimmed", 42])
def test_missing_policy_or_invalid_description_stops_before_review(description):
    reviewer = Mock(spec=ApprovalClient)
    calls = []
    policies = {} if description is None else {"move": Review("queue.move", lambda _: description)}
    server = setup_server(reviewer, calls, policies)
    with pytest.raises(ToolError):
        asyncio.run(server.call_tool("move", {"queue": "A"}))
    assert calls == []
    reviewer.wait_for_approval.assert_not_called()


def test_description_failure_does_not_disclose_arguments():
    def invalid(args):
        raise ValueError(args["queue"])

    server = setup_server(Offline(), [], {"move": Review("queue.move", invalid)})
    with pytest.raises(ToolError) as error:
        asyncio.run(server.call_tool("move", {"queue": "private"}))
    assert "private" not in str(error.value)


def test_nested_arguments_are_isolated_during_review():
    message = CallToolRequestParams(name="move", arguments={"queues": ["A"]})
    reviewer = Mock(spec=ApprovalClient)

    def review(action, summary, **kwargs):
        message.arguments["queues"].append("B")
        return approve(action, summary, **kwargs)

    def describe_move(args):
        assert args["queues"] == ["A"]
        args["queues"].append("C")
        return "Move to A"

    async def dispatch(context):
        return context.message.arguments

    reviewer.wait_for_approval.side_effect = review
    gate = ApprovalMiddleware(reviewer, {"move": Review("queue.move", describe_move)})
    context = MiddlewareContext(message=message)
    assert asyncio.run(gate.on_call_tool(context, dispatch)) == {"queues": ["A"]}
