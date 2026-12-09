"""The Hermes hook against a stand-in client: only an explicit, unchanged yes lets a call run."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "hermes_variantgate", HERE / "__init__.py", submodule_search_locations=[str(HERE)]
)
assert spec is not None
assert spec.loader is not None
plugin = importlib.util.module_from_spec(spec)
sys.modules["hermes_variantgate"] = plugin
spec.loader.exec_module(plugin)
gate = sys.modules["hermes_variantgate.gate"]

CALL = {"command": "rm -rf build"}


def decision(**fields: Any) -> dict[str, Any]:
    base = {"id": "r1", "status": "approved", "allowed": True, "paused": False}
    return {**base, "changed": False, "decided_by": "maya", **fields}


PENDING = decision(status="pending", allowed=False, decided_by=None)


class Stand:
    def __init__(self, *answers: Any) -> None:
        self.answers, self.asked, self.checked, self.reported = list(answers), [], [], []

    def _next(self) -> Any:
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, Exception):
            raise answer
        return answer

    def ask(self, **request: Any) -> Any:
        self.asked.append(request)
        return self._next()

    def check(self, request_id: str, wait: int = 0) -> Any:
        self.checked.append(request_id)
        return self._next()

    def report_outcome(self, request_id: str, outcome: str, note: str) -> None:
        self.reported.append((request_id, outcome))


class Clock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        self.now += 10
        return self.now


class Ctx:
    def __init__(self, client: Any, **settings: Any) -> None:
        self.client, self.settings, self.hooks = client, settings, {}

    def get_config(self, key: str, default: Any = None) -> Any:
        return self.settings.get(key, default)

    def register_hook(self, name: str, callback: Any) -> None:
        self.hooks[name] = callback


def hook(client: Any, **settings: Any) -> Any:
    ctx = Ctx(client, **settings)
    return plugin.hook_for(ctx, gate.Gate(lambda: ctx.client, now=Clock()))


def test_an_explicit_approval_lets_the_call_run() -> None:
    before = hook(Stand(decision()))

    assert before(tool_name="terminal", args=CALL, session_id="s") is None


def test_a_denial_blocks_the_call_with_the_reason() -> None:
    before = hook(Stand(decision(status="denied", allowed=False, decision_note="not today")))

    result = before(tool_name="terminal", args=CALL, session_id="s")

    assert result["action"] == "block"
    assert "maya denied this in VariantGate: not today" in result["message"]


def test_a_changed_approval_blocks_and_is_reported_as_not_done() -> None:
    client = Stand(decision(changed=True, approved_summary="Only build/cache"))

    result = hook(client)(tool_name="terminal", args=CALL, session_id="s")

    assert result["action"] == "block"
    assert client.reported == [("r1", "failed")]


def test_a_paused_workspace_blocks_even_an_approval() -> None:
    result = hook(Stand(decision(paused=True)))(tool_name="terminal", args=CALL)

    assert "paused" in result["message"]


def test_an_answer_that_does_not_say_it_is_unpaused_blocks() -> None:
    answer = decision()
    del answer["paused"]

    result = hook(Stand(answer))(tool_name="terminal", args=CALL)

    assert result["action"] == "block"


def test_no_answer_in_time_blocks_and_keeps_the_request_open() -> None:
    result = hook(Stand(PENDING))(tool_name="terminal", args=CALL, session_id="s")

    assert result["action"] == "block"
    assert "waiting for a person to approve this in VariantGate (request r1)" in result["message"]


def test_the_same_call_again_checks_the_open_request_instead_of_asking_again() -> None:
    client = Stand(PENDING, decision())
    before = hook(client, wait_seconds=5)
    before(tool_name="terminal", args=CALL, session_id="s")

    second = before(tool_name="terminal", args=CALL, session_id="s")

    assert second is None
    assert (len(client.asked), client.checked) == (1, ["r1"])


def test_an_approval_lets_the_call_run_once_only() -> None:
    client = Stand(PENDING, decision(), PENDING)
    before = hook(client, wait_seconds=5)
    before(tool_name="terminal", args=CALL, session_id="s")
    before(tool_name="terminal", args=CALL, session_id="s")

    third = before(tool_name="terminal", args=CALL, session_id="s")

    assert third["action"] == "block"
    assert len(client.asked) == 2


def test_a_different_call_is_asked_about_separately() -> None:
    client = Stand(PENDING, decision())
    before = hook(client, wait_seconds=5)
    before(tool_name="terminal", args=CALL, session_id="s")

    before(tool_name="terminal", args={"command": "rm -rf dist"}, session_id="s")

    assert len(client.asked) == 2


def test_the_same_call_in_another_session_is_asked_about_separately() -> None:
    client = Stand(PENDING, decision())
    before = hook(client, wait_seconds=5)
    before(tool_name="terminal", args=CALL, session_id="s")

    before(tool_name="terminal", args=CALL, session_id="other")

    assert len(client.asked) == 2


def test_an_error_blocks_the_call() -> None:
    result = hook(Stand(RuntimeError("boom")))(tool_name="terminal", args=CALL)

    assert result["action"] == "block"
    assert "could not be asked (RuntimeError: boom)" in result["message"]


def test_a_missing_key_blocks_and_says_how_to_add_one() -> None:
    ctx = Ctx(None)

    def no_key() -> Any:
        raise gate.NoKeyError

    result = plugin.hook_for(ctx, gate.Gate(no_key))(tool_name="terminal", args=CALL)

    assert "has no agent key" in result["message"]


def test_tools_not_in_the_setting_are_not_asked_about() -> None:
    client = Stand(PENDING)

    result = hook(client)(tool_name="read_file", args={"path": "a"})

    assert (result, client.asked) == (None, [])


def test_a_setting_ending_in_a_star_covers_every_tool_with_that_prefix() -> None:
    assert gate.gated("mcp__stripe__refund", ["mcp__stripe__*"])
    assert not gate.gated("mcp__github__merge", ["mcp__stripe__*"])


def test_a_malformed_tools_setting_falls_back_to_the_default_tools() -> None:
    assert gate.gated("terminal", "terminal,execute_code")


def test_the_request_names_the_tool_and_the_command() -> None:
    client = Stand(decision())

    hook(client)(tool_name="terminal", args=CALL)

    assert client.asked[0]["action"] == "hermes.terminal"
    assert client.asked[0]["summary"] == "Run in the terminal: rm -rf build"


def test_the_wait_setting_is_kept_between_1_and_600_seconds() -> None:
    assert [gate.wait_seconds(v) for v in (0, 5000, "x", "40")] == [1, 600, 25, 40]
