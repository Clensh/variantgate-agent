"""Check the actual ledger after both LangChain tool calls."""

import unittest
from unittest.mock import patch

from two_invoices import Terminal, run


def trial(*choices):
    with patch("builtins.input", side_effect=choices), patch("builtins.print"):
        return run(Terminal())


class InvoiceTests(unittest.TestCase):
    def test_approval_does_not_carry_over_to_the_larger_invoice(self):
        self.assertEqual(trial("approve", ""), ["A1 €25.00"])

    def test_second_call_can_be_approved_independently(self):
        self.assertEqual(trial("", "approve"), ["B2 €2500.00"])

    def test_lowering_the_amount_blocks_the_original_call(self):
        self.assertEqual(trial("lower", "lower"), [])

    def test_ambiguous_input_denies(self):
        self.assertEqual(trial("yes", "approve?"), [])

    def test_closed_input_denies(self):
        self.assertEqual(trial(EOFError, EOFError), [])
