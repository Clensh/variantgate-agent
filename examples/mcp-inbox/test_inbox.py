"""No network or account required."""

import io
import json
import unittest
from contextlib import redirect_stdout
from unittest.mock import Mock, call, patch

import inbox

REQUEST = "00000000-0000-4000-8000-000000000001"
APPROVED = {
    "id": REQUEST,
    "status": "approved",
    "allowed": True,
    "paused": False,
    "changed": False,
    "action": inbox.ACTION,
    "approved_summary": inbox.SUMMARY,
    "outcome": None,
}
PENDING = dict(APPROVED, status="pending", allowed=False)


class Greeting(unittest.TestCase):
    def setUp(self):
        self.output = io.StringIO()
        capture = redirect_stdout(self.output)
        capture.__enter__()
        self.addCleanup(capture.__exit__, None, None, None)
        mock = patch.object(inbox, "tool")
        self.tool = mock.start()
        self.addCleanup(mock.stop)

    def test_waits_on_the_same_request_before_reporting(self):
        self.tool.side_effect = [PENDING, APPROVED, dict(APPROVED, outcome="succeeded")]
        self.assertEqual(inbox.greet("fixture"), 0)
        self.assertEqual(self.output.getvalue().count("Hello from MCP!"), 1)
        self.assertEqual(
            self.tool.call_args_list,
            [
                call(
                    "fixture",
                    "request_approval",
                    agent="mcp-demo",
                    action="demo.greet",
                    summary=inbox.SUMMARY,
                    ttl_seconds=120,
                    wait_seconds=30,
                ),
                call("fixture", "check_approval", request_id=REQUEST, wait_seconds=30),
                call("fixture", "report_outcome", request_id=REQUEST, outcome="succeeded"),
            ],
        )

    def test_only_a_matching_unchanged_approval_prints(self):
        for changes in [
            {"paused": True},
            {"allowed": False},
            {"allowed": "true"},
            {"changed": True},
            {"status": "denied"},
            {"status": "expired"},
            {"status": "withdrawn"},
            {"action": "other"},
            {"approved_summary": None},
            {"outcome": "succeeded"},
        ]:
            with self.subTest(changes=changes):
                self.tool.return_value = {**APPROVED, **changes}
                self.assertEqual(inbox.greet("fixture"), 1)
                self.assertNotIn("Hello from MCP!", self.output.getvalue())
                self.tool.assert_called_once()
                self.tool.reset_mock()

    def test_pending_never_becomes_permission(self):
        self.tool.return_value = PENDING
        self.assertEqual(inbox.greet("fixture"), 1)
        self.assertEqual(self.tool.call_count, 4)
        self.assertNotIn("Hello from MCP!", self.output.getvalue())

    def test_another_request_cannot_release_the_greeting(self):
        self.tool.side_effect = [PENDING, dict(APPROVED, id="other")]
        with self.assertRaises(inbox.RefusedError):
            inbox.greet("fixture")
        self.assertNotIn("Hello from MCP!", self.output.getvalue())

    def test_lost_outcome_never_repeats_the_greeting(self):
        self.tool.side_effect = [APPROVED, TimeoutError()]
        with self.assertRaisesRegex(inbox.RefusedError, "printed.*unconfirmed"):
            inbox.greet("fixture")
        self.assertEqual(self.output.getvalue().count("Hello from MCP!"), 1)
        self.assertEqual(self.tool.call_count, 2)


class Transport(unittest.TestCase):
    def setUp(self):
        mock = patch.object(inbox, "HTTPSConnection")
        self.connection = mock.start().return_value
        self.addCleanup(mock.stop)

    def test_default_discovery_never_sends_a_key(self):
        def answer():
            method, path, body, headers = self.connection.request.call_args.args
            self.assertEqual((method, path), ("POST", "/mcp"))
            self.assertNotIn("Authorization", headers)
            message = json.loads(body)
            self.assertEqual(message["method"], "tools/list")
            result = {"tools": [{"name": name} for name in inbox.TOOLS]}
            data = {"jsonrpc": "2.0", "id": message["id"], "result": result}
            return Mock(status=200, read=lambda: json.dumps(data))

        self.connection.getresponse.side_effect = answer
        with patch("sys.argv", ["inbox.py"]), redirect_stdout(io.StringIO()):
            self.assertEqual(inbox.main(), 0)
        self.connection.request.assert_called_once()

    def test_a_redirect_stops_the_call(self):
        self.connection.getresponse.return_value.status = 307
        with self.assertRaisesRegex(inbox.RefusedError, "307"):
            inbox.tool("fixture", "request_approval")
        self.connection.request.assert_called_once()
        self.connection.close.assert_called_once()

    def test_unrelated_json_rpc_result_is_refused(self):
        self.connection.getresponse.return_value = Mock(
            status=200, read=lambda: '{"jsonrpc":"2.0","id":"other","result":{}}'
        )
        with self.assertRaises(inbox.RefusedError):
            inbox.discover()

    def test_a_tool_error_overrides_structured_content(self):
        reply = {"isError": True, "structuredContent": APPROVED}
        with patch.object(inbox, "rpc", return_value=reply), self.assertRaises(inbox.RefusedError):
            inbox.tool("fixture", "request_approval")

    def test_hidden_input_cannot_fall_back_to_echo(self):
        with (
            patch("getpass.getpass", side_effect=inbox.getpass.GetPassWarning()),
            redirect_stdout(io.StringIO()),
            self.assertRaises(inbox.RefusedError),
        ):
            inbox.prompt()
