"""What can go wrong. Every one of these means: do not act."""

from typing import TYPE_CHECKING

from .cancel_window import (
    describe_window,
    describe_withdrawn,
    in_cancel_window,
    withdrawn_from_window,
)

if TYPE_CHECKING:
    from .types import Decision


class VariantGateError(Exception):
    """Anything that stops an action. Catch this to handle every refusal."""


class ConfigurationError(VariantGateError):
    """The client was set up wrongly, such as without a key."""


class ApprovalApiError(VariantGateError):
    """The API refused a call, or could not be reached.

    ``code`` is the error code the API sent, such as ``rate_limited``, or
    ``network`` when there was no answer. ``status`` is the HTTP status, or
    0 when there was no response.
    """

    def __init__(self, message: str, code: str, status: int) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


class OutOfScopeError(ApprovalApiError):
    """This agent key may not ask about the action.

    A workspace owner limited the key to other actions, and the message says
    which. Nothing was stored and nobody was told. Asking again will not
    help: an owner has to widen the key's scope, or the agent has to use
    another key. ``code`` is ``action_out_of_scope`` and ``status`` is 403.
    """

    CODE = "action_out_of_scope"
    """The code the API sends for an action outside the key's scope."""

    def __init__(self, message: str, status: int) -> None:
        super().__init__(message, self.CODE, status)


class OnBehalfLockedError(ApprovalApiError):
    """The run already says whom it works for, and that cannot be changed.

    Nothing was changed: the first lock stands, and anything that names
    someone else waits for a person. ``code`` is ``on_behalf_locked`` and
    ``status`` is 409.
    """

    CODE = "on_behalf_locked"
    """The code the API sends for a second, different lock."""

    def __init__(self, message: str, status: int) -> None:
        super().__init__(message, self.CODE, status)


class PlanLockedError(ApprovalApiError):
    """The run already has a different plan, and a plan cannot be changed.

    Nothing was changed: the first plan stands, and anything off it waits
    for a person. ``code`` is ``plan_locked`` and ``status`` is 409.
    """

    CODE = "plan_locked"
    """The code the API sends for a second, different plan."""

    def __init__(self, message: str, status: int) -> None:
        super().__init__(message, self.CODE, status)


class RunLinkedError(ApprovalApiError):
    """The run is already a sub-agent of another run; a link cannot change.

    Nothing was changed: the first link stands. ``code`` is ``run_linked``
    and ``status`` is 409.
    """

    CODE = "run_linked"
    """The code the API sends for a second, different parent."""

    def __init__(self, message: str, status: int) -> None:
        super().__init__(message, self.CODE, status)


class RunStoppedError(ApprovalApiError):
    """A person stopped the run this request belongs to. Nothing was stored.

    The agent must not act, and should stop asking in this run: the API
    refuses everything the run asks from now on. ``code`` is
    ``run_stopped`` and ``status`` is 409.
    """

    CODE = "run_stopped"
    """The code the API sends for a request in a stopped run."""

    def __init__(self, message: str, status: int) -> None:
        super().__init__(message, self.CODE, status)


class NotApprovedError(VariantGateError):
    """A request ended without permission to act.

    ``decision`` is the request as it last stood.
    """

    def __init__(self, decision: "Decision") -> None:
        lead = "Not allowed yet" if in_cancel_window(decision) else "Not approved"
        super().__init__(f"{lead}: the request is {describe(decision)}.")
        self.decision = decision


class ChangedApprovalError(NotApprovedError):
    """A person approved only a changed version, so nothing was done.

    ``decision`` holds what was approved: ``approved_summary`` and
    ``approved_amount``. Pass ``accept_changes=True`` to act on it instead.
    """

    def __init__(self, decision: "Decision") -> None:
        super().__init__(decision)
        self.args = (
            f"Approved only with changes, so nothing was done: {approved_version(decision)}.",
        )


def approved_version(decision: "Decision") -> str:
    """The version a person approved: its wording, and its amount if any."""
    wording = f'"{decision.get("approved_summary") or decision.get("summary")}"'
    amount, currency = decision.get("approved_amount"), decision.get("currency")
    return f"{wording}, for at most {amount} {currency}" if amount and currency else wording


def describe(decision: "Decision") -> str:
    """Where a request stands, in a few words."""
    status = str(decision.get("status", "unknown"))
    if decision.get("pause") == "run":
        return f"{status}, but a person stopped this run"
    if decision.get("pause") == "contained":
        return (
            f"{status}, but this agent was contained after it asked, "
            "so this approval is void for good"
        )
    if status == "approved" and decision.get("paused"):
        if decision.get("pause") == "agent":
            return "approved, but this agent is paused"
        return "approved, but every agent is paused"
    if in_cancel_window(decision):
        return describe_window(decision)
    if withdrawn_from_window(decision):
        return describe_withdrawn(decision)
    cancelled_by = decision.get("cancelled_by")
    if status == "denied" and cancelled_by:
        return f"cancelled by {cancelled_by} during its cancel window"
    note = decision.get("decision_note")
    if status == "denied" and note:
        return f"denied ({note})"
    return status
