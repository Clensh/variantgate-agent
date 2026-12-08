"""The request fields the API gets, and how long the agent waits."""

from typing import Any

from pydantic_ai_variantgate._request import MAX_DETAIL, MAX_SUMMARY, request_fields
from support import ANA, FakeApprovals, Shop, gate

INVOICE = ("send_invoice", ANA)


def test_a_long_call_is_cut_to_what_the_api_takes() -> None:
    args = {"body": "x" * (MAX_DETAIL + 50)}

    fields = request_fields("send_invoice", args, {}, None, None)

    assert len(fields["summary"]) == MAX_SUMMARY
    assert fields["details"]["arguments"].endswith("… (cut)")


def test_the_agent_name_and_time_limit_go_with_the_request() -> None:
    approvals = FakeApprovals()

    Shop().agent(gate(approvals, agent="billing-agent", ttl_seconds=600), INVOICE).run_sync("go")

    assert approvals.asked[0]["agent"] == "billing-agent"
    assert approvals.asked[0]["ttl_seconds"] == 600


def test_a_call_without_arguments_still_gets_a_readable_summary() -> None:
    fields = request_fields("list_invoices", {}, {}, None, None)

    assert fields["summary"] == "Run the tool list_invoices with no arguments"


def test_a_blank_written_summary_falls_back_to_the_tool_name() -> None:
    policy: Any = {"summary": lambda args: "  "}

    fields = request_fields("send_invoice", ANA, policy, None, None)

    assert fields["summary"] == "Run the tool send_invoice"


def test_the_wait_ends_when_the_agent_says() -> None:
    approvals = FakeApprovals()

    Shop().agent(gate(approvals, timeout=120), INVOICE).run_sync("go")

    assert approvals.asked[0]["wait_seconds"] == 30
    assert 119 < (approvals.waits[0] or 0) <= 120


def test_a_short_timeout_also_bounds_the_first_call() -> None:
    approvals = FakeApprovals()

    Shop().agent(gate(approvals, timeout=4), INVOICE).run_sync("go")

    assert approvals.asked[0]["wait_seconds"] == 4


def test_without_a_timeout_the_agent_waits_until_the_request_expires() -> None:
    approvals = FakeApprovals()

    Shop().agent(gate(approvals), INVOICE).run_sync("go")

    assert approvals.waits == [None]
