"""Check actual SDK invocations and writes, independent of the model's reply."""

import json
import unittest
from pathlib import Path
from unittest.mock import patch

from inbox import run
from replay import trial
from variantgate import ApprovalClient


class ReplayTests(unittest.IsolatedAsyncioTestCase):
    async def test_default_run_makes_no_tool_calls(self):
        self.assertEqual(await trial(), ([], []))

    async def test_approval_runs_twice_but_records_one_shipment(self):
        self.assertEqual(await trial("approve"), (["A17", "A17"], ["A17"]))

    async def test_an_answer_for_another_order_is_refused(self):
        self.assertEqual(await trial("approve", changed=True), ([], []))

    async def test_unrecognized_decision_is_refused(self):
        self.assertEqual(await trial("yes"), ([], []))

    def test_notebook_runs_the_same_program_with_denial_by_default(self):
        path = Path(__file__).with_name("replay.ipynb")
        cells = json.loads(path.read_text())["cells"]
        install, *code, demo = ["".join(c["source"]) for c in cells if c["cell_type"] == "code"]
        self.assertEqual(
            install,
            "%pip install -q " + path.with_name("requirements.txt").read_text().splitlines()[0],
        )
        self.assertEqual("\n\n\n".join(code), path.with_suffix(".py").read_text().strip())
        self.assertEqual(demo, 'attempts, shipments = await trial("deny", changed=False)')

    async def inbox(self, **changes):
        decision = dict(id="test", status="approved", allowed=True, paused=False, changed=False)
        decision.update(changes)
        client = ApprovalClient("test", key="fake")
        with (
            patch.object(client, "ask", return_value=decision),
            patch.object(client, "report_outcome") as report,
        ):
            return await run(client), report

    async def test_inbox_approval_resumes_once(self):
        calls, report = await self.inbox()
        self.assertEqual(calls, ["A17"])
        report.assert_called_once_with("test", "succeeded", None)

    async def test_inbox_refusal_stops_the_tool(self):
        calls, _ = await self.inbox(status="denied", allowed=False)
        self.assertEqual(calls, [])

    async def test_edit_stops_the_original_order(self):
        calls, _ = await self.inbox(changed=True)
        self.assertEqual(calls, [])

    async def test_pause_stops_an_approved_order(self):
        calls, _ = await self.inbox(paused=True, allowed=False)
        self.assertEqual(calls, [])

    async def test_expired_request_never_ships(self):
        calls, _ = await self.inbox(status="expired", allowed=False)
        self.assertEqual(calls, [])
