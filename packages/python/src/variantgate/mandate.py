"""Mandates: ask once, up front, for a bounded run of one action.

"Up to 10 refunds, each at most EUR 40, EUR 200 in all, for the next hour,
in this run." Only a workspace owner can grant it. The request that asks
never has ``allowed`` true: each step is still asked for with ``ask`` or
``guard``, in the same run, and the grant answers it until its uses, total
or time run out. After that, steps wait for a person as usual.
"""

from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Optional, Union

from .types import Decision

if TYPE_CHECKING:
    from .client import ApprovalClient

HOLD_SECONDS = 30
"""The longest one call is held open while waiting, as the API allows."""


@dataclass(frozen=True)
class MandateAnswer:
    """How an owner answered a mandate."""

    granted: bool
    """True only when an owner granted it; a denial, expiry or withdrawal is False."""
    request: Decision
    """The request that asked, as it ended. Its ``allowed`` is always False."""


def mandate_terms(
    uses: int,
    minutes: int,
    total: Optional[Union[int, float, str]] = None,
    currency: Optional[str] = None,
) -> dict[str, Any]:
    """The ``mandate`` field of a request: the bounds, with a total only when given."""
    terms: dict[str, Any] = {"uses": uses, "minutes": minutes}
    if total is not None:
        terms["total"] = total
        terms["currency"] = currency
    return terms


def is_granted(decision: Decision) -> bool:
    """Whether a mandate request was granted by an owner."""
    mandate = decision.get("mandate")
    granted = mandate is not None and mandate.get("granted") is True
    return decision.get("status") == "approved" and granted


def request_mandate(
    client: "ApprovalClient",
    action: str,
    summary: str,
    *,
    uses: int,
    minutes: int,
    total: Optional[Union[int, float, str]] = None,
    total_currency: Optional[str] = None,
    timeout: Optional[float] = None,
    **step: Any,
) -> MandateAnswer:
    """Asks for a mandate and waits until an owner decides or ``timeout`` is up.

    ``step`` takes what ``ask`` takes (``run``, ``amount``, ``currency``,
    ``details``...); ``amount`` is the most one step may move. ``total`` is
    in ``total_currency``, or else in ``currency``. A request still pending
    at the end is withdrawn. The API refuses a mandate with no run, with a
    ``*`` in its action, or with a total below one step's amount.
    """
    for taken in ("mandate", "wait_seconds"):
        if taken in step:
            raise TypeError(f"request_mandate sets {taken} itself")
    currency = total_currency or step.get("currency")
    terms = mandate_terms(uses, minutes, total, currency)
    asked = client.ask(action, summary, mandate=terms, wait_seconds=HOLD_SECONDS, **step)
    decided = client.wait(asked, timeout)
    return MandateAnswer(granted=is_granted(decided), request=decided)
