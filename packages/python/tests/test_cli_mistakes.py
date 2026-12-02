import contextlib
import io
import runpy
import sys
import unittest
from unittest import mock

import pytest

from cli_support import CliTest
from variantgate.cli import entry, run_command

ASK = ["--action", "deploy.production", "--summary", "Deploy v2.14"]


class Mistakes(CliTest):
    def assert_mistake(self, *argv: str, says: str) -> None:
        assert self.variantgate(*argv) == 2
        assert says in self.errors()
        assert self.api.calls == []

    def test_no_command_is_a_mistake(self) -> None:
        self.assert_mistake(says="No command given.")

    def test_an_unknown_command_is_a_mistake(self) -> None:
        self.assert_mistake("approve", says='Unknown command "approve".')

    def test_an_unknown_option_is_a_mistake(self) -> None:
        self.assert_mistake("ask", *ASK, "--force", says="Unrecognized arguments")

    def test_asking_without_a_summary_is_a_mistake(self) -> None:
        self.assert_mistake("ask", "--action", "x", says="Give both --action and --summary.")

    def test_run_without_a_command_is_a_mistake(self) -> None:
        self.assert_mistake("run", *ASK, "--", says="Give the command to run after --.")

    def test_details_must_be_a_json_object(self) -> None:
        self.assert_mistake("ask", *ASK, "--details", "[1]", says="must be a JSON object")

    def test_details_that_are_not_json_are_a_mistake(self) -> None:
        self.assert_mistake("ask", *ASK, "--details", "{", says="must be a JSON object")

    def test_the_timeout_must_be_a_whole_number_of_seconds(self) -> None:
        self.assert_mistake("ask", *ASK, "--timeout", "1.5", says="--timeout must be")

    def test_withdrawing_needs_a_request_id(self) -> None:
        self.assert_mistake("withdraw", says="Give the id of the request to withdraw.")

    def test_an_outcome_must_be_succeeded_or_failed(self) -> None:
        self.assert_mistake("outcome", "req-1", "done", says="succeeded or failed")

    def test_a_missing_key_is_a_mistake(self) -> None:
        self.env = {}

        self.assert_mistake("ask", *ASK, says="Set VARIANTGATE_KEY")

    def test_a_given_timeout_bounds_the_wait(self) -> None:
        self.api.answer(
            {
                "id": "req-1",
                "status": "approved",
                "allowed": True,
                "paused": False,
                "changed": False,
            }
        )

        assert self.variantgate("ask", *ASK, "--timeout", "5") == 0


class Process(unittest.TestCase):
    def test_a_program_that_does_not_exist_exits_127(self) -> None:
        assert run_command(["/nonexistent/variantgate-test"]) == 127

    def test_a_programs_exit_code_is_passed_on(self) -> None:
        assert run_command([sys.executable, "-c", "raise SystemExit(4)"]) == 4

    def test_the_console_script_exits_with_the_commands_code(self) -> None:
        argv = mock.patch.object(sys, "argv", ["variantgate"])

        with argv, _quiet(), pytest.raises(SystemExit) as raised:
            entry()

        assert raised.value.code == 2

    def test_python_dash_m_runs_the_command(self) -> None:
        argv = mock.patch.object(sys, "argv", ["variantgate", "help"])

        with argv, _quiet(), pytest.raises(SystemExit) as raised:
            runpy.run_module("variantgate", run_name="__main__")

        assert raised.value.code == 2

    def test_the_console_script_reports_errors_on_stderr(self) -> None:
        err = io.StringIO()
        env = {"VARIANTGATE_KEY": "gl_x", "VARIANTGATE_API_URL": "http://127.0.0.1:9"}
        argv = mock.patch.object(sys, "argv", ["variantgate", "ask", *ASK])

        environ = mock.patch.dict("os.environ", env)

        with argv, environ, contextlib.redirect_stderr(err), pytest.raises(SystemExit):
            entry()

        assert "variantgate:" in err.getvalue()


def _quiet() -> contextlib.AbstractContextManager[object]:
    return contextlib.redirect_stderr(io.StringIO())
