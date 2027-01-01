"""Offline checks with scripted API answers and the installed SDK decorator."""

import io
import unittest
from contextlib import ExitStack, redirect_stdout
from unittest.mock import patch

import draft
import inventory
from variantgate import (
    ApprovalApiError,
    ApprovalClient,
    ChangedApprovalError,
    NotApprovedError,
)


class Inventory(unittest.TestCase):
    def test_sample_distinguishes_questions_from_approvals(self):
        rows = inventory.findings(inventory.SAMPLE)
        self.assertEqual([line for line, _ in rows], [4, 8])
        self.assertIn("def send_email", rows[0][1])
        self.assertIn("separate question", rows[1][1])

    def test_async_options_do_not_disclose_values(self):
        rows = inventory.findings('@hl.require_approval(channel="private")\nasync def pay(): pass')
        self.assertEqual(rows, [(1, "async def pay | check options manually")])

    def test_indirect_wrapper_is_flagged_without_running_source(self):
        rows = inventory.findings("raise RuntimeError()\nwrap = hl.require_approval()")
        self.assertEqual(len(rows), 1)
        self.assertIn("inspect", rows[0][1])

    def test_comments_and_strings_are_ignored(self):
        self.assertEqual(inventory.findings('# @require_approval\ns = "human_as_tool()"'), [])

    def test_bare_decorator_is_counted_once(self):
        rows = inventory.findings("@require_approval\ndef close(): pass")
        self.assertEqual(len(rows), 1)
        self.assertIn("def close", rows[0][1])


class Draft(unittest.TestCase):
    def setUp(self):
        self.outbox = []
        client = ApprovalClient("test", key="unused", environ={})
        self.save = draft.prepare(client, self.outbox)
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.ask = stack.enter_context(patch.object(client, "ask"))
        self.report = stack.enter_context(patch.object(client, "report_outcome"))
        self.ask.return_value = {
            "id": "sample",
            "status": "approved",
            "allowed": True,
            "changed": False,
            "paused": False,
        }
        self.fields = ("reader@example.invalid", "Delivery", "Ready")

    def test_explicit_approval_saves_the_previewed_draft_once(self):
        self.save(*self.fields)
        self.assertEqual(self.outbox, [self.fields])
        preview = self.ask.call_args.kwargs["preview"]
        self.assertEqual((preview["to"][0], preview["subject"], preview["body"]), self.fields)
        self.assertEqual(self.report.call_args.args[1], "succeeded")

    def test_denial_leaves_the_outbox_empty(self):
        self.ask.return_value.update(status="denied", allowed=False)
        with self.assertRaises(NotApprovedError):
            self.save(*self.fields)
        self.assertEqual(self.outbox, [])

    def test_paused_workspace_blocks_an_approval(self):
        self.ask.return_value.update(paused=True, allowed=False)
        with self.assertRaises(NotApprovedError):
            self.save(*self.fields)
        self.assertEqual(self.outbox, [])

    def test_edited_approval_cannot_save_the_original(self):
        self.ask.return_value.update(changed=True, approved_summary="Other draft")
        with self.assertRaises(ChangedApprovalError):
            self.save(*self.fields)
        self.assertEqual(self.outbox, [])
        self.assertEqual(self.report.call_args.args[1], "failed")

    def test_expiry_leaves_the_outbox_empty(self):
        self.ask.return_value.update(status="expired", allowed=False)
        with self.assertRaises(NotApprovedError):
            self.save(*self.fields)
        self.assertEqual(self.outbox, [])

    def test_connection_failure_leaves_the_outbox_empty(self):
        self.ask.side_effect = ApprovalApiError("offline", "network", 0)
        with self.assertRaises(ApprovalApiError):
            self.save(*self.fields)
        self.assertEqual(self.outbox, [])

    def test_closed_prompt_cannot_fall_back_to_an_environment_key(self):
        with (
            patch("sys.argv", ["draft.py", "--inbox"]),
            patch("getpass.getpass", return_value=""),
            redirect_stdout(io.StringIO()),
        ):
            self.assertEqual(draft.main(), 2)


if __name__ == "__main__":
    unittest.main()
