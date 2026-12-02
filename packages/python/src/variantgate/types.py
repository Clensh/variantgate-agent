"""The shapes the approvals API sends, as they are on the wire."""

from typing import Any, Literal, Optional, TypedDict, Union

Status = Literal["pending", "approved", "denied", "expired", "withdrawn"]
"""Where a request stands."""

Outcome = Literal["succeeded", "failed"]
"""How an approved action went."""

Amount = Union[str, int, float]
"""Money as the agent states it. A string such as ``"129.00"`` is read exactly."""


SourceKind = Literal["user", "email", "web", "document", "ticket", "chat", "tool", "agent", "other"]
"""What kind of input an agent read."""

Trust = Literal["trusted", "untrusted"]
"""Whether the agent's code vouches for an input."""


class _SourceFields(TypedDict):
    kind: SourceKind
    label: str
    """Which input, such as ``Email from billing@acme.com``. 1 to 200 characters."""


class Source(_SourceFields, total=False):
    """One input the agent read before asking, as the API takes it.

    The person deciding sees it; the agent's own reads never show it back.
    Untrusted input means no ``allow`` rule approves the request on its own.
    """

    excerpt: str
    """The part of the input's text that led to the request, up to 2,000 characters."""
    trust: Trust
    """Defaults to ``trusted`` for ``user`` only; every other kind is untrusted."""


class Approval(TypedDict):
    """One person's approval."""

    at: str
    by: str
    note: Optional[str]
    user_id: str


class MandateView(TypedDict):
    """A mandate's terms as the API shows them on the request that asks for it."""

    granted: bool
    """Whether a workspace owner granted it."""
    minutes: int
    total: Optional[str]
    total_currency: Optional[str]
    uses: int


class _NewerFields(TypedDict, total=False):
    """Fields an older server leaves out, so they may be missing."""

    pause: Optional[Literal["workspace", "agent", "run", "contained"]]
    """What is paused while ``paused`` is true: every agent, this agent, the
    request's run, which a person stopped, or ``contained``: the agent was
    contained after it asked, so this approval is void for good."""
    run: Optional[str]
    """The run the request belongs to, if it was asked with one."""
    acts_at: Optional[str]
    """When an approval in a cancel window goes ahead. Until then ``status`` is
    ``approved`` but ``allowed`` stays false, and any member may cancel it."""
    cancelled_by: Optional[str]
    """Who cancelled the approval during its cancel window."""
    cancelled_at: Optional[str]
    """When the approval was cancelled during its cancel window."""
    mandate: MandateView
    """What the request asks to be allowed for the rest of its run, when it asks
    for a mandate. Such a request never has ``allowed`` true itself."""


class Decision(_NewerFields):
    """A request and where it stands. Act only when ``allowed`` is true."""

    action: str
    agent: str
    allowed: bool
    amount: Optional[str]
    approved_amount: Optional[str]
    approved_summary: str
    approvals: list[Approval]
    approvals_needed: int
    by_rule: bool
    changed: bool
    created_at: str
    currency: Optional[str]
    decided_at: Optional[str]
    decided_by: Optional[str]
    decision_note: Optional[str]
    details: dict[str, Any]
    expires_at: str
    id: str
    key_name: Optional[str]
    outcome: Optional[Outcome]
    outcome_note: Optional[str]
    paused: bool
    status: Status
    summary: str


def is_allowed(decision: Decision) -> bool:
    """True only for an approval that may be acted on now.

    The API already sets ``allowed`` to false for anything else; checking the
    status and the pause as well means a malformed answer can never let an
    agent act: an answer that does not say it is unpaused counts as paused.
    """
    return (
        decision.get("allowed") is True
        and decision.get("status") == "approved"
        and decision.get("paused") is False
    )


def is_changed(decision: Decision) -> bool:
    """True when a person approved a narrower version than was asked.

    Then only ``approved_summary``, for at most ``approved_amount``, may be
    done. An answer that does not say counts as changed, so code built for
    what it asked never runs on a version it was not built for.
    """
    return decision.get("changed") is not False
