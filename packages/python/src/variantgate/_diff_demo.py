"""Review two independent edits to sample settings. No files are touched."""

from collections.abc import Mapping
from typing import Callable

from ._demo import demo_client
from ._version import __version__
from .errors import ConfigurationError, NotApprovedError

_EDITS = (("retries", 3, 100), ("timeout_seconds", 5, 10))


def _approve_locally() -> bool:
    try:
        return input() == "approve"
    except EOFError:
        raise ConfigurationError("Input closed before review finished.") from None


def review(
    env: Mapping[str, str],
    stdout: Callable[[str], None],
    stderr: Callable[[str], None],
    *,
    inbox: bool,
) -> bool:
    stderr("Two sample edits in memory. No files will change.")
    if inbox:
        stderr("Review two demo.diff requests in your inbox, up to two minutes each.")
    else:
        stderr("Local simulation. Try denying the first edit and approving the second.")
    client = demo_client("python-diff", env, stderr) if inbox else None
    settings = {name: old for name, old, _ in _EDITS}
    for name, old, new in _EDITS:
        patch = (
            f"--- a/{name}.toml\n+++ b/{name}.toml\n@@ -1 +1 @@\n-{name} = {old}\n+{name} = {new}\n"
        )
        stderr(patch)
        if client is None:
            stderr("Type approve to apply this edit in memory. Anything else leaves it unchanged.")
            if _approve_locally():
                settings[name] = new
        else:
            try:
                with client.require_approval(
                    "demo.diff",
                    f"Simulate changing {name} from {old} to {new} in memory",
                    preview={"kind": "diff", "patch": patch},
                    ttl_seconds=120,
                    timeout=120,
                ):
                    settings[name] = new
            except NotApprovedError as error:
                if error.decision["status"] != "denied":
                    raise
                stderr("Denied. Leaving the value unchanged.")
        stdout(f"{name} = {settings[name]}")
    if not inbox:
        stderr(
            f"Try the same edits with a reviewer: uvx variantgate@{__version__} demo diff --inbox"
        )
    return all(settings[name] == new for name, _, new in _EDITS)
