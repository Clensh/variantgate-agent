"""Run the PyPI command through a real LangChain agent."""

from unittest.mock import patch

import pytest

from langchain_variantgate.demo import main
from support import FakeApprovals, answer


@pytest.fixture(autouse=True)
def terminal(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("sys.argv", ["langchain-variantgate", "demo"])
    monkeypatch.delenv("VARIANTGATE_API_URL", raising=False)
    monkeypatch.delenv("VARIANTGATE_KEY", raising=False)


def test_a_yes_prints_once_and_reports_success(capsys: pytest.CaptureFixture[str]) -> None:
    api = FakeApprovals()
    with (
        patch("getpass.getpass", return_value="hidden-value"),
        patch("langchain_variantgate.demo.ApprovalClient", return_value=api) as client,
    ):
        assert main() == 0

    client.assert_called_once_with("langchain-demo", key="hidden-value")
    assert [request["action"] for request in api.asked] == ["tool.say_hello"]
    assert api.asked[0]["ttl_seconds"] == 120
    assert api.outcomes == [("req_1", "succeeded", None)]
    output = capsys.readouterr()
    assert output.out == "Hello from the tool!\n"
    assert "hidden-value" not in output.err


@pytest.mark.parametrize("status", ["denied", "pending", "expired", "approved", "offline"])
def test_without_permission_the_tool_stays_silent(
    status: str, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("VARIANTGATE_KEY", "existing")
    api = FakeApprovals(answer(status=status, allowed=False), fail=status == "offline")
    with patch("langchain_variantgate.demo.ApprovalClient", return_value=api) as client:
        assert main() == 1

    client.assert_called_once_with("langchain-demo", key="existing")
    assert not api.outcomes
    assert not capsys.readouterr().out


def test_a_custom_server_never_receives_a_pasted_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VARIANTGATE_API_URL", "https://example.org")
    with patch("getpass.getpass") as prompt:
        assert main() == 2
        prompt.assert_not_called()


@pytest.mark.parametrize("value", ["", "two words", "a\nb", "🔑"])
def test_invalid_input_never_reaches_the_client(value: str) -> None:
    with (
        patch("getpass.getpass", return_value=value),
        patch("langchain_variantgate.demo.ApprovalClient") as client,
    ):
        assert main() == 2
        client.assert_not_called()


def test_a_terminal_without_hidden_input_stops_before_reading() -> None:
    with patch("getpass.getpass", side_effect=EOFError):
        assert main() == 2
