"""Exercise the sample tool with the real gate and a scripted approval client."""

import io
import unittest
from contextlib import redirect_stdout
from unittest.mock import Mock, patch

import inbox

APPROVED = {
    "id": "sample",
    "allowed": True,
    "changed": False,
    "paused": False,
    "status": "approved",
}
PENDING = {**APPROVED, "allowed": False, "status": "pending"}


class MarkerTest(unittest.TestCase):
    def setUp(self):
        self.client = Mock()
        self.client.ask.return_value = PENDING
        self.client.check.return_value = APPROVED
        self.output = io.StringIO()

    def run_trial(self, answer="check"):
        with redirect_stdout(self.output), patch("builtins.input", return_value=answer):
            return inbox.run(self.client)

    def test_late_approval_prints_once_from_the_original_request(self):
        self.assertEqual(self.run_trial(), 0)
        self.client.ask.assert_called_once()
        self.assertEqual(self.client.ask.call_args.kwargs["action"], "hermes.demo_marker")
        self.client.check.assert_called_once_with("sample", 1)
        self.assertEqual(self.output.getvalue().count("HERMES_OK"), 1)
        self.client.withdraw.assert_not_called()

    def test_immediate_approval_needs_no_retry(self):
        self.client.ask.return_value = APPROVED
        self.assertEqual(self.run_trial(), 0)
        self.client.check.assert_not_called()

    def test_denial_keeps_the_marker_hidden(self):
        self.client.check.return_value = {**PENDING, "status": "denied"}
        self.assertEqual(self.run_trial(), 1)
        self.assertNotIn("HERMES_OK", self.output.getvalue())

    def test_edit_reports_the_original_as_failed(self):
        self.client.check.return_value = {**APPROVED, "changed": True}
        self.assertEqual(self.run_trial(), 1)
        self.assertEqual(self.client.report_outcome.call_args.args[:2], ("sample", "failed"))

    def test_pause_blocks_printing(self):
        self.client.check.return_value = {**APPROVED, "paused": True, "allowed": False}
        self.assertEqual(self.run_trial(), 1)

    def test_an_early_recheck_withdraws_the_pending_request(self):
        self.client.check.return_value = PENDING
        self.assertEqual(self.run_trial(), 1)
        self.client.withdraw.assert_called_once_with("sample")

    def test_quitting_withdraws_without_a_second_attempt(self):
        self.assertEqual(self.run_trial(""), 1)
        self.client.check.assert_not_called()
        self.client.withdraw.assert_called_once_with("sample")

    def test_failed_withdrawal_reports_uncertainty_without_the_exception(self):
        self.client.withdraw.side_effect = inbox.sdk.VariantGateError("private")
        self.assertEqual(self.run_trial(""), 1)
        self.assertIn("Could not confirm", self.output.getvalue())
        self.assertNotIn("private", self.output.getvalue())

    def test_expired_cache_cannot_submit_a_second_request(self):
        with patch("hermes.gate.OPEN_SECONDS", -1):
            self.assertEqual(self.run_trial(), 1)
        self.client.ask.assert_called_once()

    def test_failed_check_blocks_without_exposing_the_error(self):
        self.client.check.side_effect = inbox.sdk.VariantGateError("private")
        self.assertEqual(self.run_trial(), 1)
        self.assertNotIn("private", self.output.getvalue())

    def test_an_unregistered_tool_never_prints(self):
        with patch("hermes.gated", return_value=False):
            self.assertEqual(self.run_trial(), 1)
        self.client.ask.assert_not_called()
