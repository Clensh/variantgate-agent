"""Cancel windows: an approval that waits a few minutes before the agent may act.

While a request is in its window the API says ``approved`` with ``allowed``
false, and ``acts_at`` says when it goes ahead. Until then any member of the
workspace may cancel it, which turns it ``denied``.
"""

import math
import re
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any, Optional, cast

if TYPE_CHECKING:
    from .types import Decision

_FRACTION = re.compile(r"\.(\d+)")


def parse_time(text: Any) -> Optional[float]:
    """An RFC 3339 time from the API as a timestamp, or ``None`` if unreadable."""
    try:
        normal = _FRACTION.sub(lambda m: "." + m.group(1)[:6].ljust(6, "0"), str(text))
        return datetime.fromisoformat(normal.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def in_cancel_window(decision: "Decision") -> bool:
    """True while a request is approved but still in its cancel window.

    Read from what the API says, not from this machine's clock: until the
    API itself says ``allowed``, the agent must not act.
    """
    return (
        decision.get("status") == "approved"
        and decision.get("allowed") is not True
        and decision.get("paused") is False
        and isinstance(decision.get("acts_at"), str)
    )


def window_ends(decision: "Decision") -> float:
    """How long a request in its window is worth waiting for.

    The API's answer decides when the window is over, never this machine's
    clock, so a readable window is waited out until the API says so; only
    the caller's own timeout ends it sooner. 0 if the time cannot be read.
    """
    at = parse_time(decision.get("acts_at"))
    return 0.0 if at is None else math.inf


def _when(decision: "Decision") -> str:
    """When a request in its window goes ahead, such as ``14:32 UTC``."""
    at = parse_time(decision.get("acts_at"))
    if at is None:
        return "the end of its cancel window"
    return datetime.fromtimestamp(at, timezone.utc).strftime("%H:%M UTC")


def describe_window(decision: "Decision") -> str:
    """A request in its cancel window, in a few words."""
    return (
        f"approved, but it goes ahead only at {_when(decision)}, after its cancel window, "
        "and a person can still cancel it until then"
    )


def kept_window(after: "Decision", before: "Decision") -> "Decision":
    """A request taken back from its window, still saying when it would have gone ahead.

    The API's answer to a withdrawal no longer carries ``acts_at``, so it is
    kept from ``before``.
    """
    if after.get("status") != "withdrawn" or not in_cancel_window(before):
        return after
    kept = dict(after)
    kept["acts_at"] = after.get("acts_at") or before.get("acts_at")
    return cast("Decision", kept)


def withdrawn_from_window(decision: "Decision") -> bool:
    """True when the agent took this request back from its cancel window."""
    return decision.get("status") == "withdrawn" and isinstance(decision.get("acts_at"), str)


def describe_withdrawn(decision: "Decision") -> str:
    """A request taken back from its window, in a few words."""
    return (
        f"withdrawn: it would have gone ahead only at {_when(decision)}, after its "
        "cancel window, and the wait ended first, so it was taken back and nothing "
        "goes ahead"
    )
