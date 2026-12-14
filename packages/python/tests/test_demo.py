from getpass import GetPassWarning
from unittest.mock import patch

from cli_support import CliTest
from support import KEY, Redirect, approved, decision, denied


class Demo(CliTest):
    def test_only_the_approved_greeting_is_printed_and_reported(self) -> None:
        self.api.answer(decision(), approved(), approved())
        assert self.variantgate("demo") == 0
        assert self.out == ["Hello from VariantGate!"]
        assert self.api.calls[0].body["action"] == "demo.greet"
        assert self.last_call().body["outcome"] == "succeeded"
        assert self.ran == []

    def test_a_denial_prints_no_greeting(self) -> None:
        self.api.answer(denied())
        assert self.variantgate("demo") == 1
        assert self.out == []

    def test_a_changed_approval_cannot_print_the_original_greeting(self) -> None:
        self.api.answer(approved(changed=True), approved())
        assert self.variantgate("demo") == 3
        assert self.out == []
        assert self.last_call().body["outcome"] == "failed"

    def test_a_pause_overrides_an_approval(self) -> None:
        self.api.answer(approved(paused=True))
        assert self.variantgate("demo") == 1
        assert self.out == []

    def test_a_redirect_cannot_receive_the_key(self) -> None:
        self.api.answer(Redirect(self.api.url + "/other"))
        assert self.variantgate("demo") == 2
        assert len(self.api.calls) == 1
        assert self.out == []

    def test_the_demo_refuses_a_command_even_after_the_separator(self) -> None:
        assert self.variantgate("demo", "--", "echo") == 2
        assert self.api.calls == []

    def test_a_custom_server_needs_an_explicitly_configured_key(self) -> None:
        del self.env["VARIANTGATE_KEY"]
        with patch("getpass.getpass") as prompt:
            assert self.variantgate("demo") == 2
            prompt.assert_not_called()

    def test_the_prompt_does_not_save_or_echo_the_key(self) -> None:
        self.env = {}
        with (
            patch("getpass.getpass", return_value=KEY),
            patch("variantgate.client.ApprovalClient.guard") as guard,
        ):
            assert self.variantgate("demo") == 0
            guard.assert_called_once()
        assert self.env == {}
        assert KEY not in self.errors()
        assert KEY not in self.out

    def test_the_prompt_refuses_visible_input(self) -> None:
        self.env = {}
        with patch("getpass.getpass", side_effect=GetPassWarning):
            assert self.variantgate("demo") == 2
        assert "hidden" in self.errors()

    def test_an_empty_prompt_sends_nothing(self) -> None:
        self.env = {}
        with patch("getpass.getpass", return_value="  "):
            assert self.variantgate("demo") == 2
        assert "VARIANTGATE_KEY" in self.errors()

    def test_bad_header_characters_cannot_expose_the_key_in_a_traceback(self) -> None:
        self.env["VARIANTGATE_KEY"] = KEY + "\nextra"
        assert self.variantgate("demo") == 2
        assert KEY not in self.errors()
        assert self.api.calls == []
