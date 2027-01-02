import asyncio
import subprocess
import sys
from unittest.mock import Mock

import pytest
import ticket_server as desk
from fastmcp import Client
from fastmcp.exceptions import ToolError

ARGS = {"ticket": "T42"}
SUMMARY = "Close ticket T42 in this temporary MCP server"


def reviewer(**changes):
    client = Mock()
    client.wait_for_approval.return_value = {
        "action": "demo.ticket.close",
        "summary": SUMMARY,
        "approved_summary": SUMMARY,
        "allowed": True,
        "status": "approved",
        "paused": False,
        "changed": False,
    } | changes
    return client


async def attempt(client, args, *, refused):
    async with Client(desk.make_server(client)) as session:
        if refused:
            with pytest.raises(ToolError):
                await session.call_tool("close_ticket", args)
        else:
            await session.call_tool("close_ticket", args)
        return await desk.read_state(session)


def test_an_unchanged_approval_closes_the_ticket():
    client = reviewer()
    assert asyncio.run(attempt(client, ARGS, refused=False)) == "closed"
    client.wait_for_approval.assert_called_once_with("demo.ticket.close", SUMMARY, ttl_seconds=120)


@pytest.mark.parametrize(
    "change",
    [
        {"allowed": False},
        {"paused": True},
        {"changed": True},
        {"approved_summary": "Close T43"},
        {"status": "expired"},
        {"status": "pending"},
        {"status": "denied"},
    ],
)
def test_no_unchanged_approval_keeps_the_ticket_open(change):
    assert asyncio.run(attempt(reviewer(**change), ARGS, refused=True)) == "open"


def test_reviewer_outage_keeps_the_ticket_open():
    client = reviewer()
    client.wait_for_approval.side_effect = ConnectionError
    assert asyncio.run(attempt(client, ARGS, refused=True)) == "open"


@pytest.mark.parametrize("args", [{}, {"ticket": "T43"}, {**ARGS, "extra": True}])
def test_unexpected_arguments_stop_before_review(args):
    client = reviewer()
    assert asyncio.run(attempt(client, args, refused=True)) == "open"
    client.wait_for_approval.assert_not_called()


def run(*flags):
    return subprocess.run(
        [sys.executable, "-I", desk.__file__, *flags],
        env={},
        capture_output=True,
        text=True,
        timeout=12,
        check=False,
    )


def test_default_trial_observes_a_refusal_over_stdio():
    result = run()
    assert result.returncode == 0
    assert "Tool stopped. T42 is still open." in result.stdout


def test_live_server_requires_a_key():
    result = run("--serve")
    assert result.returncode == 2
    assert "requires VARIANTGATE_KEY" in result.stderr


def test_simulation_cannot_be_combined_with_live_service():
    assert run("--serve", "--simulate").returncode == 2
