"""Run the first Python block readers can copy from PyPI."""

import runpy
from pathlib import Path
from unittest.mock import patch

import pytest

from support import FakeApprovals, answer


@pytest.mark.parametrize("approved", [False, True])
def test_the_quickstart_greets_only_after_approval(
    approved: bool, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    readme = Path(__file__).parents[1] / "README.md"
    script = tmp_path / "hello.py"
    script.write_text(readme.read_text().split("```python\n", 1)[1].split("```", 1)[0])
    status = "approved" if approved else "denied"
    api = FakeApprovals(answer(status=status, allowed=approved))

    with (
        patch("getpass.getpass", return_value="test"),
        patch("variantgate.ApprovalClient", return_value=api),
    ):
        runpy.run_path(str(script))

    output = capsys.readouterr().out
    assert [request["action"] for request in api.asked] == ["tool.say_hello"]
    assert ("Hello from the tool!" in output) is approved
    assert ("did not approve" in output) is not approved
