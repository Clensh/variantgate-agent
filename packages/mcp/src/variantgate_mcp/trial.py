"""One interactive decision through the same relay used by stdio clients."""

from __future__ import annotations

import getpass
import json
import sys
import warnings
from collections.abc import Callable
from typing import Any, Optional
from uuid import UUID, uuid4

View = dict[str, Any]
Relay = Callable[[bytes, str], Optional[View]]
AGENT = "python-mcp-trial"
ACTION = "demo.greet"
SUMMARY = 'Print "Hello from Python MCP!" in this terminal'
LOGIN = (
    "https://variantgate.com/login?from=python-mcp-trial"
    "&utm_source=pypi&utm_medium=cli&utm_campaign=python_mcp_trial"
)


def _call(relay: Relay, key: str, name: str, **arguments: object) -> View:
    message = {
        "jsonrpc": "2.0",
        "id": str(uuid4()),
        "method": "tools/call",
        "params": {"name": name, "arguments": arguments},
    }
    reply = relay(json.dumps(message).encode(), key)
    result = (reply or {}).get("result")
    if not isinstance(result, dict) or result.get("isError") is not False:
        raise ValueError
    view = result.get("structuredContent")
    if not isinstance(view, dict):
        raise ValueError
    identifier = view.get("id")
    if not isinstance(identifier, str) or str(UUID(identifier)) != identifier:
        raise ValueError
    if arguments.get("request_id", identifier) != identifier:
        raise ValueError
    return view


def _approved(view: View) -> bool:
    return (
        view.get("status") == "approved"
        and view.get("allowed") is True
        and view.get("paused") is False
        and view.get("changed") is False
        and view.get("action") == ACTION
        and view.get("agent") == AGENT
        and view.get("summary") == SUMMARY
        and view.get("approved_summary") == SUMMARY
        and "outcome" in view
        and view["outcome"] is None
    )


def _decide(relay: Relay, key: str) -> int:
    view = _call(
        relay,
        key,
        "request_approval",
        agent=AGENT,
        action=ACTION,
        summary=SUMMARY,
        ttl_seconds=120,
        wait_seconds=0,
    )
    identifier = view["id"]
    if view.get("status") == "pending":
        print("Decide demo.greet in the inbox within two minutes.")
        choice = input("Press Enter after deciding, or type withdraw to cancel: ").strip()
        if choice == "withdraw":
            receipt = _call(relay, key, "withdraw_request", request_id=identifier)
            if receipt.get("status") != "withdrawn":
                raise ValueError
            print("Withdrawn. Greeting skipped.")
            return 1
        if choice:
            print("Unknown choice. Check your inbox. Greeting skipped.")
            return 1
        view = _call(relay, key, "check_approval", request_id=identifier, wait_seconds=0)
    if view.get("status") == "pending":
        print("Still pending. Greeting skipped. Deny in the inbox or let the request expire.")
        return 1
    if not _approved(view):
        print("No unchanged approval. Greeting skipped. Check your inbox.")
        return 1
    print("Hello from Python MCP!", flush=True)
    try:
        receipt = _call(relay, key, "report_outcome", request_id=identifier, outcome="succeeded")
        if receipt.get("outcome") != "succeeded":
            raise ValueError
    except (ValueError, KeyboardInterrupt):
        print("Greeting printed. Outcome unconfirmed. Do not repeat it.", file=sys.stderr)
        return 2
    print("Outcome recorded.")
    return 0


def run(relay: Relay) -> int:
    print(f"Open {LOGIN}")
    print("Under Agents, create a key limited to demo.greet. Keep your inbox open.", flush=True)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            key = getpass.getpass("Agent key (hidden): ").strip()
        return _decide(relay, key)
    except (getpass.GetPassWarning, EOFError, KeyboardInterrupt, OSError, ValueError):
        print("Stopped. Check the terminal, key scope and inbox before retrying.", file=sys.stderr)
        return 2
