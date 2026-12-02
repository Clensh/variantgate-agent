"""On-behalf-of locks: a run says at its start whom it works for.

The parties are that one person's or account's email addresses, phone
numbers, IBANs, account numbers and ids, such as ``cus_8812``. The lock is
fixed once declared, so text the agent reads later cannot change it.
Anything the run asks whose details name someone else waits for a person
whatever the rules say. A lock never approves anything.
"""

from collections.abc import Sequence
from typing import TYPE_CHECKING, Any, Optional
from urllib.parse import quote

from . import _http
from .errors import ApprovalApiError
from .plans import or_none
from .runs import run_id

if TYPE_CHECKING:
    from .client import ApprovalClient


def _path(client: "ApprovalClient", run: Optional[str]) -> str:
    chosen = run_id(run) or client.run
    if chosen is None:
        raise ApprovalApiError(
            "an on-behalf-of lock belongs to a run: pass run=, or give the client one",
            "invalid_request",
            0,
        )
    return f"{client.api_url}/v1/runs/{quote(chosen, safe='')}/on-behalf-of"


def declare_on_behalf(
    client: "ApprovalClient",
    parties: Sequence[str],
    label: str = "",
    run: Optional[str] = None,
) -> Optional[dict[str, Any]]:
    """Declares whom the run (``run``, or the client's) works for.

    Raises ``OnBehalfLockedError`` when the run already has a different
    lock; the same lock again changes nothing. Returns None when the server
    is older than these locks (404): the run then goes on under the
    workspace's rules alone, which is no less cautious than before.
    """
    if isinstance(parties, str):
        raise ApprovalApiError("parties is a list of strings, not one string", "invalid_request", 0)
    body = {"label": label, "parties": list(parties)}
    url = _path(client, run)
    return or_none(lambda: _http.call_object(url, client._key, "PUT", body, client.timeout))


def get_on_behalf(client: "ApprovalClient", run: Optional[str] = None) -> Optional[dict[str, Any]]:
    """Whom the run works for, or None when it declared nobody."""
    url = _path(client, run)
    return or_none(lambda: _http.call_object(url, client._key, "GET", None, client.timeout))
