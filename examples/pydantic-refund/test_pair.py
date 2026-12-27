"""One approval must never release the other call in the same model response."""

import unittest
from unittest.mock import Mock

from refund import Ledger, inbox, pair, pair_model


class PairTests(unittest.TestCase):
    def setUp(self):
        self.ledger = Ledger(True)

    def test_reverse_review_approves_only_the_second_order(self):
        decide = Mock(side_effect=["approve", ""])
        pair(self.ledger, decide)
        self.assertIn("B2", decide.call_args_list[0].args[0])
        self.assertEqual(self.ledger.entries, [("B2", 25)])

    def test_approval_of_first_order_does_not_cover_second(self):
        pair(self.ledger, Mock(side_effect=["deny", "approve"]))
        self.assertEqual(self.ledger.entries, [("A1", 25)])

    def test_no_explicit_decision_runs_neither_call(self):
        pair(self.ledger, Mock(side_effect=["yes", ""]))
        self.assertEqual(self.ledger.calls, 0)

    def test_two_approvals_record_both_orders(self):
        pair(self.ledger, Mock(return_value="approve"))
        self.assertCountEqual(self.ledger.entries, [("A1", 25), ("B2", 25)])

    def test_inbox_reports_success_only_for_the_approved_order(self):
        client = Mock()
        client.ask.side_effect = lambda **fields: fields["details"]["arguments"]["order"]
        client.wait.side_effect = lambda order, timeout: {
            "id": order,
            "status": "approved" if order == "B2" else "denied",
            "allowed": order == "B2",
            "paused": False,
            "changed": False,
        }
        output = inbox(self.ledger, client, pair_model)
        self.assertIn("A1: not recorded", output)
        self.assertIn("B2: recorded", output)
        self.assertCountEqual(
            [call.kwargs["summary"] for call in client.ask.call_args_list],
            ["Simulate €25 for A1 in memory", "Simulate €25 for B2 in memory"],
        )
        self.assertEqual(self.ledger.entries, [("B2", 25)])
        client.report_outcome.assert_called_once_with("B2", "succeeded", None)

    def test_one_changed_approval_does_not_run_that_order(self):
        client = Mock()
        client.ask.side_effect = lambda **fields: fields["details"]["arguments"]["order"]
        client.wait.side_effect = lambda order, timeout: {
            "id": order,
            "status": "approved",
            "allowed": True,
            "paused": False,
            "changed": order == "B2",
            "approved_summary": "Simulate €10 for B2",
        }
        inbox(self.ledger, client, pair_model)
        self.assertEqual(self.ledger.entries, [("A1", 25)])
