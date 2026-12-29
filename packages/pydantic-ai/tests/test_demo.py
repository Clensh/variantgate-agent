"""What readers see when trying the package from PyPI."""

import getpass
import os
from unittest.mock import patch

import pytest

from pydantic_ai_variantgate.demo import main
from support import FakeApprovals, answer


@pytest.mark.parametrize(
    ("choices", "entries"),
    [
        (["approve", ""], "[('B2', 25)]"),
        (["deny", "approve"], "[('A1', 25)]"),
        (["yes", ""], "[]"),
    ],
)
def test_local_review_follows_call_ids_without_contacting_the_inbox(
    choices: list[str], entries: str, capsys: pytest.CaptureFixture[str]
) -> None:
    with (
        patch("builtins.input", side_effect=choices),
        patch("pydantic_ai_variantgate.demo.ApprovalClient") as client,
    ):
        assert main(["demo"]) == 0

    client.assert_not_called()
    assert f"Entries: {entries}" in capsys.readouterr().out


@pytest.mark.parametrize(
    "decision",
    [
        answer(allowed=False, status="denied"),
        answer(changed=True),
        answer(paused=True, allowed=False),
    ],
)
def test_inbox_requires_unchanged_approval(
    decision: dict[str, object], capsys: pytest.CaptureFixture[str]
) -> None:
    api = FakeApprovals(decision)
    with (
        patch.dict(os.environ, {"VARIANTGATE_KEY": "sample"}, clear=True),
        patch("pydantic_ai_variantgate.demo.ApprovalClient", return_value=api),
    ):
        assert main(["demo", "--inbox"]) == 1

    assert len(api.asked) == 2
    assert "Entries: []" in capsys.readouterr().out


def test_inbox_records_the_two_approved_orders(capsys: pytest.CaptureFixture[str]) -> None:
    api = FakeApprovals()
    with (
        patch.dict(os.environ, clear=True),
        patch("getpass.getpass", return_value="sample"),
        patch("pydantic_ai_variantgate.demo.ApprovalClient", return_value=api),
    ):
        assert main(["demo", "--inbox"]) == 0

    assert sorted(request["summary"] for request in api.asked) == [
        "Simulate EUR 25 for order A1",
        "Simulate EUR 25 for order B2",
    ]
    assert all(request["action"] == "demo.refund" for request in api.asked)
    assert "Entries: [('A1', 25), ('B2', 25)]" in capsys.readouterr().out


@pytest.mark.parametrize(
    "env", [{"VARIANTGATE_API_URL": "https://example.com"}, {"VARIANTGATE_KEY": "bad key"}]
)
def test_unsafe_configuration_stops_before_prompting(env: dict[str, str]) -> None:
    with patch.dict(os.environ, env, clear=True), patch("getpass.getpass") as prompt:
        assert main(["demo", "--inbox"]) == 2

    prompt.assert_not_called()


def test_a_visible_key_prompt_is_refused() -> None:
    with (
        patch.dict(os.environ, clear=True),
        patch("getpass.getpass", side_effect=getpass.GetPassWarning),
    ):
        assert main(["demo", "--inbox"]) == 2


def test_approving_b2_cannot_run_a1(capsys: pytest.CaptureFixture[str]) -> None:
    api = FakeApprovals()

    def decide(action: str, summary: str, **fields: object) -> dict[str, object]:
        if summary.endswith("B2"):
            return answer()
        return answer(status="denied", allowed=False)

    with (
        patch.dict(os.environ, {"VARIANTGATE_KEY": "sample"}, clear=True),
        patch("pydantic_ai_variantgate.demo.ApprovalClient", return_value=api),
        patch.object(api, "ask", side_effect=decide),
        patch.object(api, "wait", side_effect=lambda decision, timeout: decision),
    ):
        assert main(["demo", "--inbox"]) == 0

    assert "Entries: [('B2', 25)]" in capsys.readouterr().out
