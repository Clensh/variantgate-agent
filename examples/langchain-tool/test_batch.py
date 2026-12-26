"""Exercise the actual cells with the locked middleware and LangChain."""

import json
import runpy
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory


class BatchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        book = json.loads(Path(__file__).with_name("batch.ipynb").read_text())
        cells = ["".join(c["source"]) for c in book["cells"] if c["cell_type"] == "code"]
        install, *program = cells
        if not install.startswith("%pip install"):
            raise ValueError("Expected the dependency cell first")
        with TemporaryDirectory() as folder, redirect_stdout(StringIO()):
            script = Path(folder) / "batch.py"
            script.write_text("\n\n".join(program))
            cls.notebook = runpy.run_path(str(script))

    def trial(self, *args, **kwargs):
        with redirect_stdout(StringIO()):
            return self.notebook["batch"](*args, **kwargs)

    def test_run_all_denies_both_invoices(self):
        self.assertEqual(self.notebook["ledger"], {})

    def test_a_single_approval_records_only_the_small_invoice(self):
        self.assertEqual(self.trial("approve", "deny"), {"A1": "25.00"})

    def test_the_first_proposal_cannot_take_the_other_approval(self):
        self.assertEqual(self.trial("approve", "deny", reverse=True), {"A1": "25.00"})

    def test_a_changed_amount_needs_a_new_decision(self):
        self.assertEqual(self.trial("approve", "deny", proposed="250.00"), {})

    def test_an_unknown_answer_cannot_authorize_the_large_invoice(self):
        self.assertEqual(self.trial("deny", "yes"), {})

    def test_two_explicit_approvals_record_both_invoices(self):
        self.assertEqual(self.trial("approve", "approve"), {"A1": "25.00", "B2": "2500.00"})
