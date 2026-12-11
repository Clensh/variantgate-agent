"""One call to the API, with every way it can fail turned into an error."""

import http.client
import json
import urllib.error
import urllib.request
from typing import Any, Optional

from ._version import __version__
from .errors import (
    ApprovalApiError,
    OnBehalfLockedError,
    OutOfScopeError,
    PlanLockedError,
    RunLinkedError,
    RunStoppedError,
)
from .types import Decision

USER_AGENT = f"variantgate-python/{__version__}"


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    """Refuses every redirect, so the key never goes to another address.

    urllib's default opener follows a redirect to any host and keeps the
    Authorization header. The API never redirects, so any redirect is an
    error, even one to the same host.
    """

    def redirect_request(
        self,
        req: urllib.request.Request,
        fp: Any,
        code: int,
        msg: str,
        headers: Any,
        newurl: str,
    ) -> None:
        fp.close()
        raise ApprovalApiError(
            f"the API answered {code} with a redirect, and redirects are never "
            "followed so the key stays with the address you set",
            "redirect",
            code,
        )


_OPENER = urllib.request.build_opener(_NoRedirects)


def call(
    url: str,
    key: str,
    method: str,
    body: Optional[dict[str, Any]],
    timeout: float,
) -> Decision:
    """Sends one call and returns the request the API answered with."""
    return _decision(*_send(url, key, method, body, timeout))


def call_object(
    url: str,
    key: str,
    method: str,
    body: Optional[dict[str, Any]],
    timeout: float,
) -> dict[str, Any]:
    """Sends one call and returns the JSON object the API answered with."""
    return _object(*_send(url, key, method, body, timeout))


def _send(
    url: str, key: str, method: str, body: Optional[dict[str, Any]], timeout: float
) -> tuple[int, bytes]:
    """Sends one call and returns the status and body of a successful answer."""
    data = None if body is None else json.dumps(body).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={
            "accept": "application/json",
            "authorization": f"Bearer {key}",
            "content-type": "application/json",
            "user-agent": USER_AGENT,
        },
    )
    try:
        with _OPENER.open(request, timeout=timeout) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        raise _refusal(error.code, error.read()) from None
    except (OSError, http.client.HTTPException) as error:
        message = str(getattr(error, "reason", None) or error) or type(error).__name__
        raise ApprovalApiError(message, "network", 0) from error


def _parse(raw: bytes) -> Any:
    try:
        return json.loads(raw.decode("utf-8"))
    except ValueError:
        return None


def _decision(status: int, raw: bytes) -> Decision:
    """The request in a successful answer. Anything unexpected is refused."""
    parsed = _parse(raw)
    looks_right = (
        isinstance(parsed, dict)
        and isinstance(parsed.get("id"), str)
        and isinstance(parsed.get("status"), str)
    )
    if not looks_right:
        raise ApprovalApiError(
            "the API sent an answer that is not a request", "invalid_response", status
        )
    decision: Decision = parsed
    return decision


def _object(status: int, raw: bytes) -> dict[str, Any]:
    """Any JSON object the API answered with. Anything else is refused."""
    parsed = _parse(raw)
    if not isinstance(parsed, dict):
        raise ApprovalApiError(
            "the API sent an answer that is not an object", "invalid_response", status
        )
    answer: dict[str, Any] = parsed
    return answer


def _refusal(status: int, raw: bytes) -> ApprovalApiError:
    parsed = _parse(raw)
    detail = parsed.get("error") if isinstance(parsed, dict) else None
    if not isinstance(detail, dict):
        detail = {}
    message = detail.get("message")
    code = detail.get("code")
    text = message if isinstance(message, str) else f"the API answered {status}"
    if code == OutOfScopeError.CODE:
        return OutOfScopeError(text, status)
    if code == OnBehalfLockedError.CODE:
        return OnBehalfLockedError(text, status)
    if code == PlanLockedError.CODE:
        return PlanLockedError(text, status)
    if code == RunLinkedError.CODE:
        return RunLinkedError(text, status)
    if code == RunStoppedError.CODE:
        return RunStoppedError(text, status)
    return ApprovalApiError(text, code if isinstance(code, str) else "unknown", status)
