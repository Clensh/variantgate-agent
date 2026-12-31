"""Exercise the CLI through the real stdio relay with scripted HTTPS responses."""

import getpass
import io
import unittest
from unittest.mock import patch

import variantgate_mcp as bridge
from variantgate_mcp import trial

KEY = "gl_" + "b" * 64
ID = "00000000-0000-4000-8000-000000000001"
APPROVAL = {
    "id": ID,
    "agent": trial.AGENT,
    "action": trial.ACTION,
    "summary": trial.SUMMARY,
    "approved_summary": trial.SUMMARY,
    "allowed": True,
    "status": "approved",
    "changed": False,
    "paused": False,
    "outcome": None,
}
PENDING = dict(APPROVAL, status="pending", allowed=False)
DONE = dict(APPROVAL, outcome="succeeded")


class TrialTests(unittest.TestCase):
    def setUp(self):
        self.log = io.StringIO()
        self.calls = []
        self.answers = []
        self.prompt = self.replace("getpass.getpass", return_value=KEY)
        self.choose = self.replace("builtins.input", return_value="")
        self.replace("sys.argv", new=["variantgate-mcp", "--inbox"])
        self.replace("sys.stdout", new=self.log)
        self.replace("sys.stderr", new=self.log)
        self.replace("variantgate_mcp._post", side_effect=self.reply)

    def replace(self, target, **kwargs):
        change = patch(target, **kwargs)
        self.addCleanup(change.stop)
        return change.start()

    def reply(self, request, key):
        assert key == KEY
        assert request["method"] == "tools/call"
        params = request["params"]
        self.calls.append((params["name"], params["arguments"]))
        view = self.answers.pop(0)
        if view is None:
            raise TimeoutError(KEY)
        return {"result": {"isError": False, "structuredContent": view}}

    def test_enter_checks_only_the_original_request_and_records_one_greeting(self):
        self.answers = [PENDING, APPROVAL, DONE]
        assert bridge.main() == 0
        assert self.log.getvalue().count("Hello from Python MCP!") == 1
        assert self.calls == [
            (
                "request_approval",
                {
                    "action": "demo.greet",
                    "agent": "python-mcp-trial",
                    "summary": trial.SUMMARY,
                    "ttl_seconds": 120,
                    "wait_seconds": 0,
                },
            ),
            ("check_approval", {"request_id": ID, "wait_seconds": 0}),
            ("report_outcome", {"request_id": ID, "outcome": "succeeded"}),
        ]

    def test_immediate_approval_does_not_prompt_for_a_second_decision(self):
        self.answers = [APPROVAL, DONE]
        assert bridge.main() == 0
        self.choose.assert_not_called()
        assert len(self.calls) == 2

    def test_withdraw_never_prints_a_greeting(self):
        self.answers = [PENDING, dict(PENDING, status="withdrawn")]
        self.choose.return_value = "withdraw"
        assert bridge.main() == 1
        assert self.calls[1:] == [("withdraw_request", {"request_id": ID})]
        assert "Withdrawn" in self.log.getvalue()
        assert "Hello" not in self.log.getvalue()

    def test_approval_racing_with_withdrawal_cannot_authorize_a_greeting(self):
        self.answers = [PENDING, APPROVAL]
        self.choose.return_value = "withdraw"
        assert bridge.main() == 2
        assert "Hello" not in self.log.getvalue()

    def test_terminal_input_cannot_approve(self):
        self.answers = [PENDING]
        self.choose.return_value = "approve"
        assert bridge.main() == 1
        assert len(self.calls) == 1
        assert "Hello" not in self.log.getvalue()

    def test_only_explicit_permission_for_the_unchanged_greeting_counts(self):
        for field, value in [
            ("status", "pending"),
            ("status", "denied"),
            ("status", "expired"),
            ("status", "withdrawn"),
            ("paused", True),
            ("allowed", False),
            ("allowed", 1),
            ("changed", True),
            ("approved_summary", "Different"),
            ("summary", "Other"),
            ("agent", "other"),
            ("action", "other"),
            ("outcome", "succeeded"),
        ]:
            with self.subTest(field=field, value=value):
                self.answers = [PENDING, {**APPROVAL, field: value}]
                assert bridge.main() == 1
                assert "Hello" not in self.log.getvalue()

    def test_incomplete_permission_is_refused(self):
        for field in APPROVAL:
            self.answers = [{k: v for k, v in APPROVAL.items() if k != field}]
            assert bridge.main() != 0
            assert "Hello" not in self.log.getvalue()

    def test_unrelated_or_malformed_response_stops_the_trial(self):
        for view in [dict(APPROVAL, id=ID[:-1] + "2"), dict(APPROVAL, id="bad"), []]:
            self.answers = [PENDING, view]
            assert bridge.main() == 2
            assert "Hello" not in self.log.getvalue()

    def test_tool_error_overrides_a_positive_payload(self):
        result = {"isError": True, "structuredContent": APPROVAL}
        with patch("variantgate_mcp._post", return_value={"result": result}):
            assert bridge.main() == 2
            assert "Hello" not in self.log.getvalue()

    def test_unconfirmed_outcome_never_repeats_the_greeting(self):
        for receipt in [None, APPROVAL, dict(DONE, id=ID[:-1] + "2")]:
            self.log.seek(0)
            self.log.truncate()
            self.answers = [APPROVAL, receipt]
            assert bridge.main() == 2
            assert self.log.getvalue().count("Hello from Python MCP!") == 1
            assert "Do not repeat" in self.log.getvalue()
            assert KEY not in self.log.getvalue()

    def test_unavailable_hidden_input_never_uses_an_inherited_key(self):
        self.prompt.side_effect = getpass.GetPassWarning()
        with patch.dict("os.environ", VARIANTGATE_KEY=KEY):
            assert bridge.main() == 2
        assert not self.calls

    def test_malformed_key_stays_local(self):
        self.prompt.return_value = "invalid"
        assert bridge.main() == 2
        assert not self.calls

    def test_discovery_and_inbox_are_mutually_exclusive(self):
        with patch("sys.argv", ["vg", "--check", "--inbox"]):
            try:
                bridge.main()
            except SystemExit as error:
                code = error.code
            else:
                self.fail("Conflicting modes were accepted")
        assert code == 2
        self.prompt.assert_not_called()
