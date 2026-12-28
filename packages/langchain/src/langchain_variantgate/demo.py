"""One real approval for a scripted LangChain tool call."""

import argparse
import getpass
import os
import sys
import warnings
from collections.abc import Sequence
from typing import Any, cast

from langchain.agents import create_agent
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage, HumanMessage
from variantgate import ApprovalClient, ConfigurationError

from ._request import Approvals
from .middleware import VariantGateMiddleware


class _LocalModel(GenericFakeChatModel):
    def bind_tools(self, tools: Sequence[Any], **kwargs: Any) -> "_LocalModel":
        return self


def _key() -> str:
    if key := os.getenv("VARIANTGATE_KEY"):
        return key
    if os.getenv("VARIANTGATE_API_URL"):
        raise ConfigurationError("Set VARIANTGATE_KEY for a custom API address.")
    print(
        "Open https://variantgate.com/login?from=langchain-demo and create a key under Agents.",
        file=sys.stderr,
    )
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            return getpass.getpass("Agent key (hidden): ").strip()
        except (getpass.GetPassWarning, EOFError, OSError):
            raise ConfigurationError("Use a terminal or set VARIANTGATE_KEY.") from None


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["demo"])
    parser.parse_args()
    try:
        key = _key()
        if not key or not key.isascii() or not key.isprintable() or " " in key:
            raise ConfigurationError("Enter one agent key without spaces or line breaks.")
        client = ApprovalClient("langchain-demo", key=key)
    except ConfigurationError as error:
        print(error, file=sys.stderr)
        return 2

    ran = False

    def say_hello() -> str:
        """Print a greeting in this terminal."""
        nonlocal ran
        print("Hello from the tool!")
        ran = True
        return "Greeting printed"

    model = _LocalModel(
        messages=iter(
            [
                AIMessage(
                    content="", tool_calls=[{"name": "say_hello", "args": {}, "id": "hello"}]
                ),
                AIMessage(content="Done"),
            ]
        )
    )
    gate = VariantGateMiddleware(client=cast(Approvals, client), ttl_seconds=120, timeout=120)
    agent = create_agent(model, tools=[say_hello], middleware=[gate])
    print("Check your inbox for tool.say_hello. Waiting up to two minutes.", file=sys.stderr)
    agent.invoke({"messages": [HumanMessage(content="Say hello")]})
    if not ran:
        print("The tool did not run. Check the decision and your agent key.", file=sys.stderr)
        return 1
    return 0
