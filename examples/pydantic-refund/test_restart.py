"""Reopen the saved conversation with a fresh agent and database connection."""

import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock

from restart import resume, start


class RestartTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / "trial.db"
        self.client = Mock()
        self.client.ask.return_value = {"id": "request-a"}
        self.client.check.return_value = {
            "id": "request-a",
            "action": "demo.refund",
            "status": "approved",
            "details": {"order": "A1", "euros": 25},
            "paused": False,
            "allowed": True,
            "changed": False,
        }

    def save(self, inbox=True):
        with closing(sqlite3.connect(self.file)) as db:
            start(db, self.client if inbox else None)

    def finish(self, prompt=None):
        with closing(sqlite3.connect(self.file)) as db:
            resume(db, lambda: self.client, prompt)
            return db.execute("SELECT * FROM ledger").fetchall()

    def test_two_reviewers_record_only_one_refund(self):
        self.save(inbox=False)

        def second_review(_):
            self.assertEqual(self.finish(lambda _: "approve"), [("A1", 25)])
            return "approve"

        self.assertEqual(self.finish(second_review), [("A1", 25)])

    def test_an_empty_local_answer_is_final(self):
        self.save(inbox=False)
        self.assertEqual(self.finish(lambda _: ""), [])
        self.assertEqual(self.finish(lambda _: "approve"), [])

    def test_pending_can_resume_using_the_original_request(self):
        self.save()
        self.client.check.return_value.update(status="pending", allowed=False)
        self.assertEqual(self.finish(), [])
        self.client.check.return_value.update(status="approved", allowed=True)
        self.assertEqual(self.finish(), [("A1", 25)])
        self.client.ask.assert_called_once()
        self.client.check.assert_called_with("request-a")

    def test_no_second_check_after_commit(self):
        self.save()
        self.finish()
        self.assertEqual(self.finish(), [("A1", 25)])
        self.client.check.assert_called_once()

    def test_a_paused_workspace_blocks_the_refund(self):
        self.save()
        self.client.check.return_value.update(paused=True)
        self.assertEqual(self.finish(), [])

    def test_approval_inside_cancel_window_waits(self):
        self.save()
        self.client.check.return_value.update(allowed=False)
        self.assertEqual(self.finish(), [])

    def test_edited_approval_refuses_the_original_order(self):
        self.save()
        self.client.check.return_value.update(changed=True)
        self.assertEqual(self.finish(), [])

    def test_terminal_refusals_are_final(self):
        for status in ("denied", "expired", "withdrawn"):
            with self.subTest(status=status):
                self.file = self.file.with_name(status)
                self.save()
                self.client.check.return_value.update(status=status, allowed=False)
                self.assertEqual(self.finish(), [])
                self.client.check.return_value.update(status="approved", allowed=True)
                self.assertEqual(self.finish(), [])

    def test_unavailable_inbox_never_falls_back_to_local_review(self):
        self.save()
        self.client.check.side_effect = TimeoutError
        with self.assertRaises(TimeoutError):
            self.finish(lambda _: "approve")
        self.client.check.side_effect = None
        self.assertEqual(self.finish(), [("A1", 25)])

    def test_mismatched_response_is_refused(self):
        self.save()
        for field in ("id", "action", "details"):
            with self.subTest(field=field):
                decision = self.client.check.return_value
                original = decision[field]
                decision[field] = "different"
                with self.assertRaises(ValueError):
                    self.finish()
                decision[field] = original

    def test_different_saved_call_cannot_use_the_decision(self):
        self.save()
        with closing(sqlite3.connect(self.file)) as db, db:
            db.execute("UPDATE pause SET call_id = 'another-call'")
        with self.assertRaises(ValueError):
            self.finish()
        self.client.check.assert_not_called()
