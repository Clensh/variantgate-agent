"""Sub-agent runs: an agent links a sub-agent's run below its own.

The family is then weighed as one: what any run of it read counts for the
trifecta guard, each request answers to the plans above it too, and
stopping a run stops the runs below it. A link is locked once made and
never approves anything. Both runs belong to the client's key.
"""

from typing import TYPE_CHECKING, Any, Optional
from urllib.parse import quote

from . import _http
from .errors import ApprovalApiError
from .plans import or_none
from .runs import run_id

if TYPE_CHECKING:
    from .client import ApprovalClient


def _checked(value: str, what: str) -> str:
    chosen = run_id(value)
    if chosen is None:
        raise ApprovalApiError(f"{what} needs a run id", "invalid_request", 0)
    return chosen


def link_run(client: "ApprovalClient", run: str, parent: str) -> Optional[dict[str, Any]]:
    """Links sub-agent run ``run`` below ``parent``.

    Raises ``RunLinkedError`` when ``run`` already has another parent; the
    same parent again changes nothing. A loop, a chain more than 5 runs deep
    or a family of more than 100 runs is refused with ``ApprovalApiError``
    (422). Returns None when the server is older than sub-agent runs (404):
    the runs are then weighed apart, as before.
    """
    url = f"{client.api_url}/v1/runs/{quote(_checked(run, 'the sub-agent'), safe='')}/parent"
    body = {"parent": _checked(parent, "the parent")}
    return or_none(lambda: _http.call_object(url, client._key, "PUT", body, client.timeout))
