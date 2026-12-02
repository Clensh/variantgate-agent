"""Checking a signed webhook from VariantGate before trusting it.

Messages are signed the Standard Webhooks way (standardwebhooks.com):
HMAC-SHA256 over ``{webhook-id}.{webhook-timestamp}.{body}``, keyed with the
bytes of the secret after ``whsec_``, sent as ``v1,<base64>`` in
``webhook-signature``.

A webhook is a notification, never a permission. Before an agent acts on
one, it reads its request (``ApprovalClient.check``) and acts only when
``allowed`` is true: that read also applies an emergency stop that came
after the decision.
"""

import base64
import binascii
import hashlib
import hmac
import json
import time
from collections.abc import Mapping
from typing import Any, Optional, Union

from .errors import VariantGateError

WEBHOOK_TOLERANCE_SECONDS = 5 * 60
"""How far a message's timestamp may be from now, in seconds."""

_SECRET_PREFIX = "whsec_"


class WebhookVerificationError(VariantGateError):
    """The message did not come from VariantGate, or not recently."""


def _header(headers: Mapping[str, str], name: str) -> str:
    value = headers.get(name)
    if value is None:
        value = next((v for k, v in headers.items() if k.lower() == name), None)
    if not value:
        raise WebhookVerificationError(f"the {name} header is missing")
    return value


def _key(secret: str) -> bytes:
    key = b""
    if secret.startswith(_SECRET_PREFIX):
        try:
            key = base64.b64decode(secret[len(_SECRET_PREFIX) :], validate=True)
        except (binascii.Error, ValueError):
            key = b""
    if not key:
        raise WebhookVerificationError("the secret is not a signing secret (whsec_...)")
    return key


def _check_time(timestamp: str, now: float, tolerance: int) -> None:
    if not timestamp.isdigit():
        raise WebhookVerificationError("the webhook-timestamp is not a time")
    if abs(now - int(timestamp)) > tolerance:
        raise WebhookVerificationError("the webhook-timestamp is too far from now")


def verify_webhook(
    secret: str,
    headers: Mapping[str, str],
    body: Union[bytes, str],
    *,
    tolerance: int = WEBHOOK_TOLERANCE_SECONDS,
    now: Optional[float] = None,
) -> Any:
    """Checks that ``body`` was signed with ``secret`` recently; returns its event.

    Pass the body exactly as it arrived, before any JSON parsing, and the
    request's headers (any mapping; names are matched without regard to
    case). The signature is compared in constant time, and a timestamp more
    than ``tolerance`` seconds from ``now`` (the current time unless given)
    is refused. Raises ``WebhookVerificationError`` otherwise.
    """
    msg_id = _header(headers, "webhook-id")
    timestamp = _header(headers, "webhook-timestamp")
    signatures = _header(headers, "webhook-signature")
    _check_time(timestamp, time.time() if now is None else now, tolerance)
    raw = body.encode() if isinstance(body, str) else body
    signed = f"{msg_id}.{timestamp}.".encode() + raw
    digest = hmac.new(_key(secret), signed, hashlib.sha256).digest()
    expected = base64.b64encode(digest).decode()
    for entry in signatures.split():
        version, _, signature = entry.partition(",")
        if version == "v1" and hmac.compare_digest(signature.encode(), expected.encode()):
            return json.loads(raw)
    raise WebhookVerificationError("no signature matches the message")
