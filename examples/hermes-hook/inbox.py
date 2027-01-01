"""Try the Hermes hook with one real request and a print-only sample tool."""

import argparse
import getpass
import importlib
import sys
import warnings
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "packages/python/src"), str(ROOT / "integrations")]
hermes = importlib.import_module("hermes")
sdk = importlib.import_module("variantgate")

TOOL = "demo_marker"
LOGIN = (
    "https://variantgate.com/login?from=hermes-marker&utm_source=github"
    "&utm_medium=example&utm_campaign=hermes_marker"
)


class Trial:
    """Supply Hermes settings and allow the hook to submit at most once."""

    def __init__(self, client):
        self.client = client
        self.submitted = False
        self.approved = False
        self.pending = None

    def get_config(self, name, default):
        return {"tools": [TOOL], "wait_seconds": 1}.get(name, default)

    def ask(self, **fields):
        if self.submitted:
            raise RuntimeError("Run a new trial to ask again.")
        self.submitted = True
        return self.record(self.client.ask(**fields))

    def check(self, request_id, wait):
        return self.record(self.client.check(request_id, wait))

    def record(self, decision):
        self.approved = sdk.is_allowed(decision) and not sdk.is_changed(decision)
        if decision.get("status") == "pending" or sdk.in_cancel_window(decision):
            self.pending = decision.get("id")
        else:
            self.pending = None
        return decision

    def report_outcome(self, *args):
        self.client.report_outcome(*args)

    def finish(self):
        if self.pending:
            try:
                self.client.withdraw(self.pending)
                print("Withdrawal requested. Check the inbox for the final status.")
            except sdk.VariantGateError:
                print("Could not confirm withdrawal. Check the inbox and deny any open trial.")


def run(client):
    trial = Trial(client)
    before = hermes.hook_for(trial, hermes.Gate(lambda: trial))

    def attempt():
        return before(tool_name=TOOL, args={"text": "HERMES_OK"}, session_id="trial")

    try:
        result = attempt()
        if result is not None and trial.pending:
            print("First call blocked. Decide in the inbox within 15 minutes.")
            if input("Type check after deciding, or Enter to stop: ") != "check":
                return 1
            result = attempt()
        if result is not None or not trial.approved:
            print("Marker blocked. Check the decision, key scope and connection.")
            return 1
        print("HERMES_OK")
        return 0
    finally:
        trial.finish()


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--inbox", required=True, action="store_true", help="ask a real inbox")
    parser.parse_args()
    print(LOGIN)
    print("Create a short-lived key scoped to hermes.demo_marker under Agents.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            key = getpass.getpass("Agent key (hidden): ").strip()
        if not key or not key.isascii() or not key.isprintable() or " " in key:
            raise ValueError
        return run(sdk.ApprovalClient("hermes-marker", key=key, environ={}))
    except (
        getpass.GetPassWarning,
        EOFError,
        KeyboardInterrupt,
        OSError,
        ValueError,
        sdk.VariantGateError,
    ):
        print("Stopped. Check the inbox for any outstanding request.")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
