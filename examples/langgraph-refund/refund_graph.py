"""A LangGraph refund that waits for a person's yes in VariantGate.

The graph asks once, pauses at an interrupt (no worker is held while a person
decides), and refunds only what was approved. main.py runs it; webhook.py
wakes it in production.
"""

import contextlib
from decimal import Decimal, InvalidOperation
from typing import TypedDict

from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt
from variantgate import ApprovalClient, Decision, VariantGateError, is_allowed

from shop import shop  # your payment code; shop.py is a stand-in that prints

approvals = ApprovalClient("refund-graph")  # reads VARIANTGATE_KEY
waiting: dict[str, str] = {}  # request id -> thread id; a table in production


class Refund(TypedDict, total=False):
    order_id: str
    amount_eur: str
    note: str  # internal only, never part of the payment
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


def wait_for_person(state: Refund, config: RunnableConfig) -> Command:
    """Pause the graph until the request is settled, then route on the answer."""
    if waiting.get(state["approval_id"]) != config["configurable"]["thread_id"]:
        return Command(goto=END, update={"result": "Not refunded. Wrong request."})
    decision = approvals.check(state["approval_id"])
    on_hold = decision["status"] == "approved" and decision["paused"]
    permanent = decision.get("pause") in ("run", "contained")
    if decision["status"] == "pending" or (on_hold and not permanent):
        interrupt({"approval_id": state["approval_id"]})
        return Command(goto="wait_for_person")  # resumed: read the answer again
    if not is_allowed(decision):
        waiting.pop(state["approval_id"], None)
        return Command(goto=END, update={"result": f"Not refunded: {decision['status']}."})
    return Command(goto="refund")


def matches(state: Refund, decision: Decision) -> bool:
    """Compare the proposal, leaving the reviewer's reduction separate."""
    try:
        proposed = Decimal(state["amount_eur"])
        return (
            decision["id"] == state["approval_id"]
            and decision["action"] == "payment.refund"
            and decision["details"].get("order") == state["order_id"]
            and decision["currency"] == "EUR"
            and decision["approved_summary"] == decision["summary"]
            and proposed.is_finite()
            and proposed == Decimal(decision["amount"] or "")
            and 0 < Decimal(decision["approved_amount"] or "") <= proposed
        )
    except InvalidOperation:
        return False


def refund(state: Refund, config: RunnableConfig) -> Refund:
    if waiting.get(state["approval_id"]) != config["configurable"]["thread_id"]:
        return {"result": "Not refunded. This request does not belong to this thread."}
    # A checkpoint can change even after the wait node has finished.
    decision = approvals.check(state["approval_id"])
    amount = decision["approved_amount"]
    if amount is None or not is_allowed(decision) or not matches(state, decision):
        waiting.pop(state["approval_id"], None)
        return {"result": "Not refunded. Check the proposal and request fresh approval."}
    refund_id = shop.refund(state["order_id"], amount, idempotency_key=state["approval_id"])
    # A lost outcome report must not fail the payment node.
    record(state["approval_id"], "succeeded", f"refund {refund_id}")
    waiting.pop(state["approval_id"], None)  # settled: only now stop watching it
    return {"result": f"Refunded €{amount} for order {state['order_id']}."}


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
