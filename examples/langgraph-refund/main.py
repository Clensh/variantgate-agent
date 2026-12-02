"""Start a refund, wait for a person in VariantGate, then resume the graph.

    export VARIANTGATE_KEY=...   # an agent key from variantgate.com/connect
    python main.py 1182 49.00

The request appears in your VariantGate inbox. Approve or deny it there (or
from Slack, Telegram or email); this script polls for the answer. In
production, webhook.py wakes the graph instead and no process waits.
"""

import sys

from langgraph.types import Command

from refund_graph import approvals, graph, run

POLL_SECONDS = 30  # the API holds each check open for up to 30 s


def main(order_id: str, amount_eur: str) -> None:
    thread = f"refund-{order_id}"
    result = run({"order_id": order_id, "amount_eur": amount_eur}, thread)
    request_id = graph.get_state({"configurable": {"thread_id": thread}}).values["approval_id"]
    print(f"Asked a person: request {request_id}. Decide it in your inbox.")
    while graph.get_state({"configurable": {"thread_id": thread}}).interrupts:
        approvals.check(request_id, wait_seconds=POLL_SECONDS)  # returns early once decided
        result = run(Command(resume=True), thread)
    print(result["result"])


if __name__ == "__main__":
    order, amount = sys.argv[1:3] if len(sys.argv) >= 3 else ("1182", "49.00")
    main(order, amount)
