"""Run with python -m unittest discover -s examples/pydantic-refund."""

import json
import unittest
from unittest.mock import Mock

from pydantic_ai import ConversationTypeAdapter
from refund import Ledger, inbox, pause, replay, resume_refund, scope


class ReplayTests(unittest.TestCase):
    def test_denial_survives_both_resumes(self):
        for choice in ("", "no", "yes", "Approve"):
            with self.subTest(choice=choice):
                ledger = Ledger(False)
                replay(ledger, Mock(return_value=choice))
                self.assertEqual(ledger.calls, 0)

    def test_one_decision_can_execute_the_tool_twice(self):
        decide = Mock(return_value="approve")
        ledger = Ledger(False)
        replay(ledger, decide)
        decide.assert_called_once_with("Simulate €25 for A1? Type approve: ")
        self.assertEqual(ledger.entries, [("A1", 25), ("A1", 25)])

    def test_duplicate_check_keeps_one_entry_across_two_calls(self):
        ledger = Ledger(True)
        replay(ledger, Mock(return_value="approve"))
        self.assertEqual(ledger.calls, 2)
        self.assertEqual(ledger.entries, [("A1", 25)])


class InboxTests(unittest.TestCase):
    def setUp(self):
        self.ledger = Ledger(True)
        self.client = Mock()
        self.client.wait.return_value = dict(
            id="demo", status="approved", allowed=True, paused=False, changed=False
        )

    def test_approval_records_only_the_amount_shown(self):
        inbox(self.ledger, self.client)
        self.client.ask.assert_called_once()
        fields = self.client.ask.call_args.kwargs
        self.assertEqual(fields["action"], "demo.refund")
        self.assertEqual((fields["amount"], fields["currency"]), (25, "EUR"))
        self.assertEqual(self.ledger.entries, [("A1", 25)])
        self.client.report_outcome.assert_called_once_with("demo", "succeeded", None)

    def test_refused_or_changed_calls_never_reach_the_ledger(self):
        for changes in (
            {"status": "denied", "allowed": False},
            {"status": "expired", "allowed": False},
            {"paused": True, "allowed": False},
            {"changed": True, "approved_summary": "Simulate €10"},
        ):
            with self.subTest(changes=changes):
                self.client.wait.return_value = (
                    dict(id="demo", status="approved", allowed=True, paused=False, changed=False)
                    | changes
                )
                inbox(self.ledger, self.client)
                self.assertEqual(self.ledger.calls, 0)


class ScopeTests(unittest.TestCase):
    def test_changed_amount_uses_the_reviewed_euros(self):
        ledger = Ledger(True)
        decide = Mock(return_value="approve")
        scope(ledger, decide, {"euros": 2500})
        decide.assert_called_once_with("Simulate €25 for A1? Type approve: ")
        self.assertEqual(ledger.entries, [("A1", 25)])

    def test_changed_recipient_order_cannot_take_the_approval(self):
        ledger = Ledger(True)
        scope(ledger, Mock(return_value="approve"), {"order": "B2"})
        self.assertEqual(ledger.entries, [("A1", 25)])

    def test_edited_history_cannot_turn_a_refusal_into_a_refund(self):
        for choice in ("", "yes", "Approve", "deny"):
            with self.subTest(choice=choice):
                ledger = Ledger(True)
                scope(ledger, Mock(return_value=choice), {"order": "B2", "euros": 2500})
                self.assertEqual(ledger.calls, 0)

    def test_a_different_call_needs_its_own_review(self):
        for edit in ({"tool_name": "other"}, {"tool_call_id": "unreviewed"}):
            with self.subTest(edit=edit):
                ledger = Ledger(True)
                agent, paused = pause(ledger)
                (call,) = paused.output.approvals
                saved = json.loads(ConversationTypeAdapter.dump_json(paused.conversation))
                saved["messages"][-1]["parts"][0].update(edit)
                shown = dict(paused.output.validated_args[call.tool_call_id])
                with self.assertRaisesRegex(ValueError, "Unexpected refund call"):
                    resume_refund(agent, json.dumps(saved), call.tool_call_id, shown, "approve")
                self.assertEqual(ledger.calls, 0)
