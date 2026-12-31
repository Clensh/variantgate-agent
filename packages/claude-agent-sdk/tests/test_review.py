import asyncio
from unittest.mock import AsyncMock, Mock

import pytest
from claude_agent_sdk import create_sdk_mcp_server
from variantgate import ApprovalClient, NotApprovedError

from variantgate_claude_agent_sdk import reviewed_tool
from variantgate_claude_agent_sdk.demo import describe, main, trial


@pytest.fixture
def reviewer():
    client = Mock(spec=ApprovalClient)
    client.wait_for_approval.return_value = dict(
        allowed=True,
        paused=False,
        status="approved",
        changed=False,
        summary="Publish D7",
        approved_summary="Publish D7",
        action="draft.publish",
    )
    return client


def draft(client, handler, formatter=lambda _: "Publish D7"):
    return reviewed_tool(
        "publish",
        "Publish a draft",
        {"draft": str},
        client=client,
        action="draft.publish",
        describe=formatter,
    )(handler)


@pytest.mark.parametrize(
    "change",
    [
        {"allowed": False},
        {"allowed": 1},
        {"paused": True},
        {"paused": None},
        {"status": "pending"},
        {"status": "expired"},
        {"status": "denied"},
        {"status": "withdrawn"},
        {"changed": True},
        {"changed": None},
        {"approved_summary": "Publish D8"},
        {"summary": "Publish D8"},
        {"action": "draft.delete"},
    ],
)
def test_mismatched_review_does_not_dispatch(reviewer, change):
    reviewer.wait_for_approval.return_value.update(change)
    handler = AsyncMock()
    result = asyncio.run(draft(reviewer, handler).handler({"draft": "D7"}))
    assert result["is_error"] is True
    handler.assert_not_awaited()


def test_an_sdk_tool_asks_again_on_each_call(reviewer):
    ask = reviewer.wait_for_approval
    ask.side_effect = [ask.return_value, NotApprovedError({"status": "denied"})]
    handler = AsyncMock(return_value={"content": []})
    publish = draft(reviewer, handler)
    assert create_sdk_mcp_server("notes", tools=[publish])["type"] == "sdk"
    args = {"draft": "D7"}
    assert asyncio.run(publish.handler(args)) == {"content": []}
    assert asyncio.run(publish.handler(args))["is_error"]
    handler.assert_awaited_once_with(args)
    assert ask.call_count == 2
    ask.assert_called_with("draft.publish", "Publish D7", ttl_seconds=120)


def test_review_and_caller_cannot_alter_the_dispatched_draft(reviewer):
    args = {"draft": {"id": "D7"}}

    def format_draft(copy):
        args["draft"]["id"] = "D8"
        copy["draft"]["id"] = "D9"
        return "Publish D7"

    handler = AsyncMock()
    asyncio.run(draft(reviewer, handler, format_draft).handler(args))
    handler.assert_awaited_once_with({"draft": {"id": "D7"}})


@pytest.mark.parametrize("summary", [None, "", " ", " padded ", 5])
def test_invalid_summary_stops_before_request(reviewer, summary):
    handler = AsyncMock()
    assert asyncio.run(draft(reviewer, handler, lambda _: summary).handler({}))["is_error"]
    reviewer.wait_for_approval.assert_not_called()
    handler.assert_not_awaited()


def test_an_unexpected_field_is_rejected_before_review(reviewer):
    handler = AsyncMock()
    args = {"draft": "D7", "destination": "external"}
    assert asyncio.run(draft(reviewer, handler, describe).handler(args))["is_error"]
    reviewer.wait_for_approval.assert_not_called()
    handler.assert_not_awaited()


def test_a_service_failure_is_private(reviewer, capsys):
    reviewer.wait_for_approval.side_effect = ConnectionError("private")
    assert not asyncio.run(trial(reviewer))
    output = capsys.readouterr().out
    assert "private" not in output
    assert "Review failed" in output


def test_a_handler_error_is_not_reported_as_a_denial(reviewer):
    handler = AsyncMock(side_effect=RuntimeError("after dispatch"))
    with pytest.raises(RuntimeError, match="after dispatch"):
        asyncio.run(draft(reviewer, handler).handler({"draft": "D7"}))
    handler.assert_awaited_once()


def test_the_default_cli_needs_no_key(monkeypatch, capsys):
    monkeypatch.setattr("sys.argv", ["demo"])
    monkeypatch.setattr("getpass.getpass", lambda _: pytest.fail("unexpected prompt"))
    assert main() == 0
    assert "change log: []" in capsys.readouterr().out


@pytest.mark.parametrize("answer", [" ", EOFError()])
def test_missing_key_exits_before_sending(monkeypatch, answer):
    monkeypatch.setattr("sys.argv", ["demo", "--inbox"])
    monkeypatch.setattr("getpass.getpass", Mock(side_effect=[answer]))
    monkeypatch.setattr(ApprovalClient, "wait_for_approval", lambda *a, **k: pytest.fail("sent"))
    assert main() == 2
