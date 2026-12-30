"""Call a ticket tool on an in-memory FastMCP server."""

import argparse
import asyncio
import getpass
import sys
import warnings
from typing import Never

from fastmcp import FastMCP
from fastmcp.exceptions import ToolError
from variantgate import ApprovalClient

from . import ApprovalMiddleware, Review, Reviewer

LOGIN = "https://variantgate.com/login?from=fastmcp-ticket&utm_source=pypi&utm_medium=cli&utm_campaign=fastmcp_ticket"


class Offline:
    def wait_for_approval(self, action: str, summary: str, *, ttl_seconds: int) -> Never:
        print(f"Offline simulation, reviewer unavailable. {action} — {summary}")
        raise ConnectionError


def describe(args: dict[str, object]) -> str:
    if args != {"ticket": "T42"}:
        raise ValueError("Unexpected ticket")
    return "Close ticket T42 in the in-memory demo"


async def trial(client: Reviewer) -> bool:
    closed: list[str] = []
    server = FastMCP("Demo")

    @server.tool
    def close_ticket(ticket: str) -> str:
        closed.append(ticket)
        return "Closed"

    server.add_middleware(
        ApprovalMiddleware(client, {"close_ticket": Review("demo.ticket.close", describe)})
    )
    try:
        await server.call_tool("close_ticket", {"ticket": "T42"})
    except ToolError as error:
        print(str(error), file=sys.stderr)
    return closed == ["T42"]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inbox", action="store_true", help="Request a real decision")
    inbox = parser.parse_args().inbox
    client: Reviewer = Offline()
    if inbox:
        print("Make a short-lived demo.ticket.close key in Agents. Leave your inbox open.")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", getpass.GetPassWarning)
                key = getpass.getpass("Agent key (hidden): ").strip()
        except (getpass.GetPassWarning, EOFError):
            return 2
        if not key:
            return 2
        client = ApprovalClient("fastmcp-ticket", key=key, environ={})
    closed = asyncio.run(trial(client))
    print("T42 closed in memory." if closed else "T42 stayed open.")
    if not inbox:
        print(f"Try the inbox with --inbox. Create a key at {LOGIN}")
        return int(closed)
    return 0 if closed else 1
