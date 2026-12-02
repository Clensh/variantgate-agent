from typing import Optional

import pytest

from cli_support import CliTest
from support import KEY, ApiTest, approved, decision
from variantgate import (
    ApprovalApiError,
    ApprovalClient,
    NotApprovedError,
    RunStoppedError,
    require_approval,
)

STOPPED = {"error": {"code": "run_stopped", "message": "a person stopped this run"}}
ASK = ["--action", "deploy.production", "--summary", "Deploy v2.14"]


class AskingInARun(ApiTest):
    def client_with(self, run: Optional[str] = None, **env: str) -> ApprovalClient:
        """A client made with ``run`` and the environment ``env``."""
        return ApprovalClient("bot", api_url=self.api.url, key=KEY, run=run, environ=env)

    def test_ask_sends_the_requests_run(self) -> None:
        self.api.answer(decision())

        self.client.ask("email.send", "Send it", run="job-42")

        assert self.last_call().body["run"] == "job-42"

    def test_ask_sends_the_clients_run_when_the_request_names_none(self) -> None:
        self.api.answer(decision())

        self.client_with(run="nightly:7").ask("email.send", "Send it")

        assert self.last_call().body["run"] == "nightly:7"

    def test_the_clients_run_defaults_to_variantgate_run(self) -> None:
        self.api.answer(decision())
        client = self.client_with(VARIANTGATE_RUN="ci-123")

        client.ask("email.send", "Send it")

        assert self.last_call().body["run"] == "ci-123"

    def test_the_requests_run_wins_over_the_clients(self) -> None:
        self.api.answer(decision())

        self.client_with(run="nightly:7").ask("e.send", "Send", run="job-42")

        assert self.last_call().body["run"] == "job-42"

    def test_ask_leaves_the_run_out_when_there_is_none(self) -> None:
        self.api.answer(decision())

        self.client.ask("email.send", "Send it")

        assert "run" not in self.last_call().body

    def test_each_character_the_api_refuses_becomes_an_underscore(self) -> None:
        self.api.answer(decision())

        self.client.ask("email.send", "Send it", run=" job 42/ü ")

        assert self.last_call().body["run"] == "job_42__"

    def test_a_run_is_cut_to_the_200_characters_the_api_accepts(self) -> None:
        self.api.answer(decision())

        self.client.ask("email.send", "Send it", run="r" * 250)

        assert len(self.last_call().body["run"]) == 200

    def test_a_run_with_nothing_in_it_is_left_out(self) -> None:
        self.api.answer(decision())

        self.client_with(run="   ").ask("email.send", "Send it")

        assert "run" not in self.last_call().body


class AStoppedRun(ApiTest):
    def test_asking_raises_run_stopped_with_the_apis_code_and_status(self) -> None:
        self.api.answer(STOPPED, status=409)

        with pytest.raises(RunStoppedError) as raised:
            self.client.ask("email.send", "Send it")

        assert isinstance(raised.value, ApprovalApiError)
        assert (raised.value.code, raised.value.status) == ("run_stopped", 409)

    def test_a_guarded_action_never_runs(self) -> None:
        self.api.answer(STOPPED, status=409)
        ran = []

        with pytest.raises(RunStoppedError):
            self.client.guard(lambda: ran.append(1), "payment.refund", "Refund", run="r1")

        assert ran == []

    def test_a_with_block_never_runs(self) -> None:
        self.api.answer(STOPPED, status=409)
        ran = []
        env = {"VARIANTGATE_API_URL": self.api.url, "VARIANTGATE_KEY": KEY}

        with pytest.MonkeyPatch.context() as patch:
            for name, value in env.items():
                patch.setenv(name, value)
            with pytest.raises(RunStoppedError), require_approval("a.b", "Do it", run="r1"):
                ran.append(1)

        assert ran == []

    def test_an_approval_in_a_stopped_run_is_refused_and_named(self) -> None:
        self.api.answer(approved(allowed=False, paused=True, pause="run"))

        with pytest.raises(NotApprovedError) as raised:
            self.client.wait_for_approval("payment.refund", "Refund")

        assert "approved, but a person stopped this run" in str(raised.value)

    def test_an_approval_voided_by_a_containment_is_refused_and_named(self) -> None:
        self.api.answer(approved(allowed=False, paused=True, pause="contained"))

        with pytest.raises(NotApprovedError) as raised:
            self.client.wait_for_approval("payment.refund", "Refund")

        assert "contained after it asked, so this approval is void for good" in str(raised.value)


class TheCommandInARun(CliTest):
    def test_ask_sends_the_run_given_with_run(self) -> None:
        self.api.answer(approved())

        self.variantgate("ask", *ASK, "--run", "deploy-7")

        assert self.api.calls[0].body["run"] == "deploy-7"

    def test_ask_sends_variantgate_run_without_run(self) -> None:
        self.api.answer(approved())
        self.env["VARIANTGATE_RUN"] = "ci-123"

        self.variantgate("ask", *ASK)

        assert self.api.calls[0].body["run"] == "ci-123"

    def test_ask_exits_one_and_says_not_to_retry_in_a_stopped_run(self) -> None:
        self.api.answer(STOPPED, status=409)

        assert self.variantgate("ask", *ASK) == 1
        assert "Do not retry in this run." in self.errors()
