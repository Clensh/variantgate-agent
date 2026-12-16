"""Real LangGraph checkpoints, scripted decisions and a shop spy. No network."""

import unittest
from contextlib import ExitStack
from unittest.mock import call, patch
from uuid import uuid4

from langgraph.types import Command

from shop import Shop

with patch.dict("os.environ", VARIANTGATE_KEY="offline-demo"):
    import refund_graph as demo


class ApprovalScope(unittest.TestCase):
    def setUp(self):
        self.thread = str(uuid4())
        self.config = {"configurable": {"thread_id": self.thread}}
        patches = ExitStack()
        self.addCleanup(patches.close)
        self.api = patches.enter_context(patch.object(demo, "approvals"))
        self.shop = patches.enter_context(patch.object(demo.shop, "refund"))
        self.request = str(uuid4())
        self.api.ask.return_value = {"id": self.request}
        self.api.check.return_value = {"id": self.request, "status": "pending", "allowed": False}
        demo.run({"order_id": "1182", "amount_eur": "49.00"}, self.thread)
        self.assertTrue(demo.graph.get_state(self.config).interrupts)
        summary = self.api.ask.call_args.args[1]
        self.answer = dict(
            id=self.request,
            status="approved",
            allowed=True,
            paused=False,
            action="payment.refund",
            currency="EUR",
            amount="49",
            details={"order": "1182"},
            approved_amount="20.00",
            summary=summary,
            approved_summary=summary,
        )
        self.api.check.return_value = self.answer
        self.addCleanup(demo.waiting.pop, self.request, None)

    def edit(self, **changes):
        demo.graph.update_state(self.config, changes, as_node="ask")

    def resume(self):
        demo.run(Command(resume=True), self.thread)
        self.api.ask.assert_called_once()

    def test_changing_order_requires_new_review(self):
        self.edit(order_id="1183")
        self.resume()
        self.shop.assert_not_called()

    def test_even_a_lower_proposed_amount_needs_new_review(self):
        self.edit(amount_eur="10.00")
        self.resume()
        self.shop.assert_not_called()

    def test_an_internal_note_keeps_the_reviewers_lower_amount(self):
        self.edit(note="Customer called back")
        self.resume()
        self.assertEqual(demo.graph.get_state(self.config).values["note"], "Customer called back")
        self.shop.assert_called_once_with("1182", "20.00", idempotency_key=self.request)

    def test_a_pause_between_nodes_blocks_execution(self):
        self.api.check.side_effect = [self.answer, dict(self.answer, paused=True, allowed=False)]
        self.resume()
        self.shop.assert_not_called()

    def test_another_currency_cannot_authorize_euros(self):
        self.answer["currency"] = "USD"
        self.resume()
        self.shop.assert_not_called()

    def test_denial_stops_the_graph(self):
        self.answer.update(status="denied", allowed=False)
        self.resume()
        self.shop.assert_not_called()

    def test_a_different_request_id_cannot_be_substituted(self):
        self.edit(approval_id="another")
        self.answer["id"] = "another"
        self.resume()
        self.shop.assert_not_called()

    def test_a_different_action_cannot_authorize_a_refund(self):
        self.answer["action"] = "order.cancel"
        self.resume()
        self.shop.assert_not_called()

    def test_a_reworded_approval_requires_review(self):
        self.answer["approved_summary"] = "Issue store credit"
        self.resume()
        self.shop.assert_not_called()

    def test_a_missing_approved_amount_stops_execution(self):
        self.answer["approved_amount"] = None
        self.resume()
        self.shop.assert_not_called()

    def test_an_increase_is_refused(self):
        self.answer["approved_amount"] = "50"
        self.resume()
        self.shop.assert_not_called()

    def test_invalid_money_is_refused(self):
        self.edit(amount_eur="unknown")
        self.resume()
        self.shop.assert_not_called()

    def test_containment_ends_the_wait_without_a_refund(self):
        self.answer.update(paused=True, allowed=False, pause="contained")
        self.resume()
        self.assertFalse(demo.graph.get_state(self.config).interrupts)
        self.shop.assert_not_called()

    def test_a_workspace_pause_waits_for_a_fresh_read(self):
        self.answer.update(paused=True, allowed=False, pause="workspace")
        self.resume()
        self.shop.assert_not_called()
        self.assertTrue(demo.graph.get_state(self.config).interrupts)
        self.answer.update(paused=False, allowed=True, pause=None)
        self.resume()
        self.shop.assert_called_once_with("1182", "20.00", idempotency_key=self.request)

    def test_lost_reply_and_edited_note_replay_the_same_refund(self):
        self.replay(edit_note=True)

    def test_retrying_the_failed_node_reuses_the_same_refund(self):
        self.replay(edit_note=False)

    def replay(self, *, edit_note):
        provider = Shop()
        receipts = []

        def lose_first_reply(*args, **kwargs):
            receipts.append(provider.refund(*args, **kwargs))
            if len(receipts) == 1:
                raise TimeoutError("Lost reply after acceptance")
            return receipts[-1]

        self.shop.side_effect = lose_first_reply
        with self.assertRaises(TimeoutError):
            self.resume()
        self.api.report_outcome.assert_not_called()
        if edit_note:
            self.edit(note="Called again")
        demo.run(None, self.thread)

        expected = call("1182", "20.00", idempotency_key=self.request)
        self.assertEqual(self.shop.call_args_list, [expected, expected])
        self.assertEqual(receipts[0], receipts[1])
        self.api.ask.assert_called_once()
        self.api.report_outcome.assert_called_once_with(
            self.request, "succeeded", f"refund {receipts[0]}"
        )

    def test_provider_rejects_reusing_a_key_for_different_terms(self):
        provider = Shop()
        provider.refund("1182", "20.00", idempotency_key=self.request)
        with self.assertRaises(ValueError):
            provider.refund("1182", "49.00", idempotency_key=self.request)
