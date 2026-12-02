"""Production wake-up: VariantGate calls this when a request is decided.

Run with: flask --app webhook run. Set VARIANTGATE_WEBHOOK_SECRET to the
signing secret of the webhook you add in Settings. The webhook is only a
wake-up; the graph reads the answer from the API itself.
"""

import os
import threading

from flask import Flask, request
from langgraph.types import Command
from variantgate import WebhookVerificationError, verify_webhook

from refund_graph import graph, run, waiting

app = Flask(__name__)
DECIDED = {"request.approved", "request.denied", "request.expired"}
resuming: set[str] = set()  # threads this process is resuming now
resuming_lock = threading.Lock()


def resume(thread: str) -> None:
    """Wake a graph paused at its interrupt. A graph still running reads the answer itself."""
    with resuming_lock:
        if thread in resuming:
            return  # two resumes at once would both refund
        resuming.add(thread)
    try:
        if graph.get_state({"configurable": {"thread_id": thread}}).interrupts:
            run(Command(resume=True), thread)
    finally:
        with resuming_lock:
            resuming.discard(thread)


@app.post("/variantgate")
def variantgate_webhook():
    try:
        event = verify_webhook(
            os.environ["VARIANTGATE_WEBHOOK_SECRET"], request.headers, request.get_data()
        )
    except WebhookVerificationError:
        return "", 400
    thread = waiting.get(event["data"].get("request_id", ""))
    if event["type"] in DECIDED and thread:
        resume(thread)  # only a wake-up: the graph reads the answer itself
    return "", 204
