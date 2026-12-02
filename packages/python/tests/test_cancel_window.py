from datetime import datetime, timezone
from typing import Any

import pytest

from support import ApiTest, approved, decision
from variantgate import Decision, NotApprovedError, describe, in_cancel_window

START = 1_790_000_000.0
"""Where the fake clock starts: 2026-09-21 14:13:20 UTC."""


def _at(seconds: float) -> str:
    return datetime.fromtimestamp(START + seconds, timezone.utc).isoformat()


def held(**fields: Any) -> Decision:
    """An approval in its cancel window, going ahead ten minutes from the start."""
    return approved(allowed=False, acts_at=_at(600), **fields)


class WaitingThroughAWindow(ApiTest):
    def test_an_approval_in_its_window_is_followed_until_it_is_allowed(self) -> None:
        self.api.answer(held(), approved())

        result = self.client.wait(held())

        assert result["allowed"] is True
        assert len(self.api.calls) == 2

    def test_the_window_not_the_expiry_bounds_the_wait(self) -> None:
        self.api.answer(approved())

        self.client.wait(held(expires_at=_at(-60)))

        assert self.last_call().path == "/v1/requests/req-1?wait_seconds=30"

    def test_an_approval_still_in_its_window_at_the_timeout_is_withdrawn(self) -> None:
        self.api.answer(decision(status="withdrawn"))

        result = self.client.wait(held(), timeout=0)

        assert result["status"] == "withdrawn"
        assert self.last_call().path == "/v1/requests/req-1/withdraw"

    def test_a_withdrawn_approval_still_says_when_it_would_have_gone_ahead(self) -> None:
        self.api.answer(decision(status="withdrawn"))

        result = self.client.wait(held(), timeout=0)

        assert "would have gone ahead only at 14:23 UTC" in describe(result)

    def test_an_approval_whose_window_ended_before_the_withdrawal_is_read_again(
        self,
    ) -> None:
        self.api.answer({"error": {"code": "already_decided", "message": "no"}}, status=409)
        self.api.answer(approved())

        result = self.client.wait(held(), timeout=0)

        assert result["allowed"] is True

    def test_the_api_not_this_clock_says_when_the_window_is_over(self) -> None:
        self.api.answer(held(), approved())
        self.clock.time = START + 660

        result = self.client.wait(held())

        assert (result["allowed"], len(self.api.calls)) == (True, 2)

    def test_an_unreadable_expiry_does_not_keep_a_pending_wait_going(self) -> None:
        self.api.answer(decision(), decision(status="withdrawn"))
        self.api.on_call = lambda: setattr(self.clock, "time", self.clock.time + 10_000)

        self.client.wait(decision(expires_at="soon"))

        assert self.last_call().path == "/v1/requests/req-1/withdraw"

    def test_a_cancelled_approval_ends_the_wait(self) -> None:
        self.api.answer(decision(status="denied", cancelled_by="bo@example.com"))

        result = self.client.wait(held())

        assert result["status"] == "denied"

    def test_a_paused_approval_in_its_window_is_not_waited_on(self) -> None:
        assert not in_cancel_window(held(paused=True))

    def test_the_guarded_action_never_runs_inside_the_window(self) -> None:
        self.api.answer(held(), held(), held())
        self.api.on_call = lambda: setattr(self.clock, "time", self.clock.time + 30)
        ran = []

        with pytest.raises(NotApprovedError, match="Not allowed yet"):
            self.client.guard(lambda: ran.append(1), "payment.refund", "Refund", timeout=30)

        assert ran == []


class DescribingAWindow(ApiTest):
    def test_an_approval_in_its_window_says_when_it_goes_ahead(self) -> None:
        text = describe(held())

        assert text.startswith("approved, but it goes ahead only at 14:23 UTC")

    def test_a_cancelled_approval_says_who_cancelled_it(self) -> None:
        cancelled = decision(status="denied", cancelled_by="bo@example.com")

        assert describe(cancelled) == "cancelled by bo@example.com during its cancel window"

    def test_a_window_whose_time_cannot_be_read_names_its_end(self) -> None:
        text = describe(approved(allowed=False, acts_at="soon"))

        assert "goes ahead only at the end of its cancel window" in text
