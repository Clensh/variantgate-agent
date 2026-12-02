"""Run plans: a run says at its start which actions it will take.

Each step is an action such as ``email.send`` or a family such as ``kb.*``,
at most so many times when it says. The plan is locked once declared, so
text the agent reads later cannot widen it. Anything the run asks that is
off the plan waits for a person whatever the rules say. A plan never
approves anything.
"""

from collections.abc import Callable, Mapping, Sequence
from typing import TYPE_CHECKING, Any, Optional, Union
from urllib.parse import quote

from . import _http
from .errors import ApprovalApiError
from .runs import run_id

if TYPE_CHECKING:
    from .client import ApprovalClient

Step = Union[str, tuple[str, Optional[int]], Mapping[str, Any]]
"""One step: ``"crm.read"``, ``("email.send", 1)`` or ``{"action": ..., "max": ...}``."""

NOT_FOUND = 404


def plan_steps(steps: Sequence[Step]) -> list[dict[str, Any]]:
    """The steps as the API takes them, with ``max`` only when given."""
    shaped: list[dict[str, Any]] = []
    for step in steps:
        if isinstance(step, str):
            action, most = step, None
        elif isinstance(step, tuple):
            action, most = step
        else:
            action, most = step["action"], step.get("max")
        shaped.append({"action": action} if most is None else {"action": action, "max": most})
    return shaped


def _path(client: "ApprovalClient", run: Optional[str]) -> str:
    chosen = run_id(run) or client.run
    if chosen is None:
        raise ApprovalApiError(
            "a plan belongs to a run: pass run=, or give the client one", "invalid_request", 0
        )
    return f"{client.api_url}/v1/runs/{quote(chosen, safe='')}/plan"


def declare_plan(
    client: "ApprovalClient", goal: str, steps: Sequence[Step], run: Optional[str] = None
) -> Optional[dict[str, Any]]:
    """Declares what the run (``run``, or the client's) will do.

    Raises ``PlanLockedError`` when the run already has a different plan;
    the same plan again changes nothing. Returns None when the server is
    older than run plans (404): the run then goes on under the workspace's
    rules alone, which is no less cautious than before.
    """
    body = {"goal": goal, "steps": plan_steps(steps)}
    url = _path(client, run)
    return or_none(lambda: _http.call_object(url, client._key, "PUT", body, client.timeout))


def or_none(read: Callable[[], dict[str, Any]]) -> Optional[dict[str, Any]]:
    """What ``read`` answers, or None when the API answers 404."""
    try:
        return read()
    except ApprovalApiError as error:
        if error.status == NOT_FOUND:
            return None
        raise


def get_plan(client: "ApprovalClient", run: Optional[str] = None) -> Optional[dict[str, Any]]:
    """The run's plan with how much of each step is used, or None."""
    url = _path(client, run)
    return or_none(lambda: _http.call_object(url, client._key, "GET", None, client.timeout))
