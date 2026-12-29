# /// script
# requires-python = ">=3.11"
# dependencies = ["pydantic-ai-slim==2.79.0", "variantgate==0.10.0"]
# ///
"""Pause one simulated refund and finish it in a different Python process."""

import argparse
import getpass
import sqlite3
import warnings
from contextlib import closing
from pathlib import Path

from pydantic_ai import (
    Agent,
    ConversationTypeAdapter,
    DeferredToolRequests,
    ToolApproved,
    ToolDenied,
)
from pydantic_ai.messages import ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from variantgate import ApprovalClient, VariantGateError, is_allowed, is_changed

ACTION = "demo.refund"
ORDER = {"order": "A1", "euros": 25}


def model(messages, info):
    if len(messages) == 1:
        return ModelResponse(parts=[ToolCallPart("refund", ORDER.copy())])
    return ModelResponse(parts=[TextPart("Review finished")])


def make_agent(db):
    agent = Agent(FunctionModel(model), output_type=[str, DeferredToolRequests])

    @agent.tool_plain(requires_approval=True)
    async def refund(order: str, euros: int) -> str:
        """Simulate a refund. This insert is the entire effect."""
        db.execute("INSERT INTO ledger VALUES (?, ?)", (order, euros))
        return "Recorded"

    return agent


def start(db, client=None):
    db.execute("CREATE TABLE ledger (order_id TEXT PRIMARY KEY, euros INTEGER)")
    db.execute("CREATE TABLE pause (history BLOB, call_id TEXT, request_id TEXT, result TEXT)")
    run = make_agent(db).run_sync("Refund order A1")
    (call,) = run.output.approvals
    fields = run.output.validated_args[call.tool_call_id]
    if fields != ORDER:
        raise ValueError("Unexpected order")
    history = ConversationTypeAdapter.dump_json(run.conversation)
    request_id = None
    if client:
        request_id = client.ask(
            ACTION,
            "Simulate €25 for A1 in SQLite",
            details=fields,
            amount=25,
            currency="EUR",
            ttl_seconds=600,
        )["id"]
        if not request_id:
            raise ValueError("Missing request ID")
    with db:
        db.execute(
            "INSERT INTO pause VALUES (?, ?, ?, NULL)", (history, call.tool_call_id, request_id)
        )


def inbox_choice(client, request_id):
    decision = client.check(request_id)
    if decision["id"] != request_id or decision["action"] != ACTION or decision["details"] != ORDER:
        raise ValueError("Decision does not match the saved refund")
    if is_allowed(decision) and not is_changed(decision):
        return "approve"
    if decision["status"] in {"denied", "expired", "withdrawn"} or (
        decision["status"] == "approved" and is_changed(decision)
    ):
        return "deny"
    return None


def resume(db, connect, prompt=input):
    history, call_id, request_id, result = db.execute("SELECT * FROM pause").fetchone()
    if result:
        return "Already reviewed"
    conversation = ConversationTypeAdapter.validate_json(history)
    requests = conversation.deferred_tool_requests
    (call,) = requests.approvals
    (last,) = conversation.messages[-1].parts
    for part in (call, last):
        if (
            part.tool_name != "refund"
            or part.tool_call_id != call_id
            or part.args_as_dict() != ORDER
        ):
            raise ValueError("Saved call does not match A1")
    if request_id is not None:
        choice = inbox_choice(connect(), request_id)
        if choice is None:
            return "Not allowed yet. Check the inbox and resume later"
    else:
        choice = prompt("Simulate €25 for A1? Type approve: ")
    approved = choice == "approve"
    answer = ToolApproved(override_args=ORDER.copy()) if approved else ToolDenied("Declined")
    result = "Approved" if approved else "Refused"
    # Claim and record together. Never hold a write lock while waiting for a reviewer.
    with db:
        claim = db.execute("UPDATE pause SET result = ? WHERE result IS NULL", (result,))
        if not claim.rowcount:
            return "Already reviewed"
        make_agent(db).run_sync(
            conversation=conversation,
            deferred_tool_results=requests.build_results(approvals={call_id: answer}),
        )
    return result


def connect():
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        key = getpass.getpass("VariantGate key (hidden): ").strip()
    return ApprovalClient("pydantic-restart", key=key, environ={})


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("command", choices=["start", "resume"])
    parser.add_argument("database", type=Path)
    parser.add_argument("--inbox", action="store_true", help="send a real demo.refund on start")
    args = parser.parse_args()
    if args.command == "resume" and args.inbox:
        parser.error("Resume reads the review method from the saved pause.")
    try:
        if args.command == "start":
            args.database.touch(mode=0o600, exist_ok=False)
        elif not args.database.is_file():
            parser.error("Start a trial first.")
        with closing(sqlite3.connect(args.database)) as db:
            if args.command == "start":
                start(db, connect() if args.inbox else None)
                print(
                    "Saved A1. Review in VariantGate within ten minutes."
                    if args.inbox
                    else "Saved A1. Resume to decide locally."
                )
            else:
                print(resume(db, connect))
            print("Entries:", db.execute("SELECT * FROM ledger").fetchall())
    except FileExistsError:
        parser.error("Choose a new file or resume the existing trial.")
    except (getpass.GetPassWarning, EOFError, OSError, sqlite3.Error, VariantGateError, ValueError):
        parser.error("Could not complete the trial. Check the file, terminal and inbox connection.")


if __name__ == "__main__":
    main()
