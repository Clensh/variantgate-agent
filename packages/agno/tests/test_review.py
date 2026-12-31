from unittest.mock import Mock, patch

import pytest
from agno.models.response import ToolExecution
from agno.run.requirement import RunRequirement
from variantgate import ApprovalClient

from variantgate_agno import review_record
from variantgate_agno.demo import main, trial


@pytest.fixture
def client():
    inbox = Mock(spec=ApprovalClient)
    inbox.wait_for_approval.return_value = dict(
        allowed=True,
        status="approved",
        paused=False,
        changed=False,
        action="demo.archive",
        summary="Run archive with record_id=A7",
        approved_summary="Run archive with record_id=A7",
    )
    return inbox


@pytest.fixture
def pending():
    return RunRequirement(
        ToolExecution(
            tool_name="archive",
            tool_call_id="first",
            tool_args={"record_id": "A7"},
            requires_confirmation=True,
        )
    )


def answer(pending, client):
    return review_record(
        pending, tool="archive", argument="record_id", action="demo.archive", client=client
    )


def test_confirmed_call_reaches_the_archive_once(client, capsys):
    assert trial(client)
    client.wait_for_approval.assert_called_once_with(
        "demo.archive", "Run archive with record_id=A7", ttl_seconds=120
    )
    assert "Archived in memory: ['A7']" in capsys.readouterr().out


@pytest.mark.parametrize(
    "change",
    [
        {"allowed": False},
        {"paused": True},
        {"changed": True},
        {"status": "pending"},
        {"status": "denied"},
        {"status": "expired"},
        {"status": "withdrawn"},
        {"action": "other"},
        {"summary": "Archive B1"},
        {"approved_summary": "Preview only"},
    ],
)
def test_invalid_decision_resumes_without_archiving(client, change, capsys):
    client.wait_for_approval.return_value.update(change)
    assert not trial(client)
    assert "Archived in memory: []" in capsys.readouterr().out


@pytest.mark.parametrize(
    "change",
    [
        {"tool_name": "other"},
        {"tool_call_id": None},
        {"confirmed": True},
        {"confirmed": False},
        {"requires_confirmation": False},
        {"requires_url_action": True},
        {"external_execution_required": True},
        {"toolkit": "other"},
        {"tool_args": {"record_id": "A7", "force": True}},
        {"tool_args": {"record_id": "A7\nother"}},
        {"tool_args": {"record_id": 7}},
        {"tool_args": {"record_id": "x" * 65}},
        {"tool_args": {}},
    ],
)
def test_unsupported_call_stops_before_contacting_inbox(pending, client, change):
    for name, value in change.items():
        setattr(pending.tool_execution, name, value)
    with pytest.raises(ValueError):
        answer(pending, client)
    client.wait_for_approval.assert_not_called()


@pytest.mark.parametrize("field", ["tool_call_id", "tool_args"])
def test_swapped_call_cannot_inherit_approval(pending, client, field):
    def swap(*args, **kwargs):
        replacement = "second" if field == "tool_call_id" else {"record_id": "B8"}
        setattr(pending.tool_execution, field, replacement)
        return client.wait_for_approval.return_value

    client.wait_for_approval.side_effect = swap
    with pytest.raises(ValueError, match="changed"):
        answer(pending, client)
    assert pending.tool_execution.confirmed is None


def test_disconnected_demo_ignores_environment_credentials(capsys, monkeypatch):
    monkeypatch.setenv("VARIANTGATE_KEY", "unused")
    with patch("sys.argv", ["demo"]), patch.object(ApprovalClient, "wait_for_approval") as ask:
        assert main() == 0
    ask.assert_not_called()
    assert "Archived in memory: []" in capsys.readouterr().out


def test_inbox_requires_a_hidden_key():
    with patch("sys.argv", ["demo", "--inbox"]), patch("getpass.getpass", side_effect=EOFError):
        assert main() == 2


def test_unavailable_inbox_does_not_expose_exception(pending, client):
    client.wait_for_approval.side_effect = ConnectionError("private")
    assert not answer(pending, client)
    assert pending.tool_execution.confirmed is False
    assert "private" not in pending.tool_execution.confirmation_note
