"""The ``variantgate`` command: ask a person from a shell script or a CI job,
and let the exit code say whether to go on.

Exit codes: 0 approved, 1 not approved, 2 a mistake or an unreachable API,
3 approved only with changes: do only the approved version it prints.
"""

import argparse
import contextlib
import functools
import json
import os
import subprocess
import sys
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any, Callable, NoReturn, Optional, cast

from ._demo import greet
from ._diff_demo import review
from .cancel_window import in_cancel_window
from .client import ApprovalClient
from .errors import (
    ChangedApprovalError,
    NotApprovedError,
    RunStoppedError,
    VariantGateError,
    approved_version,
    describe,
)
from .types import Decision, Outcome, is_allowed, is_changed

APPROVED_EXIT = 0
NOT_APPROVED_EXIT = 1
MISTAKE_EXIT = 2
CHANGED_EXIT = 3
INTERRUPTED_EXIT = 130
NOT_FOUND_EXIT = 127
DEFAULT_TIMEOUT_SECONDS = 15 * 60

USAGE = """Usage:
  variantgate demo              ask to print a greeting (Python CLI)
  variantgate demo diff [--inbox]  review two sample patches in memory
  variantgate ask --action ACTION --summary TEXT [options]
  variantgate run --action ACTION --summary TEXT [options] -- COMMAND [ARGS...]
  variantgate withdraw REQUEST_ID
  variantgate outcome REQUEST_ID succeeded|failed [--note TEXT]

Options for ask and run:
  --amount N --currency EUR   the money the action would move
  --details JSON              facts for the person deciding, as a JSON object
  --agent NAME                defaults to $VARIANTGATE_AGENT or "cli"
  --run ID                    the run (one job or session) it belongs to;
                              defaults to $VARIANTGATE_RUN. A person can stop
                              a run: then nothing in it is approved
  --timeout SECONDS           stop waiting after this long (default: 15 minutes)
  --json                      print the request as JSON on stdout

Reads VARIANTGATE_KEY, and VARIANTGATE_API_URL (default https://api.variantgate.com).
Exit codes: 0 approved, 1 not approved, 2 mistake or unreachable API,
3 approved only with changes: do only the approved version it prints.
run never runs COMMAND on a changed approval."""


class UsageError(Exception):
    """A mistake in how the command was called."""


@dataclass
class Io:
    """Everything the command touches outside itself, so tests can stand in."""

    env: Mapping[str, str]
    stdout: Callable[[str], None]
    stderr: Callable[[str], None]
    run: Callable[[list[str]], int]
    client: Optional[Callable[[str], ApprovalClient]] = None


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        raise UsageError(message[:1].upper() + message[1:] + ".")


def _parser() -> argparse.ArgumentParser:
    parser = _Parser(prog="variantgate", add_help=False)
    parser.add_argument("verb", nargs="?")
    parser.add_argument("rest", nargs="*")
    for name in ("action", "summary", "amount", "currency", "details", "agent", "note", "run"):
        parser.add_argument(f"--{name}")
    parser.add_argument("--timeout")
    parser.add_argument("--json", action="store_true")
    return parser


def main(argv: list[str], io: Io) -> int:
    """Runs the command and returns the exit code."""
    try:
        return _dispatch(argv, io)
    except UsageError as error:
        io.stderr(f"{error}\n\n{USAGE}")
    except NotApprovedError as error:
        io.stderr(str(error))
        return CHANGED_EXIT if isinstance(error, ChangedApprovalError) else NOT_APPROVED_EXIT
    except RunStoppedError as error:
        io.stderr(f"Not approved: {error}. Do not retry in this run.")
        return NOT_APPROVED_EXIT
    except VariantGateError as error:
        io.stderr(f"variantgate: {error}")
    except KeyboardInterrupt:
        return INTERRUPTED_EXIT
    return MISTAKE_EXIT


def _dispatch(argv: list[str], io: Io) -> int:
    if argv == ["demo"]:
        greet(io.env, io.stdout, io.stderr)
        return APPROVED_EXIT
    if argv in (["demo", "diff"], ["demo", "diff", "--inbox"]):
        complete = review(io.env, io.stdout, io.stderr, inbox="--inbox" in argv)
        return APPROVED_EXIT if complete else NOT_APPROVED_EXIT
    split = argv.index("--") if "--" in argv else len(argv)
    options = _parser().parse_intermixed_args(argv[:split])
    command = argv[split + 1 :]
    verb = options.verb
    if verb == "ask":
        return _ask(io, options, None)
    if verb == "run":
        return _ask(io, options, command)
    if verb == "withdraw":
        return _withdraw(io, options.rest)
    if verb == "outcome":
        return _outcome(io, options.rest, options.note)
    raise UsageError(f'Unknown command "{verb}".' if verb else "No command given.")


def _ask(io: Io, options: argparse.Namespace, command: Optional[list[str]]) -> int:
    if command is not None and not command:
        raise UsageError("Give the command to run after --.")
    if not (options.action and options.summary):
        raise UsageError("Give both --action and --summary.")
    timeout = _seconds(options.timeout)
    client = _client(io, options.agent)
    asked = client.ask(
        options.action,
        options.summary,
        amount=options.amount,
        currency=options.currency,
        details=_details(options.details),
        run=options.run,
    )
    io.stderr(f"Asked for approval (request {asked['id']}). Waiting for a person…")
    try:
        decision = client.wait(asked, timeout)
    except KeyboardInterrupt:
        # Nobody should approve a request the command has stopped waiting for.
        _quietly(lambda: client.withdraw(asked["id"]))
        return INTERRUPTED_EXIT
    if options.json:
        io.stdout(json.dumps(decision))
    if not is_allowed(decision):
        lead = "Not allowed yet" if in_cancel_window(decision) else "Not approved"
        io.stderr(f"{lead}: {describe(decision)}.")
        return NOT_APPROVED_EXIT
    by = decision.get("decided_by") or "a person"
    if is_changed(decision):
        return _approved_with_changes(io, client, decision, by, command)
    io.stderr(f"Approved by {by}.")
    return _run_approved(io, client, decision, command) if command else APPROVED_EXIT


def _approved_with_changes(
    io: Io, client: ApprovalClient, decision: Decision, by: str, command: Optional[list[str]]
) -> int:
    """Says what was approved instead of what was asked.

    A command stands for what was asked, so it is never run; the record shows
    it was not done.
    """
    io.stderr(
        f"Approved with changes by {by}. Do only this, not what was asked: "
        f"{approved_version(decision)}."
    )
    if command:
        io.stderr("The command was not run, because it is what was asked.")
        client.report_outcome(decision["id"], "failed", "not run: the approval changed the request")
    return CHANGED_EXIT


def _run_approved(io: Io, client: ApprovalClient, decision: Decision, command: list[str]) -> int:
    code = io.run(command)
    result: Outcome = "succeeded" if code == 0 else "failed"
    client.report_outcome(decision["id"], result, f"exit code {code}")
    return code


def _withdraw(io: Io, rest: list[str]) -> int:
    if not rest:
        raise UsageError("Give the id of the request to withdraw.")
    decision = _client(io).withdraw(rest[0])
    io.stderr(f"Request {decision['id']} is {decision['status']}.")
    return APPROVED_EXIT


def _outcome(io: Io, rest: list[str], note: Optional[str]) -> int:
    if len(rest) < 2 or rest[1] not in ("succeeded", "failed"):
        raise UsageError("Give the request id and succeeded or failed.")
    request_id, result = rest[0], cast(Outcome, rest[1])
    _client(io).report_outcome(request_id, result, note)
    io.stderr(f"Reported that request {request_id} {result}.")
    return APPROVED_EXIT


def _client(io: Io, agent: Optional[str] = None) -> ApprovalClient:
    name = agent or io.env.get("VARIANTGATE_AGENT") or "cli"
    if io.client is not None:
        return io.client(name)
    return ApprovalClient(name, environ=io.env)


def _details(text: Optional[str]) -> Optional[dict[str, Any]]:
    if text is None:
        return None
    try:
        parsed = json.loads(text)
    except ValueError:
        parsed = None
    if not isinstance(parsed, dict):
        raise UsageError("--details must be a JSON object.")
    return parsed


def _seconds(text: Optional[str]) -> int:
    if text is None:
        return DEFAULT_TIMEOUT_SECONDS
    if not text.isdigit() or int(text) <= 0:
        raise UsageError("--timeout must be a whole number of seconds.")
    return int(text)


def _quietly(action: Callable[[], Any]) -> None:
    with contextlib.suppress(VariantGateError):
        action()


def run_command(command: list[str]) -> int:
    """Runs a command with the terminal attached and returns its exit code."""
    try:
        return subprocess.call(command)
    except OSError:
        return NOT_FOUND_EXIT


def entry() -> None:
    """The console script."""
    io = Io(
        env=os.environ,
        stdout=print,
        stderr=functools.partial(print, file=sys.stderr),
        run=run_command,
    )
    sys.exit(main(sys.argv[1:], io))
