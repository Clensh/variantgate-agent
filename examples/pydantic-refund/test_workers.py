"""Run the notebook's definitions in the package's locked environment."""

import asyncio
import json
import runpy
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from textwrap import indent


def code_cells():
    book = json.loads(Path(__file__).with_name("workers.ipynb").read_text())
    return ["".join(cell["source"]) for cell in book["cells"] if cell["cell_type"] == "code"]


def load_workers():
    _, shop, workers, demo = code_cells()
    entry = "async def demo():\n" + indent(demo, "    ")
    with TemporaryDirectory() as folder:
        module = Path(folder) / "workers.py"
        module.write_text(f"{shop}\n{workers}\n{entry}")
        return runpy.run_path(str(module))


class WorkerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workers = load_workers()

    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "shop.db"

    def experiment(self, choice, protected):
        return asyncio.run(self.workers["experiment"](self.path, choice, protected))

    def test_running_all_cells_defaults_to_denial(self):
        with redirect_stdout(StringIO()) as output:
            asyncio.run(self.workers["demo"]())

        totals = [
            line.split("Total: € ")[1]
            for line in output.getvalue().splitlines()
            if "Total: € " in line
        ]
        self.assertEqual(totals, ["0", "0"])

    def test_denial_stops_both_workers(self):
        self.assertEqual(self.experiment("deny", True), ([], []))

    def test_an_unrecognized_choice_does_not_authorize_a_refund(self):
        self.assertEqual(self.experiment("yes", False), ([], []))

    def test_without_a_constraint_both_workers_record_the_refund(self):
        calls, rows = self.experiment("approve", False)
        self.assertEqual(calls, ["Recorded", "Recorded"])
        self.assertEqual(rows, [("R1", "A1", 25)] * 2)

    def test_two_workers_share_one_refund(self):
        calls, rows = self.experiment("approve", True)
        self.assertEqual(calls, ["Already recorded", "Recorded"])
        self.assertEqual(rows, [("R1", "A1", 25)])

    def test_id_cannot_be_reused_for_another_amount_or_order(self):
        self.workers["create_shop"](self.path, True)
        record = self.workers["record"]
        record(self.path, "R1", "A1", 25)
        for order, amount in [("A1", 2500), ("B2", 25)]:
            with self.subTest(order=order, amount=amount), self.assertRaises(ValueError):
                record(self.path, "R1", order, amount)

    def test_second_partial_refund_has_its_own_id(self):
        self.workers["create_shop"](self.path, True)
        record = self.workers["record"]
        record(self.path, "R1", "A1", 25)
        self.assertEqual(record(self.path, "R2", "A1", 10), "Recorded")
