import asyncio
from unittest.mock import Mock

import pytest
from agents import function_tool
from variantgate import ApprovalApiError, ApprovalClient, NotApprovedError

from variantgate_openai_agents import require_approval
from variantgate_openai_agents.demo import describe, trial


def approved(action, summary, *, ttl_seconds):
    assert ttl_seconds == 120
    return dict(
        action=action,
        summary=summary,
        approved_summary=summary,
        status="approved",
        allowed=True,
        paused=False,
        changed=False,
    )


@pytest.mark.parametrize(
    "change",
    [
        {"allowed": False},
        {"allowed": 1},
        {"status": "pending"},
        {"status": "denied"},
        {"status": "expired"},
        {"status": "withdrawn"},
        {"paused": True},
        {"paused": None},
        {"changed": True},
        {"changed": None},
        {"action": "different"},
        {"summary": "different"},
        {"approved_summary": "different"},
    ],
)
def test_unusable_answer_creates_no_labels(change):
    client = Mock(spec=ApprovalClient)
    client.wait_for_approval.side_effect = lambda *a, **kw: approved(*a, **kw) | change
    assert asyncio.run(trial(client, "B29")) == []


def test_each_call_needs_its_own_answer():
    client = Mock(spec=ApprovalClient)

    def answer(action, summary, **kw):
        if "A17" in summary:
            raise NotApprovedError({"status": "denied"})
        return approved(action, summary, **kw)

    client.wait_for_approval.side_effect = answer
    assert asyncio.run(trial(client)) == ["B29"]
    assert client.wait_for_approval.call_count == 2


def test_offline_choice_is_specific_to_one_order():
    assert asyncio.run(trial(None, "A17")) == ["A17"]


def test_other_input_is_not_an_offline_approval():
    assert asyncio.run(trial(None, "yes")) == []


@pytest.mark.parametrize("arguments", ['{"order":"A17","extra":true}', '{"order":"C"}', "[]"])
def test_unexpected_label_input_is_refused(arguments):
    with pytest.raises(ValueError):
        describe(arguments)


def guarded(client, calls, summary="Record label"):
    @function_tool(needs_approval=True)
    async def record() -> str:
        calls.append("called")
        return "recorded"

    return require_approval(record, client=client, action="demo.label", describe=lambda _: summary)


def test_native_approval_is_still_required():
    assert guarded(Mock(), []).needs_approval is True


def test_api_failure_prevents_the_call():
    client = Mock(spec=ApprovalClient)
    client.wait_for_approval.side_effect = ApprovalApiError("Unavailable", "network", 0)
    calls = []
    with pytest.raises(ApprovalApiError):
        asyncio.run(guarded(client, calls).on_invoke_tool(Mock(), "{}"))
    assert calls == []


def test_blank_description_stops_before_submission():
    client = Mock(spec=ApprovalClient)
    with pytest.raises(ValueError):
        asyncio.run(guarded(client, [], " ").on_invoke_tool(Mock(), "{}"))
    client.wait_for_approval.assert_not_called()
