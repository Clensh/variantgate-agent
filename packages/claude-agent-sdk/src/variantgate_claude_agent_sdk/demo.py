"""Try an SDK publish tool with an in-memory change log."""

import argparse
import asyncio
import getpass
import warnings
from typing import Never

from variantgate import ApprovalClient

from . import Arguments, Result, Reviewer, reviewed_tool

LOGIN = "https://variantgate.com/login?from=claude-sdk-note&utm_source=pypi&utm_medium=cli&utm_campaign=claude_sdk_note"


class Disconnected:
    def wait_for_approval(self, action: str, summary: str, *, ttl_seconds: int) -> Never:
        print(f"Simulating a disconnected inbox. {summary}")
        raise ConnectionError


def describe(args: Arguments) -> str:
    if args != {"draft": "D7"}:
        raise ValueError("Unknown draft")
    return "Publish draft D7 in memory only. Text — Added CSV export."


async def trial(client: Reviewer) -> bool:
    log: list[str] = []

    @reviewed_tool(
        "publish_note",
        "Publish a draft release note in memory",
        {"draft": str},
        client=client,
        action="demo.note.publish",
        describe=describe,
    )
    async def publish(args: Arguments) -> Result:
        log.append("Added CSV export.")
        return {"content": [{"type": "text", "text": "Published"}]}

    result = await publish.handler({"draft": "D7"})
    if result.get("is_error"):
        print(result["content"][0]["text"])
    print("In-memory change log:", log)
    return bool(log)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inbox", action="store_true", help="Ask once in your real inbox")
    if not parser.parse_args().inbox:
        ran = asyncio.run(trial(Disconnected()))
        print(f"To try --inbox, create a demo.note.publish key at {LOGIN}")
        return int(ran)

    print("Keep your inbox open. You have two minutes to review D7.", flush=True)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            key = getpass.getpass("Agent key (hidden): ").strip()
    except (getpass.GetPassWarning, EOFError):
        return 2
    if not key:
        return 2
    client = ApprovalClient("claude-sdk-note", key=key, environ={})
    return 0 if asyncio.run(trial(client)) else 1
