"""Approvals of a changed version: nothing is done unless the code accepts it."""

from typing import Any

import pytest

from cli_support import CliTest
from support import ApiTest, approved
from variantgate import ChangedApprovalError, Decision, NotApprovedError, approved_version

ASK = ["--action", "payment.refund", "--summary", "Refund 49.00 EUR"]


def changed(**fields: Any) -> Decision:
    return approved(changed=True, approved_summary="Refund 20.00 EUR", **fields)


class GuardingChanges(ApiTest):
    def test_the_action_never_runs_on_a_changed_approval(self) -> None:
        self.api.answer(changed(), changed())
        ran = []

        with pytest.raises(ChangedApprovalError):
            self.client.guard(lambda: ran.append(1), "payment.refund", "Refund 49 EUR")

        assert ran == []
        assert self.last_call().body["outcome"] == "failed"

    def test_a_changed_approval_is_a_kind_of_refusal(self) -> None:
        assert issubclass(ChangedApprovalError, NotApprovedError)

    def test_a_changed_approval_is_refused_even_when_it_cannot_be_recorded(self) -> None:
        self.api.answer(changed())

        with pytest.raises(ChangedApprovalError):
            self.client.wait_for_approval("payment.refund", "Refund 49 EUR")

    def test_an_answer_that_does_not_say_whether_it_changed_counts_as_changed(self) -> None:
        answer = dict(approved())
        del answer["changed"]
        self.api.answer(answer, answer)

        with pytest.raises(ChangedApprovalError):
            self.client.wait_for_approval("payment.refund", "Refund 49 EUR")

    def test_a_with_block_that_accepts_changes_reads_what_was_approved(self) -> None:
        self.api.answer(changed(), changed())
        ask = self.client.require_approval("payment.refund", "Refund 49", accept_changes=True)

        with ask as approval:
            summary = approval.decision["approved_summary"]

        assert summary == "Refund 20.00 EUR"

    def test_a_decorator_cannot_accept_changes(self) -> None:
        ask = self.client.require_approval("payment.refund", "Refund 49", accept_changes=True)

        with pytest.raises(TypeError, match="with"):
            ask(lambda: None)

    def test_the_approved_version_names_its_amount(self) -> None:
        version = approved_version(changed(approved_amount="20.00", currency="EUR"))

        assert version == '"Refund 20.00 EUR", for at most 20.00 EUR'


class CommandWithChanges(CliTest):
    def test_ask_exits_three_and_says_what_was_approved(self) -> None:
        self.api.answer(changed())

        assert self.variantgate("ask", *ASK) == 3
        assert 'Do only this, not what was asked: "Refund 20.00 EUR".' in self.errors()

    def test_run_never_runs_the_command_on_a_changed_approval(self) -> None:
        self.api.answer(changed(), changed())

        assert self.variantgate("run", *ASK, "--", "./refund.sh") == 3
        assert self.ran == []
        assert self.last_call().body["outcome"] == "failed"
