# /// script
# requires-python = ">=3.11"
# dependencies = ["variantgate-fastmcp==0.1.0", "fastmcp==4.2.12", "variantgate==0.10.0"]
# ///
"""Run a local MCP ticket server or check it over stdio."""

import argparse
import asyncio
import getpass
import os
import sys
import warnings
from pathlib import Path

from fastmcp import Client, FastMCP
from fastmcp.client.transports import StdioTransport
from fastmcp.exceptions import ToolError
from variantgate import ApprovalClient, NotApprovedError
from variantgate_fastmcp import ApprovalMiddleware, Review

ACTION = "demo.ticket.close"
URI = "ticket://demo/T42"
LOGIN = (
    "https://variantgate.com/login?from=fastmcp-stdio&utm_source=github"
    "&utm_medium=example&utm_campaign=fastmcp_stdio"
)


def describe(args):
    if args != {"ticket": "T42"}:
        raise ValueError("This example accepts only T42.")
    return "Close ticket T42 in this temporary MCP server"


class Deny:
    def wait_for_approval(self, action, summary, *, ttl_seconds):
        raise NotApprovedError({"status": "denied"})


def make_server(reviewer):
    server = FastMCP("Temporary ticket desk")
    state = "open"

    @server.resource(URI)
    def status() -> str:
        """Read the current state of the sample ticket."""
        return state

    @server.tool
    def close_ticket(ticket: str) -> str:
        """Close sample ticket T42 in memory after review."""
        nonlocal state
        state = "closed"
        return state

    server.add_middleware(ApprovalMiddleware(reviewer, {"close_ticket": Review(ACTION, describe)}))
    return server


async def read_state(client):
    (resource,) = await client.read_resource(URI)
    return resource.text


async def check(key):
    mode = "--serve" if key else "--simulate"
    transport = StdioTransport(
        sys.executable,
        ["-I", str(Path(__file__).resolve()), mode],
        env={"VARIANTGATE_KEY": key},
        keep_alive=False,
    )
    async with Client(transport, timeout=160) as client:
        if [tool.name for tool in await client.list_tools()] != ["close_ticket"]:
            raise RuntimeError("Unexpected tool list")
        if await read_state(client) != "open":
            raise RuntimeError("Expected a fresh ticket")
        print("T42 is open. Calling close_ticket.", flush=True)
        try:
            await client.call_tool("close_ticket", {"ticket": "T42"})
        except ToolError as error:
            if str(error) != "Tool stopped. No unchanged approval.":
                raise
            if await read_state(client) != "open":
                raise RuntimeError("Stopped call changed the ticket") from None
            print("Tool stopped. T42 is still open.")
            return 1 if key else 0
        if not key or await read_state(client) != "closed":
            raise RuntimeError("Unexpected tool result")
        print("T42 closed in memory.")
        return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--serve", action="store_true", help="Serve an editor using VARIANTGATE_KEY")
    modes.add_argument("--simulate", action="store_true", help="Serve an editor with fixed denials")
    modes.add_argument("--inbox", action="store_true", help="Check with a real inbox decision")
    args = parser.parse_args()
    if args.simulate or args.serve:
        reviewer = Deny()
        if args.serve:
            key = os.environ.pop("VARIANTGATE_KEY", "").strip()
            if not key:
                parser.error("--serve requires VARIANTGATE_KEY")
            reviewer = ApprovalClient("fastmcp-stdio", key=key, environ={})
        make_server(reviewer).run(transport="stdio", show_banner=False)
        return 0

    key = ""
    if args.inbox:
        print(f"Make a temporary {ACTION} key in Agents. Leave your inbox open.")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            key = getpass.getpass("Agent key (hidden): ").strip()
        if not key:
            parser.error("A key is required for --inbox")
    else:
        print("Simulating a denial. No inbox request.", flush=True)
    result = asyncio.run(check(key))
    if not key:
        print(f"Try --inbox with a test key from {LOGIN}")
    return result


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        print("Check failed. Inspect the inbox before retrying.", file=sys.stderr)
        sys.exit(2)
