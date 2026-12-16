# /// script
# requires-python = ">=3.10"
# dependencies = ["langchain-variantgate==0.1.2"]
# ///
"""Run two calls through LangChain. Only --inbox contacts VariantGate."""

import argparse
import warnings
from getpass import GetPassWarning, getpass

from langchain.agents import create_agent
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage, ToolMessage
from langchain_variantgate import Approvals, VariantGateMiddleware
from variantgate import ApprovalClient


class LocalModel(GenericFakeChatModel):
    """Propose one invoice per turn, regardless of earlier results."""

    def bind_tools(self, tools, **kwargs):
        return self


class Terminal:
    """Simulate decisions for these fixed examples only."""

    def ask(self, action, summary, **request):
        print(summary)
        try:
            choice = input("Type approve, lower to €10 with 'lower', or Enter to deny > ")
        except EOFError:
            choice = ""
        approved = choice in {"approve", "lower"}
        return {
            "id": action,
            "status": "approved" if approved else "denied",
            "paused": False,
            "allowed": approved,
            "changed": choice == "lower",
            "approved_summary": summary.replace(request["amount"], "10.00")
            if choice == "lower"
            else summary,
        }

    def wait(self, decision, timeout=None):
        return decision

    def report_outcome(self, request_id, outcome, note=None):
        print(f"Recorded locally — {outcome}")


def proposal(order: str, amount: str) -> AIMessage:
    args = {"order": order, "amount": amount}
    return AIMessage(content="", tool_calls=[{"name": "invoice", "args": args, "id": order}])


def run(client: Approvals) -> list[str]:
    ledger = []

    def invoice(order: str, amount: str) -> str:
        """Record a simulated invoice in memory."""
        ledger.append(f"{order} €{amount}")
        return f"Recorded {ledger[-1]}"

    script = [proposal("A1", "25.00"), proposal("B2", "2500.00"), AIMessage(content="Done")]
    gate = VariantGateMiddleware(
        {
            "invoice": {
                "action": "demo.invoice",
                "summary": lambda args: f"Record invoice {args['order']} for €{args['amount']}",
                "amount": lambda args: args["amount"],
                "currency": "EUR",
            }
        },
        client=client,
    )
    agent = create_agent(LocalModel(messages=iter(script)), tools=[invoice], middleware=[gate])
    result = agent.invoke({"messages": [("user", "Record the two sample invoices.")]})
    for message in result["messages"]:
        if isinstance(message, ToolMessage):
            print(f"{message.tool_call_id} → {message.content}")
    return ledger


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inbox", action="store_true", help="Send two real approval requests")
    if parser.parse_args().inbox:
        print("Review A1 and then B2 in your VariantGate inbox. No invoices will be sent.")
        with warnings.catch_warnings():
            warnings.simplefilter("error", GetPassWarning)
            try:
                key = getpass("Agent key: ").strip()
            except (GetPassWarning, EOFError):
                parser.error("Use an interactive terminal with hidden input")
        if not key:
            parser.error("An agent key is required")
        records = run(ApprovalClient("invoice-demo", key=key, environ={}))
    else:
        print("Local simulation. No invoices will be sent.")
        records = run(Terminal())
    print("Final ledger:", ", ".join(records) or "empty")
