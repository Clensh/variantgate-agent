"""Discover VariantGate tools without a key, or ask to print one fixed greeting."""

import argparse
import getpass
import json
import sys
import warnings
from http.client import HTTPException, HTTPSConnection
from uuid import UUID, uuid4

HOST = "api.variantgate.com"
SUMMARY = 'Print "Hello from MCP!" in this terminal'
ACTION = "demo.greet"
TOOLS = {"request_approval", "check_approval", "withdraw_request", "report_outcome"}
LOGIN = (
    "https://variantgate.com/login?from=mcp-inbox&start=guest"
    "&utm_source=github&utm_medium=example&utm_campaign=mcp_inbox"
)


class RefusedError(Exception):
    """Stop without printing the server response or credentials."""


def rpc(method, params, key=None):
    call_id = str(uuid4())
    message = {"jsonrpc": "2.0", "id": call_id, "method": method, "params": params}
    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    connection = HTTPSConnection(HOST, timeout=40)
    try:
        connection.request("POST", "/mcp", json.dumps(message), headers)
        response = connection.getresponse()
        if response.status != 200:
            raise RefusedError(f"HTTP {response.status}. Check the connection and agent key.")
        reply = json.load(response)
    finally:
        connection.close()
    if reply.get("id") != call_id or reply.get("jsonrpc") != "2.0" or "error" in reply:
        raise RefusedError("Unexpected JSON-RPC response.")
    return reply["result"]


def discover():
    result = rpc("tools/list", {})
    names = {tool["name"] for tool in result["tools"]}
    if not names >= TOOLS:
        raise RefusedError("Expected approval tools missing.")
    print("Found " + ", ".join(sorted(TOOLS)))
    print("No approval requested. Run again with --inbox to try one approval.")


def prompt(login=LOGIN):
    print(f"Open {login}", flush=True)
    print("Under Agents, create a key scoped to demo.greet. Keep the inbox open.", flush=True)
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            key = getpass.getpass("Agent key (hidden): ").strip()
        except (getpass.GetPassWarning, EOFError, OSError):
            raise RefusedError("Use a terminal that supports hidden input.") from None
    if not key or not key.isascii() or not key.isprintable() or " " in key:
        raise RefusedError("Expected one agent key.")
    return key


def tool(key, name, *, transport=None, **arguments):
    send = transport or rpc
    result = send("tools/call", {"name": name, "arguments": arguments}, key)
    if result.get("isError") is not False:
        raise RefusedError(f"{name} failed. Check the key and its demo.greet scope.")
    return result["structuredContent"]


def greet(key, *, agent="mcp-demo", call=None):
    call = call or tool
    print("Check your inbox for demo.greet. The request expires in two minutes.", flush=True)
    view = call(
        key,
        "request_approval",
        agent=agent,
        action=ACTION,
        summary=SUMMARY,
        ttl_seconds=120,
        wait_seconds=30,
    )
    request_id = str(UUID(view["id"]))
    for _ in range(3):
        if view.get("status") != "pending" or view.get("paused") is not False:
            break
        view = call(key, "check_approval", request_id=request_id, wait_seconds=30)
        if view.get("id") != request_id:
            raise RefusedError("Wrong request returned.")
    if not (
        view.get("status") == "approved"
        and view.get("allowed") is True
        and view.get("paused") is False
        and view.get("changed") is False
        and view.get("action") == ACTION
        and view.get("approved_summary") == SUMMARY
        and view.get("outcome") is None
    ):
        print("No unchanged approval available. Greeting skipped.")
        return 1
    print("Hello from MCP!", flush=True)
    try:
        receipt = call(key, "report_outcome", request_id=request_id, outcome="succeeded")
        if receipt["id"] != request_id or receipt["outcome"] != "succeeded":
            raise RefusedError("Unexpected outcome.")
    except ERRORS:
        raise RefusedError("Greeting printed. Outcome unconfirmed. Do not repeat it.") from None
    print("Outcome recorded.")
    return 0


ERRORS = (RefusedError, OSError, HTTPException, ValueError, TypeError, KeyError, AttributeError)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inbox", action="store_true", help="send one real request")
    args = parser.parse_args()
    try:
        if args.inbox:
            return greet(prompt())
        discover()
        return 0
    except ERRORS as error:
        print(
            str(error) if isinstance(error, RefusedError) else "MCP call failed.", file=sys.stderr
        )
        return 2


if __name__ == "__main__":
    sys.exit(main())
