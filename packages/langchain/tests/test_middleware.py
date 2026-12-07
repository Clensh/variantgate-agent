"""What the middleware does with each answer VariantGate can give."""

import pytest
from langchain_core.messages import ToolMessage

from support import FakeApprovals, Ran, answer, call_request, middleware, text


def test_an_approved_call_runs_and_is_recorded_as_succeeded() -> None:
    approvals = FakeApprovals(answer())
    ran = Ran()

    result = middleware(approvals).wrap_tool_call(call_request(), ran)

    assert ran.count == 1
    assert text(result) == "ok"
    assert approvals.outcomes == [("req_1", "succeeded", None)]


def test_a_denied_call_never_runs_and_the_model_reads_why() -> None:
    approvals = FakeApprovals(answer(status="denied", allowed=False))
    ran = Ran()

    result = middleware(approvals).wrap_tool_call(call_request(), ran)

    assert ran.count == 0
    assert isinstance(result, ToolMessage)
    assert result.status == "error"
    assert "did not approve" in text(result)
    assert "denied" in text(result)


def test_an_expired_request_never_runs_the_tool() -> None:
    approvals = FakeApprovals(answer(status="expired", allowed=False))
    ran = Ran()

    middleware(approvals).wrap_tool_call(call_request(), ran)

    assert ran.count == 0


def test_an_approval_without_allowed_true_never_runs_the_tool() -> None:
    approvals = FakeApprovals(answer(status="approved", allowed=False, paused=True))
    ran = Ran()

    middleware(approvals).wrap_tool_call(call_request(), ran)

    assert ran.count == 0


def test_an_approval_of_a_changed_version_does_not_run_and_is_recorded_as_not_done() -> None:
    approvals = FakeApprovals(answer(changed=True, approved_summary="Invoice bob only"))
    ran = Ran()

    result = middleware(approvals).wrap_tool_call(call_request(), ran)

    assert ran.count == 0
    assert "Invoice bob only" in text(result)
    assert approvals.outcomes[0][1] == "failed"


def test_an_api_that_cannot_be_reached_keeps_the_tool_from_running() -> None:
    approvals = FakeApprovals(fail=True)
    ran = Ran()

    result = middleware(approvals).wrap_tool_call(call_request(), ran)

    assert ran.count == 0
    assert "could not be asked" in text(result)


def test_a_tool_that_returns_an_error_is_recorded_as_failed() -> None:
    approvals = FakeApprovals()
    failing = ToolMessage(content="boom", tool_call_id="call_1", status="error")

    middleware(approvals).wrap_tool_call(call_request(), Ran(failing))

    assert approvals.outcomes == [("req_1", "failed", "the tool returned an error")]


def test_a_tool_that_raises_is_recorded_as_failed_and_the_error_goes_on() -> None:
    approvals = FakeApprovals()

    with pytest.raises(RuntimeError, match="card declined"):
        middleware(approvals).wrap_tool_call(
            call_request(), Ran(error=RuntimeError("card declined"))
        )

    assert approvals.outcomes == [("req_1", "failed", "card declined")]


def test_the_wait_ends_when_the_agent_says() -> None:
    approvals = FakeApprovals()

    middleware(approvals, timeout=120).wrap_tool_call(call_request(), Ran())

    assert approvals.asked[0]["wait_seconds"] == 30
    assert 119 < (approvals.waits[0] or 0) <= 120


def test_a_short_timeout_also_bounds_the_first_call() -> None:
    approvals = FakeApprovals()

    middleware(approvals, timeout=4).wrap_tool_call(call_request(), Ran())

    assert approvals.asked[0]["wait_seconds"] == 4


def test_without_a_timeout_the_agent_waits_until_the_request_expires() -> None:
    approvals = FakeApprovals()

    middleware(approvals).wrap_tool_call(call_request(), Ran())

    assert approvals.waits == [None]
