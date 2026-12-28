"""Try an edited approval with the Python Claude Agent SDK."""

import argparse
import asyncio
import re
import warnings
from decimal import Decimal
from getpass import GetPassWarning, getpass

from claude_agent_sdk import (
    ClaudeAgentOptions,
    ClaudeSDKClient,
    PermissionResultAllow,
    PermissionResultDeny,
    create_sdk_mcp_server,
    tool,
)
from scripted import ScriptedTurn
from variantgate import ApprovalClient, VariantGateError, is_allowed

PROPOSAL = {"order": "1182", "euros": "49.00"}
REQUEST = {
    "action": "demo.refund.preview",
    "summary": "Preview a refund for order 1182. No money moves.",
    "amount": PROPOSAL["euros"],
    "currency": "EUR",
}
APPROVED = {
    **REQUEST,
    "approved_summary": REQUEST["summary"],
    "approved_amount": "49.00",
    "allowed": True,
    "paused": False,
    "status": "approved",
    "changed": False,
}


def approved_input(decision):
    if not is_allowed(decision) or any(decision.get(k) != v for k, v in REQUEST.items()):
        return None
    if decision.get("approved_summary") != REQUEST["summary"]:
        return None
    amount = decision.get("approved_amount")
    if not isinstance(amount, str) or not re.fullmatch(r"[0-9]{1,2}\.[0-9]{2}", amount):
        return None
    original = Decimal(REQUEST["amount"])
    if decision.get("changed") is False and amount == REQUEST["amount"]:
        return PROPOSAL.copy()
    if decision.get("changed") is True and 0 < Decimal(amount) < original:
        return {**PROPOSAL, "euros": amount}
    return None


def permission(review):
    async def can_use_tool(name, args, context):
        if name == "mcp__shop__preview_refund" and args == PROPOSAL:
            decision = await asyncio.to_thread(review)
            updated = approved_input(decision)
            if updated:
                return PermissionResultAllow(updated_input=updated)
        return PermissionResultDeny(message="No matching approval for this preview")

    return can_use_tool


async def run(review, calls):
    @tool("preview_refund", "Preview only", {"order": str, "euros": str})
    async def preview(args):
        calls.append(args)
        return {"content": [{"type": "text", "text": f"Order {args['order']} · €{args['euros']}"}]}

    options = ClaudeAgentOptions(
        mcp_servers={"shop": create_sdk_mcp_server("shop", tools=[preview])},
        can_use_tool=permission(review),
        permission_mode="default",
    )
    turn = ScriptedTurn()
    async with ClaudeSDKClient(options, transport=turn):
        return await turn.preview(PROPOSAL.copy())


def inbox():
    with warnings.catch_warnings():
        warnings.simplefilter("error", GetPassWarning)
        key = getpass("VariantGate agent key (hidden): ").strip()
    if not key:
        raise SystemExit("No key supplied.")
    client = ApprovalClient(
        "claude-sdk-trial", key=key, api_url="https://api.variantgate.com", environ={}
    )

    def decide():
        print("Check your VariantGate inbox. You have up to three minutes.", flush=True)
        request = client.ask(**REQUEST, ttl_seconds=180, wait_seconds=30)
        return client.wait(request, timeout=150)

    return decide


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--inbox", action="store_true", help="Send one real preview request")
    if parser.parse_args().inbox:
        print(await run(inbox(), []))
        return
    for label, changes in [
        ("Denied", {"allowed": False, "status": "denied"}),
        ("Lowered", {"changed": True, "approved_amount": "20.00"}),
        ("Approved", {}),
    ]:
        decision = {**APPROVED, **changes}
        print(label, await run(lambda reply=decision: reply, []))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except (GetPassWarning, EOFError, VariantGateError, RuntimeError, TimeoutError):
        raise SystemExit("Stopped. Check the key, inbox and connection before retrying.") from None
