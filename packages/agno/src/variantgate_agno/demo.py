"""Try an Agno confirmation with a scripted model and an in-memory archive."""

import argparse
import getpass
import warnings
from collections.abc import Callable
from typing import Any, Never

from agno.agent import Agent
from agno.db.in_memory import InMemoryDb
from agno.models.base import Model
from agno.models.response import ModelResponse
from agno.run import RunStatus
from agno.tools import tool
from variantgate import ApprovalClient

from . import Reviewer, review_record

LOGIN = (
    "https://variantgate.com/login?from=agno-archive"
    "&utm_source=pypi&utm_medium=cli&utm_campaign=agno_archive"
)


class Scripted(Model):
    def invoke(self, messages: Any, **kwargs: Any) -> ModelResponse:
        if any(m.role == "tool" for m in messages):
            return ModelResponse(role="assistant", content="Done")
        call = {
            "id": "call1",
            "type": "function",
            "function": {"name": "archive", "arguments": '{"record_id":"A7"}'},
        }
        return ModelResponse(role="assistant", tool_calls=[call])

    def _parse_provider_response(self, response: ModelResponse, **kwargs: Any) -> ModelResponse:
        return response

    def _unsupported(self, *args: Any, **kwargs: Any) -> Never:
        raise NotImplementedError("This trial uses synchronous calls only")

    ainvoke = invoke_stream = ainvoke_stream = _parse_provider_response_delta = _unsupported


class Disconnected:
    def wait_for_approval(self, action: str, summary: str, *, ttl_seconds: int) -> Never:
        print(f"Simulating a disconnected inbox. {summary}")
        raise ConnectionError


def trial(client: Reviewer) -> bool:
    log: list[str] = []

    @tool(requires_confirmation=True)
    def archive(record_id: str) -> str:
        """Archive a record in memory."""
        log.append(record_id)
        return "Archived"

    database: Callable[[], InMemoryDb] = InMemoryDb
    agent = Agent(model=Scripted(id="script"), tools=[archive], db=database(), telemetry=False)
    result = agent.run("Archive A7")
    if not result.is_paused or log:
        raise RuntimeError("Expected a pause before the tool ran")
    (pending,) = result.active_requirements
    approved = review_record(
        pending, client=client, tool="archive", argument="record_id", action="demo.archive"
    )
    resumed = agent.continue_run(result, requirements=result.requirements)
    if resumed.status != RunStatus.completed or log != (["A7"] if approved else []):
        raise RuntimeError("Unexpected Agno resume result")
    print("Archived in memory:", log)
    return approved


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inbox", action="store_true", help="Send one real request for A7")
    if not parser.parse_args().inbox:
        ran = trial(Disconnected())
        print(f"To try --inbox, create a demo.archive key at {LOGIN}")
        return int(ran)
    print("Keep your inbox open. Review A7 within two minutes.", flush=True)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            key = getpass.getpass("Agent key (hidden): ").strip()
    except (getpass.GetPassWarning, EOFError):
        return 2
    if not key:
        return 2
    return 0 if trial(ApprovalClient("agno-archive", key=key, environ={})) else 1
