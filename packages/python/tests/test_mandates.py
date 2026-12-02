from typing import Any

import pytest

from support import ApiTest, decision
from variantgate import is_granted

TERMS: dict[str, Any] = {"uses": 10, "minutes": 60, "total": "200.00", "total_currency": "EUR"}


def mandate(granted: bool, status: str) -> Any:
    return decision(status=status, mandate={**TERMS, "granted": granted})


ASK: dict[str, Any] = {
    "uses": 10,
    "minutes": 60,
    "total": "200",
    "run": "chat-81",
    "amount": "40",
    "currency": "EUR",
}


def test_only_a_granted_approval_counts_as_granted() -> None:
    assert is_granted(mandate(True, "approved"))
    assert not is_granted(mandate(False, "denied"))
    assert not is_granted(decision(status="approved", allowed=True))


class AskingForAMandate(ApiTest):
    def test_the_bounds_are_sent_as_the_mandate(self) -> None:
        self.api.answer(mandate(True, "approved"))

        self.client.request_mandate("refund.create", "Refund order 1042", **ASK)

        body = self.last_call().body
        assert body["mandate"] == {"uses": 10, "minutes": 60, "total": "200", "currency": "EUR"}
        assert (body["run"], body["amount"]) == ("chat-81", "40")

    def test_a_mandate_without_a_total_sends_no_currency(self) -> None:
        self.api.answer(mandate(True, "approved"))

        self.client.request_mandate("ticket.close", "Close", uses=5, minutes=30, run="j")

        assert self.last_call().body["mandate"] == {"uses": 5, "minutes": 30}

    def test_the_total_may_have_its_own_currency(self) -> None:
        self.api.answer(mandate(True, "approved"))

        self.client.request_mandate("refund.create", "Refund", total_currency="USD", **ASK)

        assert self.last_call().body["mandate"]["currency"] == "USD"

    def test_a_wait_of_its_own_is_refused_before_asking(self) -> None:
        with pytest.raises(TypeError):
            self.client.request_mandate("refund.create", "Refund", wait_seconds=5, **ASK)

        assert self.api.calls == []

    def test_a_granted_mandate_is_granted(self) -> None:
        self.api.answer(mandate(True, "approved"))

        answer = self.client.request_mandate("refund.create", "Refund", **ASK)

        assert answer.granted
        assert answer.request["allowed"] is False

    def test_a_denied_mandate_is_not_granted(self) -> None:
        self.api.answer(mandate(False, "denied"))

        answer = self.client.request_mandate("refund.create", "Refund", **ASK)

        assert not answer.granted

    def test_a_pending_mandate_is_waited_for(self) -> None:
        self.api.answer(mandate(False, "pending"), mandate(True, "approved"))

        answer = self.client.request_mandate("refund.create", "Refund", **ASK)

        assert answer.granted
        assert len(self.api.calls) == 2
