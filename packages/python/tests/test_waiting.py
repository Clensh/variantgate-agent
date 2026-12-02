import unittest

import pytest

from support import ApiTest, approved, decision, denied
from variantgate import ApprovalApiError, describe, is_allowed


class Waiting(ApiTest):
    def test_waiting_follows_a_pending_request_until_it_is_decided(self) -> None:
        self.api.answer(decision(), approved())

        result = self.client.wait(decision())

        assert result["status"] == "approved"
        assert len(self.api.calls) == 2

    def test_a_decided_request_is_returned_without_a_call(self) -> None:
        result = self.client.wait(denied())

        assert (result["status"], self.api.calls) == ("denied", [])

    def test_the_server_never_holds_a_call_longer_than_thirty_seconds(self) -> None:
        self.api.answer(approved())

        self.client.wait(decision(), timeout=600)

        assert self.last_call().path == "/v1/requests/req-1?wait_seconds=30"

    def test_the_last_check_waits_only_for_the_time_left(self) -> None:
        self.api.answer(approved())

        self.client.wait(decision(), timeout=7.2)

        assert self.last_call().path == "/v1/requests/req-1?wait_seconds=8"

    def test_a_request_still_pending_at_the_timeout_is_withdrawn(self) -> None:
        self.api.answer(decision(), decision(status="withdrawn"))
        self.api.on_call = lambda: setattr(self.clock, "time", self.clock.time + 30)

        result = self.client.wait(decision(), timeout=30)

        assert result["status"] == "withdrawn"
        assert self.last_call().path == "/v1/requests/req-1/withdraw"

    def test_a_request_decided_while_withdrawing_is_read_again(self) -> None:
        conflict = {"error": {"code": "conflict", "message": "Already decided."}}
        self.api.answer(conflict, status=409)
        self.api.answer(approved())

        result = self.client.wait(decision(), timeout=0)

        assert is_allowed(result)

    def test_other_errors_while_withdrawing_are_raised(self) -> None:
        self.api.answer({"error": {"code": "internal", "message": "x"}}, status=500)

        with pytest.raises(ApprovalApiError):
            self.client.wait(decision(), timeout=0)

    def test_a_past_expiry_ends_the_wait_at_once(self) -> None:
        self.api.answer(decision(status="expired"))

        self.client.wait(decision(expires_at="2000-01-01T00:00:00Z"))

        assert self.last_call().path == "/v1/requests/req-1/withdraw"

    def test_an_unreadable_expiry_waits_the_default_lifetime(self) -> None:
        self.api.answer(approved())

        self.client.wait(decision(expires_at="soon"))

        assert self.last_call().path == "/v1/requests/req-1?wait_seconds=30"


class Allowing(unittest.TestCase):
    def test_an_approval_with_allowed_true_may_be_acted_on(self) -> None:
        assert is_allowed(approved())

    def test_an_approval_while_paused_may_not_be_acted_on(self) -> None:
        assert not is_allowed(approved(paused=True))

    def test_an_approval_that_does_not_say_it_is_unpaused_may_not_be_acted_on(
        self,
    ) -> None:
        answer = dict(approved())
        del answer["paused"]
        assert not is_allowed(answer)  # type: ignore[arg-type]

    def test_allowed_on_a_request_that_is_not_approved_is_ignored(self) -> None:
        assert not is_allowed(decision(status="pending", allowed=True))

    def test_an_allowed_field_that_is_not_true_is_ignored(self) -> None:
        assert not is_allowed(approved(allowed="yes"))

    def test_a_denial_is_described_with_its_note(self) -> None:
        assert describe(denied(decision_note="too much")) == "denied (too much)"

    def test_a_paused_approval_is_described_as_paused(self) -> None:
        assert "paused" in describe(approved(paused=True))

    def test_an_approval_paused_for_one_agent_names_that_agent(self) -> None:
        decision = approved(paused=True, pause="agent")
        assert describe(decision) == "approved, but this agent is paused"
