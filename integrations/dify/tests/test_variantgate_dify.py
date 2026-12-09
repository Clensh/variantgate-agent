"""The tools' logic against a stand-in client: only an explicit yes is allowed."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest

from variantgate.errors import ApprovalApiError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from variantgate_dify import (
    SetupError,
    ask_and_wait,
    check_key,
    client_from,
    report,
    request_fields,
    summary_text,
    wait_minutes,
)

ASK = {"action": "refund.create", "summary": "Refund EUR 40 to order 1182"}


def decision(**fields: Any) -> dict[str, Any]:
    base = {"id": "r1", "status": "approved", "allowed": True, "paused": False}
    return {**base, "changed": False, "decided_by": "maya", **fields}


class Stand:
    def __init__(self, answer: Any = None, error: Exception | None = None) -> None:
        self.answer, self.error, self.asked, self.timeout = answer, error, None, None
        self.reported: tuple[Any, ...] | None = None

    def ask(self, action: str, summary: str, **request: Any) -> Any:
        if self.error:
            raise self.error
        self.asked = {"action": action, "summary": summary, **request}
        return {"id": "r1", "status": "pending"}

    def wait(self, decision: Any, timeout: float | None = None) -> Any:
        self.timeout = timeout
        return self.answer

    def check(self, request_id: str, wait_seconds: int = 0) -> Any:
        raise self.error  # type: ignore[misc]

    def report_outcome(self, request_id: str, outcome: Any, note: str | None = None) -> Any:
        if self.error:
            raise self.error
        self.reported = (request_id, outcome, note)


def test_an_explicit_approval_is_allowed() -> None:
    result = ask_and_wait(Stand(decision()), ASK)
    assert (result["allowed"], result["status"], result["decided_by"]) == (True, "approved", "maya")


def test_a_denial_is_not_allowed_and_says_why() -> None:
    result = ask_and_wait(
        Stand(decision(status="denied", allowed=False, decision_note="too much")), ASK
    )
    assert (result["allowed"], result["status"]) == (False, "denied")
    assert "too much" in result["reason"]


def test_a_request_nobody_decided_is_not_allowed() -> None:
    result = ask_and_wait(Stand(decision(status="withdrawn", allowed=False, decided_by=None)), ASK)
    assert (result["allowed"], result["status"]) == (False, "withdrawn")


def test_an_approval_of_a_changed_version_is_not_allowed() -> None:
    changed = decision(changed=True, approved_summary="Refund EUR 20", approved_amount="20.00")
    result = ask_and_wait(Stand(changed), ASK)
    assert (result["allowed"], result["status"], result["approved_amount"]) == (
        False,
        "changed",
        "20.00",
    )


def test_an_answer_that_does_not_say_it_is_unchanged_is_not_allowed() -> None:
    answer = decision()
    del answer["changed"]
    assert ask_and_wait(Stand(answer), ASK)["allowed"] is False


def test_allowed_true_while_paused_is_not_allowed() -> None:
    result = ask_and_wait(Stand(decision(paused=True)), ASK)
    assert (result["allowed"], result["status"]) == (False, "paused")


def test_an_api_that_cannot_be_reached_is_not_allowed() -> None:
    result = ask_and_wait(Stand(error=ApprovalApiError("down", "network", 0)), ASK)
    assert (result["allowed"], result["status"]) == (False, "error")


def test_a_missing_summary_asks_nothing() -> None:
    stand = Stand(decision())
    result = ask_and_wait(stand, {"action": "email.send"})
    assert (result["allowed"], result["status"], stand.asked) == (False, "invalid", None)


def test_the_amount_and_currency_reach_the_request() -> None:
    fields = request_fields({**ASK, "amount": 40.5, "currency": "eur"})
    assert (fields["amount"], fields["currency"]) == ("40.5", "EUR")


def test_the_wait_stays_between_one_and_nine_minutes() -> None:
    assert [wait_minutes({"wait_minutes": v}) for v in (0, 30, None, "x", 3)] == [1, 9, 5, 5, 3]


def test_the_tool_waits_the_minutes_it_was_given() -> None:
    stand = Stand(decision())
    ask_and_wait(stand, {**ASK, "wait_minutes": 2})
    assert stand.timeout == 100  # plus the 20 s the first ask already waited


def test_no_key_is_a_setup_error() -> None:
    with pytest.raises(SetupError):
        client_from({"agent_key": "  "})


def test_a_refused_key_fails_the_credential_check() -> None:
    with pytest.raises(SetupError):
        check_key(Stand(error=ApprovalApiError("no", "unauthorized", 401)))


def test_a_working_key_passes_the_credential_check() -> None:
    check_key(Stand(error=ApprovalApiError("not found", "not_found", 404)))


def test_an_outcome_is_recorded_with_its_note() -> None:
    stand = Stand()
    result = report(stand, {"request_id": "r1", "outcome": "succeeded", "note": "refund re_1"})
    assert (result["recorded"], stand.reported) == (True, ("r1", "succeeded", "refund re_1"))


def test_an_unknown_outcome_is_not_sent() -> None:
    stand = Stand()
    assert (
        report(stand, {"request_id": "r1", "outcome": "maybe"})["recorded"],
        stand.reported,
    ) == (False, None)


def test_the_line_for_the_model_ends_each_sentence() -> None:
    text = summary_text({"allowed": False, "reason": "Denied by maya: already refunded"})
    assert text == "NOT ALLOWED. Denied by maya: already refunded. Do not do it."


def test_a_changed_approval_is_recorded_as_not_done() -> None:
    stand = Stand(decision(changed=True, approved_summary="Refund EUR 20"))
    ask_and_wait(stand, ASK)
    assert (stand.reported or ())[:2] == ("r1", "failed")
