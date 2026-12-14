"""One real approval with a fixed, local action."""

import getpass
import warnings
from collections.abc import Mapping
from typing import Callable

from .client import DEFAULT_API_URL, ApprovalClient
from .errors import ConfigurationError


def _prompt() -> str:
    # getpass normally falls back to echoing input on an unsuitable terminal.
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            return getpass.getpass("Agent key (hidden): ").strip()
        except (getpass.GetPassWarning, EOFError, OSError):
            raise ConfigurationError(
                "A hidden prompt needs a terminal. Set VARIANTGATE_KEY instead."
            ) from None


def greet(
    env: Mapping[str, str], stdout: Callable[[str], None], stderr: Callable[[str], None]
) -> None:
    key = env.get("VARIANTGATE_KEY")
    hosted = (env.get("VARIANTGATE_API_URL") or DEFAULT_API_URL) == DEFAULT_API_URL
    if hosted and not key:
        stderr(
            "Open https://variantgate.com/login?from=python-demo and create a key under Agents. "
            "Keep the inbox open. This command does not save the key."
        )
        key = _prompt()
    if key and (not key.isascii() or not key.isprintable() or " " in key):
        raise ConfigurationError("Use a single agent key without spaces or line breaks.")
    client = ApprovalClient("python-demo", key=key, environ=env)
    stderr("Check your VariantGate inbox for demo.greet. Waiting up to two minutes.")
    client.guard(
        lambda: stdout("Hello from VariantGate!"),
        "demo.greet",
        'Print "Hello from VariantGate!" in this terminal',
        ttl_seconds=120,
        timeout=120,
    )
