from cli_support import CliTest, InterruptedAsk
from support import approved, decision, denied

ASK = ["--action", "deploy.production", "--summary", "Deploy v2.14"]


class Asking(CliTest):
    def test_ask_exits_zero_on_an_approval(self) -> None:
        self.api.answer(approved())

        assert self.variantgate("ask", *ASK) == 0
        assert "Approved by ana@example.com." in self.errors()

    def test_ask_exits_one_when_denied(self) -> None:
        self.api.answer(denied(decision_note="not on a Friday"))

        assert self.variantgate("ask", *ASK) == 1
        assert "Not approved: denied (not on a Friday)." in self.errors()

    def test_ask_exits_one_for_an_approval_while_paused(self) -> None:
        self.api.answer(approved(paused=True))

        assert self.variantgate("ask", *ASK) == 1

    def test_ask_prints_the_request_as_json_when_asked(self) -> None:
        self.api.answer(approved(id="req-7"))

        self.variantgate("ask", *ASK, "--json")

        assert self.printed()["id"] == "req-7"

    def test_ask_sends_the_money_details_and_agent_name(self) -> None:
        self.api.answer(approved())

        self.variantgate(
            "ask", *ASK, "--amount", "49.00", "--currency", "EUR",
            "--details", '{"order": 1182}', "--agent", "deployer",
        )  # fmt: skip

        body = self.api.calls[0].body
        assert (body["amount"], body["currency"]) == ("49.00", "EUR")
        assert (body["details"], body["agent"]) == ({"order": 1182}, "deployer")

    def test_the_agent_name_defaults_to_cli(self) -> None:
        self.api.answer(approved())

        self.variantgate("ask", *ASK)

        assert self.api.calls[0].body["agent"] == "cli"

    def test_an_interrupted_wait_withdraws_the_request(self) -> None:
        self.api.answer(decision(), decision(status="withdrawn"))
        self.interrupt()

        assert self.variantgate("ask", *ASK) == 130
        assert self.last_call().path == "/v1/requests/req-1/withdraw"

    def test_an_interrupt_exits_130_even_if_withdrawing_fails(self) -> None:
        self.api.answer(decision())
        self.interrupt()

        assert self.variantgate("ask", *ASK) == 130

    def test_an_interrupt_while_asking_exits_130(self) -> None:
        self.interrupt(InterruptedAsk)

        assert self.variantgate("ask", *ASK) == 130


class Running(CliTest):
    def test_run_runs_the_command_after_an_approval(self) -> None:
        self.api.answer(approved(), approved())

        code = self.variantgate("run", *ASK, "--", "./deploy.sh", "v2.14")

        assert (code, self.ran) == (0, [["./deploy.sh", "v2.14"]])
        assert self.last_call().body == {"note": "exit code 0", "outcome": "succeeded"}

    def test_run_passes_on_a_failed_commands_exit_code_and_reports_it(self) -> None:
        self.api.answer(approved(), approved())
        self.exit_code = 3

        assert self.variantgate("run", *ASK, "--", "./deploy.sh") == 3
        assert self.last_call().body == {"note": "exit code 3", "outcome": "failed"}

    def test_run_never_runs_the_command_when_denied(self) -> None:
        self.api.answer(denied())

        assert self.variantgate("run", *ASK, "--", "./deploy.sh") == 1
        assert self.ran == []

    def test_run_never_runs_the_command_when_the_api_is_down(self) -> None:
        self.api.close()

        assert self.variantgate("run", *ASK, "--", "./deploy.sh") == 2
        assert self.ran == []


class Others(CliTest):
    def test_withdraw_takes_back_a_request(self) -> None:
        self.api.answer(decision(status="withdrawn"))

        assert self.variantgate("withdraw", "req-1") == 0
        assert "Request req-1 is withdrawn." in self.errors()

    def test_outcome_reports_a_result_with_its_note(self) -> None:
        self.api.answer(approved())

        assert self.variantgate("outcome", "req-1", "failed", "--note", "rolled back") == 0
        assert self.last_call().body == {"note": "rolled back", "outcome": "failed"}
