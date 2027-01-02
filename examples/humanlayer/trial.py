"""Review Python approval calls locally or try a fixed draft in the inbox."""

import argparse
import sys
import warnings
from pathlib import Path
from unittest.mock import patch

import draft
import inventory
from variantgate import ApprovalClient, ChangedApprovalError, NotApprovedError

CASES = (
    ("denied", False, False, "denied", "blocked"),
    ("expired", False, False, "expired", "blocked"),
    ("approved", True, False, "paused", "blocked"),
    ("approved", False, True, "edited", "changed"),
    ("approved", False, False, "approved", "saved"),
)


def replay(status, paused, changed):
    client = ApprovalClient("local", key="unused", environ={})
    answer = {
        "id": "sample",
        "status": status,
        "paused": paused,
        "changed": changed,
        "allowed": status == "approved" and not paused,
    }
    outbox = []
    fields = ("reader@example.invalid", "Delivery", "Order 42 is ready.")
    with patch.object(client, "ask", return_value=answer), patch.object(client, "report_outcome"):
        try:
            draft.prepare(client, outbox)(*fields)
        except ChangedApprovalError:
            return "changed" if not outbox else "unexpected save"
        except NotApprovedError:
            return "blocked" if not outbox else "unexpected save"
    return "saved" if outbox == [fields] else "unexpected draft"


def inspect_file(path):
    if not path.is_file():
        raise ValueError
    with path.open("rb") as source:
        data = source.read(1_048_577)
    if len(data) > 1_048_576:
        raise ValueError
    with warnings.catch_warnings():
        # A parser warning can quote a line of the user's source.
        warnings.simplefilter("ignore", SyntaxWarning)
        warnings.simplefilter("ignore", DeprecationWarning)
        return inventory.findings(data.decode("utf-8-sig"))


def main(args):
    if args == ["--inbox"]:
        return draft.review(bundled=True)
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--inbox", action="store_true", help="fixed sample only, no file arguments")
    parser.add_argument("files", nargs="*", type=Path, help="trusted UTF-8 Python files")
    options = parser.parse_args(args)
    if options.inbox:
        parser.error("Use --inbox alone. File review is offline only.")
    print("Local name matches only. Check aliases and indirect calls by hand.")
    failed = False
    for index, path in enumerate(options.files or [None], 1):
        print(f"File {index}" if path else "Sample")
        try:
            rows = inspect_file(path) if path else inventory.findings(inventory.SAMPLE)
        except (OSError, SyntaxError, ValueError, RecursionError):
            print("Cannot review. Check syntax, encoding and the 1 MiB file limit.")
            failed = True
            continue
        for line, message in rows:
            print(f"Line {line}: {message}")
        print(f"{len(rows)} candidates.")
    if failed:
        return 2
    print("Fixed draft | simulated API responses | no mail sent")
    for status, paused, changed, label, expected in CASES:
        result = replay(status, paused, changed)
        print(f"{label} | {result}")
        if result != expected:
            return 1
    print("For a real decision on the sample only, run again with just --inbox.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
