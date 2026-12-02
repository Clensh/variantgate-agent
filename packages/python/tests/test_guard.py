import asyncio
import os
from collections.abc import Callable
from unittest import mock

import pytest

import variantgate
from support import KEY, ApiTest, approved, denied
from variantgate import ApprovalApiError, NotApprovedError


class Guarding(ApiTest):
    def test_the_action_runs_after_an_approval_and_its_result_is_reported(self) -> None:
        self.api.answer(approved(), approved())

        result = self.client.guard(lambda: "refund re_1", "payment.refund", "Refund 49 EUR")

        assert result == "refund re_1"
        assert self.last_call().body == {"note": "refund re_1", "outcome": "succeeded"}

    def test_the_action_never_runs_when_denied(self) -> None:
        self.api.answer(denied())
        ran = []

        with pytest.raises(NotApprovedError) as raised:
            self.client.guard(lambda: ran.append(1), "payment.refund", "Refund 49 EUR")

        assert (ran, raised.value.decision["status"]) == ([], "denied")

    def test_the_action_never_runs_when_the_api_fails(self) -> None:
        self.api.answer({"error": {"code": "internal", "message": "x"}}, status=500)
        ran = []

        with pytest.raises(ApprovalApiError):
            self.client.guard(lambda: ran.append(1), "payment.refund", "Refund 49 EUR")

        assert ran == []

    def test_a_failed_action_is_reported_and_its_error_raised(self) -> None:
        self.api.answer(approved(), approved())

        with pytest.raises(RuntimeError, match="card declined"):
            self.client.guard(_fail, "payment.refund", "Refund 49 EUR")

        assert self.last_call().body == {"note": "card declined", "outcome": "failed"}

    def test_a_failure_that_cannot_be_reported_still_raises_the_actions_error(
        self,
    ) -> None:
        self.api.answer(approved())

        with pytest.raises(RuntimeError, match="card declined"):
            self.client.guard(_fail, "payment.refund", "Refund 49 EUR")

    def test_an_error_without_a_message_is_reported_by_its_type(self) -> None:
        self.api.answer(approved(), approved())

        with pytest.raises(KeyError):
            self.client.guard(_raise(KeyError()), "payment.refund", "Refund 49 EUR")

        assert self.last_call().body["note"] == "KeyError"


class Decorating(ApiTest):
    def test_the_summary_and_amount_are_built_from_the_arguments(self) -> None:
        self.api.answer(approved(), approved())
        refund = self.client.require_approval(
            "payment.refund",
            lambda order, total: f"Refund {total} EUR for order {order}",
            amount=lambda order, total: total,
            currency="EUR",
        )(_pay)

        assert refund(1182, total="49.00") == 7

        asked = self.api.calls[0].body
        assert asked["summary"] == "Refund 49.00 EUR for order 1182"
        assert (asked["amount"], asked["currency"]) == ("49.00", "EUR")

    def test_a_decorated_function_never_runs_when_denied(self) -> None:
        self.api.answer(denied())
        ran: list[int] = []

        @self.client.require_approval("email.send", "Send it")
        def send() -> None:
            ran.append(1)

        with pytest.raises(NotApprovedError):
            send()

        assert ran == []

    def test_a_coroutine_runs_only_after_an_approval(self) -> None:
        self.api.answer(approved(), approved())

        async def send() -> str:
            return "sent"

        guarded = self.client.require_approval("email.send", "Send it")(send)

        assert asyncio.run(guarded()) == "sent"
        assert self.last_call().body["outcome"] == "succeeded"

    def test_a_coroutine_that_fails_is_reported_as_failed(self) -> None:
        self.api.answer(approved(), approved())

        async def send() -> None:
            raise RuntimeError("smtp down")

        guarded = self.client.require_approval("email.send", "Send it")(send)

        with pytest.raises(RuntimeError, match="smtp down"):
            asyncio.run(guarded())
        assert self.last_call().body["outcome"] == "failed"


class Blocks(ApiTest):
    def test_a_with_block_runs_after_an_approval_and_reports_its_note(self) -> None:
        self.api.answer(approved(id="req-5"), approved())

        with self.client.require_approval("deploy.production", "Deploy v2") as approval:
            approval.note = "deployed"

        assert approval.id == "req-5"
        assert self.last_call().body == {"note": "deployed", "outcome": "succeeded"}

    def test_a_with_block_is_skipped_when_denied(self) -> None:
        self.api.answer(denied())
        ran = []

        with (
            pytest.raises(NotApprovedError),
            self.client.require_approval("deploy", "Deploy"),
        ):
            ran.append(1)

        assert ran == []

    def test_a_with_block_that_raises_is_reported_as_failed(self) -> None:
        self.api.answer(approved(), approved())

        with (
            pytest.raises(RuntimeError),
            self.client.require_approval("deploy", "Deploy"),
        ):
            raise RuntimeError("migration failed")

        assert self.last_call().body["note"] == "migration failed"


class ModuleShortcut(ApiTest):
    def test_the_key_is_read_when_the_code_runs_not_when_it_is_defined(self) -> None:
        send = variantgate.require_approval("email.send", "Send it", agent="mailer")(_pay)
        self.api.answer(approved(), approved())
        env = {"VARIANTGATE_API_URL": self.api.url, "VARIANTGATE_KEY": KEY}

        with mock.patch.dict(os.environ, env):
            send(1, "49.00")

        assert self.api.calls[0].body["agent"] == "mailer"


def _fail() -> None:
    raise RuntimeError("card declined")


def _pay(order: int, total: str) -> int:
    return 7


def _raise(error: BaseException) -> Callable[[], None]:
    def act() -> None:
        raise error

    return act
