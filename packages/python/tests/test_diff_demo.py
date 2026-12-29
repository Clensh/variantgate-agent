from unittest.mock import patch

from cli_support import CliTest
from support import KEY, Redirect, approved, denied


class DiffDemo(CliTest):
    def test_local_review_ignores_configured_credentials(self) -> None:
        with patch("builtins.input", side_effect=["deny", "approve"]):
            assert self.variantgate("demo", "diff") == 1
        assert self.out == ["retries = 3", "timeout_seconds = 10"]
        assert self.api.calls == []
        assert KEY not in self.errors()
        assert self.ran == []

    def test_only_exact_approval_changes_a_value(self) -> None:
        with patch("builtins.input", side_effect=["yes", "approve "]):
            assert self.variantgate("demo", "diff") == 1
        assert self.out == ["retries = 3", "timeout_seconds = 5"]

    def test_each_local_change_requires_its_own_answer(self) -> None:
        with patch("builtins.input", side_effect=["approve", "approve"]) as answer:
            assert self.variantgate("demo", "diff") == 0
        assert answer.call_count == 2
        assert self.out == ["retries = 100", "timeout_seconds = 10"]

    def test_closed_input_aborts_without_a_traceback(self) -> None:
        with patch("builtins.input", side_effect=EOFError):
            assert self.variantgate("demo", "diff") == 2
        assert self.out == []

    def test_inbox_reviews_the_exact_changes_separately(self) -> None:
        self.api.answer(denied(), approved(), approved())
        assert self.variantgate("demo", "diff", "--inbox") == 1
        first, second, report = self.api.calls
        assert first.body["agent"] == "python-diff"
        assert first.body["action"] == "demo.diff"
        assert first.body["preview"]["kind"] == "diff"
        assert "-retries = 3\n+retries = 100\n" in first.body["preview"]["patch"]
        assert "-timeout_seconds = 5\n+timeout_seconds = 10\n" in second.body["preview"]["patch"]
        assert report.body["outcome"] == "succeeded"
        assert self.out == ["retries = 3", "timeout_seconds = 10"]

    def test_inbox_success_requires_both_approvals(self) -> None:
        self.api.answer(approved(), approved(), approved(), approved())
        assert self.variantgate("demo", "diff", "--inbox") == 0
        assert self.out == ["retries = 100", "timeout_seconds = 10"]

    def test_a_changed_approval_stops_the_trial(self) -> None:
        self.api.answer(approved(changed=True), approved())
        assert self.variantgate("demo", "diff", "--inbox") == 3
        assert self.out == []
        assert self.last_call().body["outcome"] == "failed"

    def test_a_pause_stops_the_second_request(self) -> None:
        self.api.answer(approved(paused=True))
        assert self.variantgate("demo", "diff", "--inbox") == 1
        assert len(self.api.calls) == 1
        assert self.out == []

    def test_an_inbox_error_never_falls_back_to_terminal_approval(self) -> None:
        self.api.answer(Redirect(self.api.url + "/other"))
        with patch("builtins.input") as answer:
            assert self.variantgate("demo", "diff", "--inbox") == 2
            answer.assert_not_called()
        assert len(self.api.calls) == 1

    def test_a_custom_server_cannot_prompt_for_a_hosted_key(self) -> None:
        del self.env["VARIANTGATE_KEY"]
        with patch("getpass.getpass") as prompt:
            assert self.variantgate("demo", "diff", "--inbox") == 2
            prompt.assert_not_called()

    def test_a_command_cannot_be_substituted_for_a_diff(self) -> None:
        assert self.variantgate("demo", "diff", "--inbox", "--", "echo") == 2
        assert self.api.calls == []
        assert self.ran == []
