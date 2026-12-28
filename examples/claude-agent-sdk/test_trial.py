import unittest
from unittest.mock import Mock, patch

from claude_agent_sdk import PermissionResultDeny, ToolPermissionContext
from trial import APPROVED, PROPOSAL, REQUEST, inbox, permission, run


class PreviewTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.calls = []

    async def replay(self, **changes):
        return await run(lambda: {**APPROVED, **changes}, self.calls)

    async def test_plain_approval_sends_the_original_order_to_mcp(self):
        await self.replay()
        self.assertEqual(self.calls, [{"order": "1182", "euros": "49.00"}])

    async def test_reduction_replaces_the_original_amount_at_the_tool(self):
        await self.replay(changed=True, approved_amount="20.00")
        self.assertEqual(self.calls, [{"order": "1182", "euros": "20.00"}])

    async def test_denial_never_calls_the_tool(self):
        self.assertEqual(await self.replay(allowed=False, status="denied"), "Stopped")
        self.assertEqual(self.calls, [])

    async def test_incomplete_or_contradictory_permissions_stop_before_dispatch(self):
        for field in ("allowed", "paused", "changed", "approved_amount", "approved_summary"):
            with self.subTest(field=field):
                await run(
                    lambda k=field: {k2: v for k2, v in APPROVED.items() if k2 != k}, self.calls
                )
                self.assertEqual(self.calls, [])

    async def test_approval_must_be_current_and_explicit(self):
        for change in (
            {"paused": True},
            {"status": "pending"},
            {"status": "expired"},
            {"status": "denied"},
            {"allowed": 1},
            {"allowed": False},
        ):
            with self.subTest(change=change):
                await self.replay(**change)
                self.assertEqual(self.calls, [])

    async def test_approval_for_different_terms_is_refused(self):
        for field in (*REQUEST, "approved_summary"):
            with self.subTest(field=field):
                await self.replay(**{field: "different"})
                self.assertEqual(self.calls, [])

    async def test_only_a_strict_reduction_is_supported_on_edit(self):
        for value in ("49.00", "50.00", "0.00", "-1.00", "1.234", "NaN", True, 20, None):
            with self.subTest(amount=value):
                await self.replay(changed=True, approved_amount=value)
                self.assertEqual(self.calls, [])

    async def test_an_unmarked_amount_change_stops(self):
        await self.replay(approved_amount="20.00")
        self.assertEqual(self.calls, [])

    async def test_an_unexpected_call_never_reaches_the_reviewer(self):
        review = Mock()
        ask = permission(review)
        for name, args in [
            ("Bash", PROPOSAL),
            ("mcp__shop__preview_refund", {**PROPOSAL, "order": "9"}),
        ]:
            self.assertIsInstance(
                await ask(name, args, ToolPermissionContext()), PermissionResultDeny
            )
        review.assert_not_called()

    async def test_live_mode_uses_the_wait_result_for_the_exact_preview(self):
        with patch("trial.getpass", return_value="fixture"), patch("trial.ApprovalClient") as ctor:
            client = ctor.return_value
            client.ask.return_value = {"status": "pending"}
            client.wait.return_value = {**APPROVED, "changed": True, "approved_amount": "12.50"}
            await run(inbox(), self.calls)
            client.ask.assert_called_once_with(**REQUEST, ttl_seconds=180, wait_seconds=30)
            client.wait.assert_called_once_with({"status": "pending"}, timeout=150)
            self.assertEqual(self.calls, [{"order": "1182", "euros": "12.50"}])

    async def test_empty_key_stops_before_requesting_a_decision(self):
        with patch("trial.getpass", return_value=" "), self.assertRaises(SystemExit):
            inbox()

    async def test_review_failure_does_not_invoke_the_tool(self):
        with self.assertRaises(RuntimeError):
            await run(Mock(side_effect=RuntimeError("Unavailable")), self.calls)
        self.assertEqual(self.calls, [])
