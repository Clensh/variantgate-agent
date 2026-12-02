"""A LangChain tool that sends an invoice only after a person approves it.

The check sits inside the tool, before the call that acts, so the model can
never reach the action without a yes, whatever its prompt says.
"""

import contextlib

from langchain_core.tools import tool
from variantgate import ApprovalClient, VariantGateError, is_allowed

approvals = ApprovalClient("invoice-agent")  # reads VARIANTGATE_KEY
WAIT_SECONDS = 15 * 60  # the request expires after this; nobody approves it later


def send_with_billing(customer_email: str, amount_eur: str) -> str:
    """A stand-in for your billing code. Replace it with the real call."""
    print(f"billing: emailed an invoice for €{amount_eur} to {customer_email}")
    return "inv_0001"


def report(request_id: str, outcome: str, note: str) -> None:
    """Record how it went. Best effort: the tool's answer matters more."""
    with contextlib.suppress(VariantGateError):
        approvals.report_outcome(request_id, outcome, note)


@tool
def send_invoice(customer_email: str, amount_eur: str) -> str:
    """Email an invoice to a customer."""
    summary = f"Email an invoice for €{amount_eur} to {customer_email}"
    asked = approvals.ask(
        "invoice.send",
        summary,
        amount=amount_eur,
        currency="EUR",
        details={"to": customer_email},
        ttl_seconds=WAIT_SECONDS,
        wait_seconds=30,
    )
    answer = approvals.wait(asked)
    if not is_allowed(answer):
        # A sentence, not an exception: the model tells the user and does not retry another way.
        return f"Not sent: it was not approved ({answer['status']})."
    if answer["approved_summary"] != summary:
        # A person reworded it, perhaps to another address. Do nothing.
        report(answer["id"], "failed", "not done: approved with other wording")
        return f"Not sent. Approved instead: {answer['approved_summary']}"
    amount = answer["approved_amount"]  # a person may have lowered it
    invoice_id = send_with_billing(customer_email, amount)
    report(answer["id"], "succeeded", f"invoice {invoice_id}")
    return f"Sent invoice {invoice_id} for €{amount}."
