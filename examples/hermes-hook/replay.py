"""Run the public Hermes plugin and SDK against scripted HTTP responses."""

from __future__ import annotations

import importlib
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "packages/python/src"), str(ROOT / "integrations")]

hermes = importlib.import_module("hermes")

APPROVED = {"id": "demo", "status": "approved", "paused": False, "allowed": True, "changed": False}
PENDING = {**APPROVED, "status": "pending", "allowed": False}
CREATE = "/v1/requests"
CHECK = "/v1/requests/demo"


class Replay(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.answers = []
        self.key = "demo"
        secret = patch("hermes._secret", side_effect=lambda name: self.key)
        secret.start()
        self.addCleanup(secret.stop)
        http = patch("urllib.request.OpenerDirector.open", side_effect=self.respond)
        http.start()
        self.addCleanup(http.stop)
        context = MagicMock()
        settings = {"api_url": "https://inbox.invalid", "wait_seconds": 1}
        context.get_config.side_effect = lambda name, default: settings.get(name, default)
        hermes.register(context)
        event, self.hook = context.register_hook.call_args.args
        self.assertEqual(event, "pre_tool_call")

    def respond(self, request, **kwargs):
        body = json.loads(request.data) if request.data else None
        self.calls.append((request.method, request.selector, body))
        response = MagicMock()
        response.__enter__.return_value = response
        response.status = 200
        response.read.return_value = json.dumps(self.answers.pop(0)).encode()
        return response

    def terminal(self, command="pwd", session="one"):
        return self.hook(tool_name="terminal", args={"command": command}, session_id=session)

    def test_denial_blocks_the_command(self):
        self.answers = [{**PENDING, "status": "denied"}]
        result = self.terminal()
        self.assertEqual(result["action"], "block")
        self.assertIn("denied", result["message"])
        self.assertEqual(self.calls[0][:2], ("POST", CREATE))
        self.assertEqual(self.calls[0][2]["summary"], "Run in the terminal: pwd")

    def test_only_the_first_identical_retry_uses_the_open_request(self):
        self.answers = [PENDING, APPROVED, {**PENDING, "status": "expired"}]
        self.assertEqual(self.terminal()["action"], "block")
        self.assertIsNone(self.terminal())
        self.assertEqual(self.terminal()["action"], "block")
        self.assertEqual(
            [path for _, path, _ in self.calls], [CREATE, CHECK + "?wait_seconds=1", CREATE]
        )

    def test_a_different_command_needs_a_new_decision(self):
        self.answers = [PENDING, PENDING]
        self.terminal()
        self.assertEqual(self.terminal("date")["action"], "block")
        self.assertEqual([path for _, path, _ in self.calls], [CREATE, CREATE])

    def test_another_session_cannot_reuse_the_request(self):
        self.answers = [PENDING, PENDING]
        self.terminal()
        self.assertEqual(self.terminal(session="two")["action"], "block")
        self.assertEqual([path for _, path, _ in self.calls], [CREATE, CREATE])

    def test_a_changed_approval_records_that_the_original_did_not_run(self):
        self.answers = [
            {**APPROVED, "changed": True, "approved_summary": "Print a greeting"},
            APPROVED,
        ]
        self.assertEqual(self.terminal()["action"], "block")
        self.assertEqual(self.calls[-1][1], CHECK + "/outcome")
        self.assertEqual(self.calls[-1][2]["outcome"], "failed")

    def test_a_pause_blocks_an_approved_call(self):
        self.answers = [{**APPROVED, "paused": True, "allowed": False}]
        result = self.hook(tool_name="execute_code", args={"code": "print(42)"})
        self.assertEqual(result["action"], "block")
        self.assertIn("paused", result["message"])

    def test_a_missing_key_blocks_before_contacting_the_api(self):
        self.key = ""
        self.assertEqual(self.terminal()["action"], "block")
        self.assertEqual(self.calls, [])

    def test_a_malformed_answer_blocks_the_command(self):
        self.answers = [{}]
        result = self.terminal()
        self.assertEqual(result["action"], "block")
        self.assertIn("ApprovalApiError", result["message"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
