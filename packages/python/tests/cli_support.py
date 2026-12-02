"""Runs the command against the fake API and keeps what it printed."""

import json
from typing import Any, Optional

from support import KEY, ApiTest
from variantgate import ApprovalClient, Decision
from variantgate.cli import Io, main


class Interrupted(ApprovalClient):
    """A client whose wait is cut short, as by Ctrl+C."""

    def wait(self, decision: Decision, timeout: Optional[float] = None) -> Decision:
        raise KeyboardInterrupt


class InterruptedAsk(ApprovalClient):
    """A client interrupted while it is still asking."""

    def ask(self, action: str, summary: str, **request: Any) -> Decision:
        raise KeyboardInterrupt


class CliTest(ApiTest):
    def setUp(self) -> None:
        super().setUp()
        self.out: list[str] = []
        self.err: list[str] = []
        self.ran: list[list[str]] = []
        self.exit_code = 0
        self.env = {"VARIANTGATE_API_URL": self.api.url, "VARIANTGATE_KEY": KEY}
        self.client_factory: Any = None

    def run_command(self, command: list[str]) -> int:
        self.ran.append(command)
        return self.exit_code

    def variantgate(self, *argv: str) -> int:
        io = Io(
            env=self.env,
            stdout=self.out.append,
            stderr=self.err.append,
            run=self.run_command,
            client=self.client_factory,
        )
        return main(list(argv), io)

    def printed(self) -> Any:
        return json.loads(self.out[-1])

    def errors(self) -> str:
        return "\n".join(self.err)

    def interrupt(self, client: type[ApprovalClient] = Interrupted) -> None:
        self.client_factory = lambda name: client(name, api_url=self.api.url, key=KEY, environ={})
