"""Which tool calls are asked about, and what the request says."""

import pytest

from langchain_variantgate import VariantGateMiddleware
from support import FakeApprovals, Ran, call_request, middleware


def test_every_tool_is_asked_about_when_none_are_named() -> None:
    approvals = FakeApprovals()

    middleware(approvals).wrap_tool_call(call_request("delete_branch"), Ran())

    assert approvals.asked[0]["action"] == "tool.delete_branch"


def test_a_tool_left_off_the_list_runs_without_asking() -> None:
    approvals = FakeApprovals()
    ran = Ran()

    middleware(approvals, ["send_invoice"]).wrap_tool_call(call_request("search_docs"), ran)

    assert ran.count == 1
    assert approvals.asked == []


def test_a_tool_mapped_to_false_runs_without_asking() -> None:
    approvals = FakeApprovals()
    tools = {"send_invoice": True, "search_docs": False}

    middleware(approvals, tools).wrap_tool_call(call_request("search_docs"), Ran())

    assert approvals.asked == []


def test_a_single_tool_name_is_refused_instead_of_read_letter_by_letter() -> None:
    with pytest.raises(TypeError, match="list of tool names"):
        VariantGateMiddleware("send_invoice", client=FakeApprovals())


def test_the_default_summary_names_the_tool_and_its_arguments() -> None:
    approvals = FakeApprovals()

    middleware(approvals).wrap_tool_call(call_request(args={"to": "ana@example.com"}), Ran())

    assert approvals.asked[0]["summary"] == 'Run the tool send_invoice with to="ana@example.com"'
    assert approvals.asked[0]["details"] == {
        "tool": "send_invoice",
        "arguments": {"to": "ana@example.com"},
    }


def test_a_policy_writes_the_action_summary_and_amount() -> None:
    approvals = FakeApprovals()
    policy = {
        "action": "invoice.send",
        "summary": lambda args: f"Invoice {args['to']} for {args['total']} EUR",
        "amount": lambda args: args["total"],
        "currency": "EUR",
    }
    call = call_request(args={"to": "ana@example.com", "total": "120.00"})

    middleware(approvals, {"send_invoice": policy}).wrap_tool_call(call, Ran())

    asked = approvals.asked[0]
    assert (asked["action"], asked["amount"], asked["currency"]) == (
        "invoice.send",
        "120.00",
        "EUR",
    )
    assert asked["summary"] == "Invoice ana@example.com for 120.00 EUR"


def test_a_long_call_is_cut_to_what_the_api_takes() -> None:
    approvals = FakeApprovals()

    middleware(approvals).wrap_tool_call(call_request(args={"body": "x" * 20000}), Ran())

    assert len(approvals.asked[0]["summary"]) == 2000
    assert approvals.asked[0]["details"]["arguments"].endswith("… (cut)")


def test_the_agent_name_and_time_limit_go_with_the_request() -> None:
    approvals = FakeApprovals()

    middleware(approvals, agent="billing-agent", ttl_seconds=600).wrap_tool_call(
        call_request(), Ran()
    )

    assert (approvals.asked[0]["agent"], approvals.asked[0]["ttl_seconds"]) == (
        "billing-agent",
        600,
    )


def test_a_call_without_arguments_still_gets_a_readable_summary() -> None:
    approvals = FakeApprovals()
    request = call_request()
    request.tool_call["args"] = {}

    middleware(approvals).wrap_tool_call(request, Ran())

    assert approvals.asked[0]["summary"] == "Run the tool send_invoice with no arguments"


def test_a_blank_written_summary_falls_back_to_the_tool_name() -> None:
    approvals = FakeApprovals()
    policy = {"summary": lambda args: "  "}

    middleware(approvals, {"send_invoice": policy}).wrap_tool_call(call_request(), Ran())

    assert approvals.asked[0]["summary"] == "Run the tool send_invoice"
