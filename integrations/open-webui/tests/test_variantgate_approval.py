"""The Open WebUI tool against a stand-in client: only an explicit yes reads ALLOWED."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path
from typing import Any

import pytest
from variantgate.errors import ApprovalApiError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from variantgate_approval import Tools, ask_and_wait, request_fields

FIELDS = {"action": "email.send", "summary": "Send the offer to ana@example.com"}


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

    def wait(self, asked: Any, timeout: float | None = None) -> Any:
        self.timeout = timeout
        return self.answer

    def report_outcome(self, request_id: str, outcome: Any, note: str | None = None) -> Any:
        self.reported = (request_id, outcome, note)


def test_an_explicit_approval_reads_allowed() -> None:
    text = ask_and_wait(Stand(decision()), FIELDS, 5)

    assert text.startswith("ALLOWED. Approved by maya.")


def test_a_denial_reads_not_allowed_with_the_note() -> None:
    denied = decision(status="denied", allowed=False, decision_note="wrong price")

    text = ask_and_wait(Stand(denied), FIELDS, 5)

    assert text == "NOT ALLOWED. Denied by maya: wrong price. Do not do it."


def test_no_answer_in_time_reads_not_allowed() -> None:
    withdrawn = decision(status="withdrawn", allowed=False, decided_by=None)

    text = ask_and_wait(Stand(withdrawn), FIELDS, 1)

    assert text.startswith("NOT ALLOWED. Nobody decided within 1 minute")


def test_a_changed_approval_is_not_allowed_and_recorded_as_not_done() -> None:
    changed = decision(changed=True, approved_summary="Send it without the discount")
    stand = Stand(changed)

    text = ask_and_wait(stand, FIELDS, 5)

    assert text.startswith("NOT ALLOWED. maya approved only a changed version")
    assert stand.reported is not None and stand.reported[:2] == ("r1", "failed")


def test_an_allowed_answer_while_paused_is_not_allowed() -> None:
    text = ask_and_wait(Stand(decision(paused=True)), FIELDS, 5)

    assert text.startswith("NOT ALLOWED.")


def test_an_answer_that_does_not_say_unchanged_is_not_allowed() -> None:
    text = ask_and_wait(Stand(decision(changed=None)), FIELDS, 5)

    assert text.startswith("NOT ALLOWED.")


def test_an_unreachable_or_refused_api_reads_not_allowed() -> None:
    refused = ApprovalApiError("unauthorized", "unauthorized", 401)

    text = ask_and_wait(Stand(error=refused), FIELDS, 5)

    assert text.startswith("NOT ALLOWED. VariantGate could not be asked")


def test_the_first_wait_counts_toward_the_minutes_set() -> None:
    stand = Stand(decision())

    ask_and_wait(stand, FIELDS, 5)

    assert stand.timeout == 280


def test_a_request_without_a_summary_is_refused() -> None:
    with pytest.raises(ValueError, match="action and summary"):
        request_fields("email.send", "  ")


def test_amount_and_currency_are_sent_for_amount_rules() -> None:
    fields = request_fields("invoice.pay", "Pay invoice 88", amount="40.00", currency="eur")

    assert (fields["amount"], fields["currency"]) == ("40.00", "EUR")


def test_without_a_key_the_tool_refuses_and_says_where_to_add_one() -> None:
    text = asyncio.run(Tools().ask_for_approval("email.send", "Send it"))

    assert text.startswith("NOT ALLOWED. VariantGate has no agent key yet")


def test_a_wait_longer_than_thirty_minutes_cannot_be_set() -> None:
    with pytest.raises(ValueError):
        Tools.Valves(wait_minutes=31)
