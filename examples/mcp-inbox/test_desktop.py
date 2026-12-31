"""Run without a download, account, Node installation or network."""

import io
import json
import os
import subprocess
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch

import desktop
import inbox
from test_inbox import APPROVED, PENDING


def result(view):
    return {"result": {"isError": False, "structuredContent": view}}


class Download(unittest.TestCase):
    def test_unknown_download_never_starts_node(self):
        with (
            patch("pathlib.Path.open", return_value=io.BytesIO(b"wrong file")),
            patch("subprocess.run") as run,
            self.assertRaisesRegex(inbox.RefusedError, "Nothing launched"),
        ):
            desktop.trial(Path("unknown.mcpb"), True)
        run.assert_not_called()

    def test_no_key_check_drops_inherited_secrets(self):
        def answer(command, **options):
            self.assertNotIn("VARIANTGATE_KEY", options["env"])
            self.assertNotIn("NODE_OPTIONS", options["env"])
            msg = json.loads(options["input"])
            response = {"jsonrpc": "2.0", "id": msg["id"], "error": {"code": -32001}}
            return Mock(stdout=json.dumps(response), returncode=0)

        with (
            patch.dict(os.environ, VARIANTGATE_KEY="fixture", NODE_OPTIONS="fixture"),
            patch("subprocess.run", side_effect=answer),
        ):
            reply = desktop.exchange("node", Path("."), "tools/list", {})
            self.assertEqual(reply["error"]["code"], -32001)

    def test_a_timeout_is_never_retried(self):
        with (
            patch("subprocess.run", side_effect=subprocess.TimeoutExpired("node", 45)) as run,
            self.assertRaisesRegex(inbox.RefusedError, "timed out"),
        ):
            desktop.exchange("node", Path("."), "tools/call", {}, "fixture")
        run.assert_called_once()

    def test_mismatched_response_stops_the_trial(self):
        reply = Mock(returncode=0, stdout=b'{"jsonrpc":"2.0","id":"other","result":{}}')
        with (
            patch("subprocess.run", return_value=reply),
            self.assertRaisesRegex(inbox.RefusedError, "Unexpected"),
        ):
            desktop.exchange("node", Path("."), "tools/list", {})


class Trial(unittest.TestCase):
    def setUp(self):
        self.output = io.StringIO()
        for context in (
            redirect_stdout(self.output),
            patch("desktop.unpack"),
            patch("shutil.which", return_value="node"),
            patch("inbox.rpc", side_effect=AssertionError("direct HTTP")),
        ):
            context.__enter__()
            self.addCleanup(context.__exit__, None, None, None)
        self.bridge = patch("desktop.exchange").start()
        self.prompt = patch("inbox.prompt", return_value="fixture").start()
        self.addCleanup(patch.stopall)
        self.refusal = {"error": {"code": -32001}}

    def test_offline_stops_before_prompting(self):
        self.bridge.return_value = self.refusal
        self.assertEqual(desktop.trial(None, False), 0)
        self.bridge.assert_called_once()
        self.prompt.assert_not_called()

    def test_unexpected_discovery_never_prompts(self):
        self.bridge.return_value = {**self.refusal, "result": {}}
        with self.assertRaises(inbox.RefusedError):
            desktop.trial(None, True)
        self.prompt.assert_not_called()

    def test_denial_sends_no_outcome(self):
        self.bridge.side_effect = [self.refusal, result(dict(PENDING, status="denied"))]
        self.assertEqual(desktop.trial(None, True), 1)
        self.assertNotIn("Hello from MCP!", self.output.getvalue())
        self.assertEqual(self.bridge.call_count, 2)

    def test_approval_and_outcome_use_the_downloaded_bridge(self):
        receipt = dict(APPROVED, outcome="succeeded")
        self.bridge.side_effect = [self.refusal, result(PENDING), result(APPROVED), result(receipt)]
        self.assertEqual(desktop.trial(None, True), 0)
        self.prompt.assert_called_once_with(desktop.LOGIN)
        calls = [c.args for c in self.bridge.call_args_list[1:]]
        self.assertEqual(
            [c[3]["name"] for c in calls], ["request_approval", "check_approval", "report_outcome"]
        )
        self.assertEqual(calls[0][3]["arguments"]["agent"], "desktop-trial")
        self.assertTrue(all(c[4] == "fixture" for c in calls))
        self.assertEqual(self.output.getvalue().count("Hello from MCP!"), 1)

    def test_ambiguous_reply_cannot_authorize(self):
        self.bridge.side_effect = [self.refusal, {**self.refusal, **result(APPROVED)}]
        with self.assertRaises(inbox.RefusedError):
            desktop.trial(None, True)
        self.assertNotIn("Hello from MCP!", self.output.getvalue())
