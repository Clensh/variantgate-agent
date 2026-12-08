"""Which tool calls are asked about, and what the request says."""

import pytest

from pydantic_ai_variantgate import VariantGateCapability
from support import ANA, FakeApprovals, Shop, gate

SEARCH = ("search_docs", {"query": "refunds"})
INVOICE = ("send_invoice", ANA)


def test_every_tool_is_asked_about_when_none_are_named() -> None:
    approvals = FakeApprovals()

    Shop().agent(gate(approvals), INVOICE, SEARCH).run_sync("go")

    assert sorted(ask["action"] for ask in approvals.asked) == [
        "tool.search_docs",
        "tool.send_invoice",
    ]


def test_a_tool_left_off_the_list_runs_without_asking() -> None:
    approvals = FakeApprovals()
    shop = Shop()

    shop.agent(gate(approvals, ["send_invoice"]), SEARCH).run_sync("go")

    assert shop.searched == ["refunds"]
    assert approvals.asked == []


def test_a_tool_mapped_to_false_runs_without_asking() -> None:
    approvals = FakeApprovals()
    shop = Shop()

    shop.agent(gate(approvals, {"send_invoice": True, "search_docs": False}), SEARCH).run_sync("go")

    assert shop.searched == ["refunds"]
    assert approvals.asked == []


def test_a_single_tool_name_is_refused_instead_of_read_letter_by_letter() -> None:
    with pytest.raises(TypeError, match="list of tool names"):
        VariantGateCapability("send_invoice", client=FakeApprovals())


def test_a_misspelled_tool_name_refuses_the_call_instead_of_running_it_unasked() -> None:
    approvals = FakeApprovals()
    shop = Shop()

    result = shop.agent(gate(approvals, ["send_invoise"]), INVOICE).run_sync("go")

    assert shop.sent == []
    assert "send_invoise" in result.output
    assert approvals.asked == []


def test_listed_names_that_all_exist_are_asked_about_as_usual() -> None:
    approvals = FakeApprovals()
    shop = Shop()

    shop.agent(gate(approvals, ["send_invoice", "search_docs"]), INVOICE).run_sync("go")

    assert shop.sent == ["ana@example.com"]
    assert len(approvals.asked) == 1


def test_the_default_summary_names_the_tool_and_its_arguments() -> None:
    approvals = FakeApprovals()

    Shop().agent(gate(approvals), INVOICE).run_sync("go")

    asked = approvals.asked[0]
    assert asked["summary"] == 'Run the tool send_invoice with to="ana@example.com", total="120.00"'
    assert asked["details"] == {"tool": "send_invoice", "arguments": ANA}


def test_a_policy_writes_the_action_summary_and_amount() -> None:
    approvals = FakeApprovals()
    policy = {
        "action": "invoice.send",
        "summary": lambda args: f"Invoice {args['to']} for €{args['total']}",
        "amount": lambda args: args["total"],
        "currency": "EUR",
    }

    Shop().agent(gate(approvals, {"send_invoice": policy}), INVOICE).run_sync("go")

    asked = approvals.asked[0]
    assert asked["action"] == "invoice.send"
    assert asked["summary"] == "Invoice ana@example.com for €120.00"
    assert (asked["amount"], asked["currency"]) == ("120.00", "EUR")
