# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "pydantic-ai-slim==2.79.0", "pydantic-ai-variantgate==0.1.1", "variantgate==0.9.3"
# ]
# ///
"""Review Pydantic AI refunds or resume one approval twice. All refunds live in memory."""

import argparse
import json
import warnings
from dataclasses import dataclass, field
from getpass import GetPassWarning, getpass

from pydantic_ai import (
    Agent,
    ConversationTypeAdapter,
    DeferredToolRequests,
    ToolApproved,
    ToolDenied,
)
from pydantic_ai.messages import ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from pydantic_ai_variantgate import VariantGateCapability
from variantgate import ApprovalClient


def model(messages, info):
    if len(messages) == 1:
        return ModelResponse(parts=[ToolCallPart("refund", {"order": "A1", "euros": 25})])
    return ModelResponse(parts=[TextPart(str(messages[-1].parts[0].content))])


@dataclass
class Ledger:
    deduplicate: bool
    calls: int = 0
    entries: list[tuple[str, int]] = field(default_factory=list)

    def refund(self, order: str, euros: int) -> str:
        """Record a simulated refund. This shop permits one refund per order."""
        self.calls += 1
        if self.deduplicate and any(previous == order for previous, _ in self.entries):
            return "Duplicate ignored"
        self.entries.append((order, euros))
        return "Recorded in memory"


PAIR = {"call_17": "A1", "call_42": "B2"}


def pair_model(messages, info):
    if len(messages) == 1:
        return ModelResponse(
            parts=[
                ToolCallPart("refund", {"order": order, "euros": 25}, tool_call_id=call_id)
                for call_id, order in PAIR.items()
            ]
        )
    results = []
    for part in messages[-1].parts:
        result = "recorded" if part.content == "Recorded in memory" else "not recorded"
        results.append(f"{PAIR[part.tool_call_id]}: {result}")
    return ModelResponse(parts=[TextPart("\n".join(results))])


def pair(ledger, decide):
    """Review in reverse order so a positional match would refund the wrong order."""
    agent, paused = pause(ledger, pair_model)
    requests = paused.output
    answers = {}
    for call in reversed(requests.approvals):
        call_id = call.tool_call_id
        shown = dict(requests.validated_args[call_id])
        choice = decide(f"Simulate €{shown['euros']} for {shown['order']}? Type approve: ")
        answers[call_id] = (
            ToolApproved(override_args=shown) if choice == "approve" else ToolDenied("Declined")
        )
    agent.run_sync(
        conversation=paused.conversation,
        deferred_tool_results=requests.build_results(approvals=answers),
    )


def pause(ledger, script=model):
    agent = Agent(FunctionModel(script), output_type=[str, DeferredToolRequests])
    agent.tool_plain(ledger.refund, requires_approval=True)
    paused = agent.run_sync("Simulate a refund")
    return agent, paused


def replay(ledger, decide):
    agent, paused = pause(ledger)
    requests = paused.output
    (call,) = requests.approvals
    shown = dict(requests.validated_args[call.tool_call_id])
    choice = decide(f"Simulate €{shown['euros']} for {shown['order']}? Type approve: ")
    answer = ToolApproved(override_args=shown) if choice == "approve" else ToolDenied("Declined")
    history = paused.all_messages()
    for _ in range(2):
        # Both workers start from the same pause, before either has saved its result.
        agent.run_sync(
            message_history=history,
            deferred_tool_results=requests.build_results(approvals={call.tool_call_id: answer}),
        )


def scope(ledger, decide, edit):
    """Resume a single refund from JSON, keeping the reviewed arguments separate."""
    agent, paused = pause(ledger)
    (call,) = paused.output.approvals
    call_id = call.tool_call_id
    shown = dict(paused.output.validated_args[call_id])
    saved = json.loads(ConversationTypeAdapter.dump_json(paused.conversation))
    choice = decide(f"Simulate €{shown['euros']} for {shown['order']}? Type approve: ")

    # Change just the history. The pending request still describes the original order.
    saved["messages"][-1]["parts"][0]["args"].update(edit)
    resume_refund(agent, json.dumps(saved), call_id, shown, choice)


def resume_refund(agent, stored, call_id, shown, choice):
    conversation = ConversationTypeAdapter.validate_json(stored)
    requests = conversation.deferred_tool_requests
    (pending,) = requests.approvals
    (resumed,) = conversation.messages[-1].parts
    for part in (pending, resumed):
        if part.tool_name != "refund" or part.tool_call_id != call_id:
            raise ValueError("Unexpected refund call")
    answer = ToolApproved(override_args=shown) if choice == "approve" else ToolDenied("Declined")
    agent.run_sync(
        conversation=conversation,
        deferred_tool_results=requests.build_results(approvals={call_id: answer}),
    )


def inbox(ledger, client, script=model):
    capability = VariantGateCapability(
        {
            "refund": {
                "action": "demo.refund",
                "summary": lambda args: f"Simulate €{args['euros']} for {args['order']} in memory",
                "amount": lambda args: args["euros"],
                "currency": "EUR",
            }
        },
        client=client,
        ttl_seconds=120,
        timeout=120,
    )
    agent = Agent(FunctionModel(script), tools=[ledger.refund], capabilities=[capability])
    return agent.run_sync("Simulate a refund").output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--scope", action="store_true", help="edit a saved refund locally")
    modes.add_argument("--inbox", action="store_true", help="send real requests to VariantGate")
    parser.add_argument(
        "--pair", action="store_true", help="review two calls, locally or with --inbox"
    )
    options = parser.parse_args()
    if options.pair and options.scope:
        parser.error("--pair cannot be combined with --scope")
    if options.pair and not options.inbox:
        ledger = Ledger(True)
        pair(ledger, input)
        print(f"Entries: {sorted(ledger.entries)}")
        return
    if options.scope:
        for edit in ({"euros": 2500}, {"order": "B2"}):
            ledger = Ledger(True)
            print(f"Planned history edit: {edit}")
            scope(ledger, input, edit)
            print(f"Entries: {ledger.entries}")
        return
    if options.inbox:
        warnings.simplefilter("error", GetPassWarning)
        if options.pair:
            print("This sends two demo.refund requests. Review A1 and B2 separately.")
        key = getpass("VariantGate agent key: ").strip()
        name = "pydantic-refund-pair" if options.pair else "pydantic-refund-demo"
        client = ApprovalClient(name, key=key, environ={})
        print("Check your inbox for demo.refund. Waiting up to two minutes.")
        ledger = Ledger(True)
        print(inbox(ledger, client, pair_model if options.pair else model))
        print(f"Entries: {sorted(ledger.entries)}")
        return
    for deduplicate in (False, True):
        ledger = Ledger(deduplicate)
        print("One entry per order" if deduplicate else "No duplicate check")
        replay(ledger, input)
        print(f"Tool calls: {ledger.calls}. Entries: {ledger.entries}")


if __name__ == "__main__":
    main()
