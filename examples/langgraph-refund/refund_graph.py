"""A LangGraph refund that waits for a person's yes in VariantGate.

The graph asks once, pauses at an interrupt (no worker is held while a person
decides), and refunds only what was approved. main.py runs it; webhook.py
wakes it in production.
"""

import contextlib
from typing import TypedDict

from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt
from variantgate import ApprovalClient, VariantGateError, is_allowed

from shop import shop  # your payment code; shop.py is a stand-in that prints

approvals = ApprovalClient("refund-graph")  # reads VARIANTGATE_KEY
waiting: dict[str, str] = {}  # request id -> thread id; a table in production


class Refund(TypedDict, total=False):
    order_id: str
    amount_eur: str
    approval_id: str
    result: str


def ask(state: Refund, config: RunnableConfig) -> Refund:
    """Ask once. The id lands in the checkpoint, so a resume never asks again."""
    asked = approvals.ask(
        "payment.refund",
        f"Refund €{state['amount_eur']} for order {state['order_id']}",
        amount=state["amount_eur"],
        currency="EUR",
        details={"order": state["order_id"]},
        ttl_seconds=24 * 3600,
    )
    waiting[asked["id"]] = config["configurable"]["thread_id"]
    return {"approval_id": asked["id"]}


def record(request_id: str, outcome: str, note: str) -> None:
    """Record how it went. Best effort: the graph must end even if this fails."""
    with contextlib.suppress(VariantGateError):
        approvals.report_outcome(request_id, outcome, note)


def stop(request_id: str, result: str, failure: str = "") -> Command:
    """End without a refund. The request is settled, so stop watching it."""
    if failure:
        record(request_id, "failed", failure)
    waiting.pop(request_id, None)
    return Command(goto=END, update={"result": result})


def wait_for_person(state: Refund) -> Command:
    """Pause the graph until the request is settled, then route on the answer."""
    decision = approvals.check(state["approval_id"])
    on_hold = decision["status"] == "approved" and decision["paused"]
    if decision["status"] == "pending" or on_hold:
        interrupt({"approval_id": state["approval_id"]})
        return Command(goto="wait_for_person")  # resumed: read the answer again
    if not is_allowed(decision):
        return stop(decision["id"], f"Not refunded: {decision['status']}.")
    if decision["approved_summary"] != decision["summary"]:
        why = "approved with other wording"
        return stop(decision["id"], f"Not refunded: {why}.", why)
    if decision["approved_amount"] is None:
        # It was asked with an amount, so an approval carries one. Never guess it.
        why = "approved without an amount"
        return stop(decision["id"], f"Not refunded: {why}.", why)
    # A person may approve less than was asked: refund what was approved.
    return Command(goto="refund", update={"amount_eur": decision["approved_amount"]})


def refund(state: Refund) -> Refund:
    refund_id = shop.refund(state["order_id"], state["amount_eur"])
    # The money moved: never fail the node over the record, or a retry refunds twice.
    record(state["approval_id"], "succeeded", f"refund {refund_id}")
    waiting.pop(state["approval_id"], None)  # settled: only now stop watching it
    return {"result": f"Refunded €{state['amount_eur']} for order {state['order_id']}."}


builder = StateGraph(Refund)
builder.add_node(ask)
builder.add_node(wait_for_person, destinations=("refund", "wait_for_person", END))
builder.add_node(refund)
builder.add_edge(START, "ask")
builder.add_edge("ask", "wait_for_person")
builder.add_edge("refund", END)
graph = builder.compile(checkpointer=InMemorySaver())  # a durable checkpointer in production


def run(graph_input: Refund | Command | None, thread: str) -> dict:
    """Start, resume or finish a thread. Every invoke goes through here: "sync" saves
    each step before the next starts, so a crash during the refund never rolls the
    graph back to its interrupt, where a resume would refund again."""
    return graph.invoke(graph_input, {"configurable": {"thread_id": thread}}, durability="sync")
