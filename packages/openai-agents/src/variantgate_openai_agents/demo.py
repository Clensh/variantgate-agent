"""Review two simulated shipping labels without a model or a carrier."""

import argparse
import asyncio
import getpass
import json
import sys
import warnings

from agents import Agent, RunConfig, Runner, function_tool
from agents.testing import ScriptedModel, assistant_message, function_call
from variantgate import ApprovalClient, VariantGateError

from . import _wrap, require_approval

LOGIN = "https://variantgate.com/login?from=openai-labels&utm_source=pypi&utm_medium=cli&utm_campaign=openai_labels"
ORDERS = ("A17", "B29")


def describe(arguments: str) -> str:
    fields = json.loads(arguments)
    if not isinstance(fields, dict) or set(fields) != {"order"} or fields["order"] not in ORDERS:
        raise ValueError("Expected one demo order")
    return f"Create a simulated shipping label for {fields['order']} in memory"


async def trial(client: ApprovalClient | None, choice: str = "") -> list[str]:
    labels: list[str] = []

    @function_tool(failure_error_function=None)
    async def label(order: str) -> str:
        """Create a simulated shipping label."""
        labels.append(order)
        return "Recorded"

    async def local(arguments: str) -> bool:
        return choice in ORDERS and describe(arguments) == describe(json.dumps({"order": choice}))

    if client is None:
        tool = _wrap(label, local)
    else:
        tool = require_approval(label, client=client, action="demo.label", describe=describe)
    calls = [function_call("label", {"order": order}, call_id=order) for order in ORDERS]
    model = ScriptedModel([calls, [assistant_message("Done")]])
    agent = Agent(name="warehouse", model=model, tools=[tool])
    await Runner.run(agent, "Label both orders", run_config=RunConfig(tracing_disabled=True))
    return sorted(labels)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inbox", action="store_true", help="Ask twice in a real inbox")
    if parser.parse_args().inbox:
        print(LOGIN)
        print("Make a short-lived demo.label key in Agents. Keep the inbox open.")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", getpass.GetPassWarning)
                key = getpass.getpass("Agent key (hidden): ").strip()
            if not key:
                return 2
            client = ApprovalClient("openai-labels", key=key, environ={})
            print("Deny A17 and approve B29 in the inbox within two minutes.")
            labels = asyncio.run(trial(client))
        except (VariantGateError, getpass.GetPassWarning, EOFError):
            print("Could not complete the trial. Check the inbox before retrying.", file=sys.stderr)
            return 2
    else:
        choice = input("Offline simulation. Approve A17 or B29, or press Enter to deny both: ")
        labels = asyncio.run(trial(None, choice.strip()))
    print("Labels created:", labels)
    return 0
