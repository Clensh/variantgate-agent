"""Review two simulated refunds locally or in a real VariantGate inbox."""

import argparse
import getpass
import os
import sys
import warnings
from collections.abc import Callable, Sequence
from typing import cast

from pydantic_ai import Agent, DeferredToolRequests, DeferredToolResults
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from variantgate import ApprovalClient, ConfigurationError

from ._request import Approvals
from ._version import __version__
from .capability import VariantGateCapability


def _model(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    if len(messages) == 1:
        return ModelResponse(
            parts=[
                ToolCallPart("refund", {"order": order, "euros": 25}, tool_call_id=call_id)
                for call_id, order in (("first", "A1"), ("second", "B2"))
            ]
        )
    return ModelResponse(parts=[TextPart("Finished")])


def _local(refund: Callable[[str, int], str]) -> None:
    agent = Agent(FunctionModel(_model), output_type=[str, DeferredToolRequests])
    agent.tool_plain(requires_approval=True)(refund)
    paused = agent.run_sync("Simulate two refunds")
    requests = cast(DeferredToolRequests, paused.output)
    results = DeferredToolResults()
    # Reverse the review order to show why the call ID matters.
    for call in reversed(requests.approvals):
        args = call.args_as_dict()
        choice = input(f"Simulate EUR {args['euros']} for {args['order']}? Type approve: ")
        results.approvals[call.tool_call_id] = choice == "approve"
    agent.run_sync(message_history=paused.all_messages(), deferred_tool_results=results)


def _client() -> Approvals:
    key = os.getenv("VARIANTGATE_KEY")
    if not key:
        if os.getenv("VARIANTGATE_API_URL"):
            raise ConfigurationError("A custom API address requires VARIANTGATE_KEY.")
        print(
            "Open https://variantgate.com/login?from=pydantic-demo and create a key under Agents."
        )
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            key = getpass.getpass("Agent key (hidden): ").strip()
    if not key or not key.isascii() or not key.isprintable() or " " in key:
        raise ConfigurationError("Enter one agent key without spaces or line breaks.")
    return cast(Approvals, ApprovalClient("pydantic-demo", key=key))


def _inbox(refund: Callable[[str, int], str]) -> None:
    print("This sends two demo.refund requests for simulated orders. No money moves.")
    gate = VariantGateCapability(
        {
            "refund": {
                "action": "demo.refund",
                "summary": lambda args: f"Simulate EUR {args['euros']} for order {args['order']}",
                "amount": lambda args: args["euros"],
                "currency": "EUR",
            }
        },
        client=_client(),
        ttl_seconds=120,
        timeout=120,
    )
    print("Review A1 and B2 separately in your inbox within two minutes.", flush=True)
    agent = Agent(FunctionModel(_model), tools=[refund], capabilities=[gate])
    agent.run_sync("Simulate two refunds")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("command", choices=["demo"])
    parser.add_argument("--inbox", action="store_true", help="send two real approval requests")
    options = parser.parse_args(argv)
    entries: list[tuple[str, int]] = []

    def refund(order: str, euros: int) -> str:
        """Record a simulated refund in memory."""
        entries.append((order, euros))
        return "Recorded"

    try:
        if options.inbox:
            _inbox(refund)
        else:
            _local(refund)
    except ConfigurationError as error:
        print(error, file=sys.stderr)
        return 2
    except (getpass.GetPassWarning, EOFError, OSError):
        print("Input unavailable. Run the demo in a terminal.", file=sys.stderr)
        return 2
    print(f"Entries: {sorted(entries)}")
    if not options.inbox:
        print(f"Try the inbox: uvx pydantic-ai-variantgate@{__version__} demo --inbox")
    elif not entries:
        print("Neither tool ran. Check your decisions, key and connection.", file=sys.stderr)
        return 1
    return 0
