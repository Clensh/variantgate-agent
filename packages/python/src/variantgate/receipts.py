"""Checking an approval receipt offline, before a tool does the work.

When a person approves a request, the agent's read of it carries
``receipt``: ``vgr1.<payload>.<signature>``. The payload is base64url (no
padding) of UTF-8 JSON naming the request, workspace, agent key, action,
the most money it may move and a digest of its details. The signature is
Ed25519 over the ASCII bytes of ``vgr1.<payload>``, by a key listed at
``GET /v1/receipt-keys``. A receipt lives five minutes.
"""

import base64
import binascii
import json
import re
import time
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any, Optional, Protocol, Union

from ._ed25519 import verify as _signature_matches
from .canonical import canonical_json, details_digest
from .errors import VariantGateError

__all__ = [
    "RECEIPT_LEEWAY_SECONDS",
    "ReceiptClaims",
    "ReceiptError",
    "canonical_json",
    "details_digest",
    "verify_receipt",
]

RECEIPT_LEEWAY_SECONDS = 30
"""How far apart the issuer's clock and this one may be, in seconds."""

_PREFIX = "vgr1"
_BASE64URL = re.compile("[A-Za-z0-9_-]*")


class ReceiptError(VariantGateError):
    """The receipt does not let this tool do this work. Do not act."""


class SeenReceipts(Protocol):
    """Where request ids of used receipts are kept, such as a ``set``."""

    def __contains__(self, request_id: object, /) -> bool: ...

    def add(self, request_id: str, /) -> None: ...


@dataclass(frozen=True)
class ReceiptClaims:
    """What a checked receipt says a person approved."""

    request_id: str
    workspace_id: str
    agent_key_id: Optional[str]
    action: str
    amount: Optional[str]
    """The most money the work may move, as a decimal string, or ``None``."""
    currency: Optional[str]
    digest: str
    issued_at: int
    expires_at: int
    key_id: str


def _base64url(text: str) -> Optional[bytes]:
    if not _BASE64URL.fullmatch(text):
        return None
    try:
        data = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except (binascii.Error, ValueError):
        return None
    # One text per value: refuses padding bits that are not zero.
    return data if base64.urlsafe_b64encode(data).rstrip(b"=").decode() == text else None


def _payload(part: str) -> dict[str, Any]:
    raw = _base64url(part)
    try:
        payload = json.loads(raw) if raw else None
    except ValueError:
        payload = None
    if not isinstance(payload, dict) or not isinstance(payload.get("kid"), str):
        raise ReceiptError("not a VariantGate receipt")
    return payload


def _public_key(keys: Mapping[str, Any], kid: str) -> bytes:
    listed = keys.get("keys")
    if isinstance(listed, list):
        for entry in listed:
            usable = isinstance(entry, Mapping) and entry.get("alg") == "Ed25519"
            if usable and entry.get("kid") == kid and isinstance(entry.get("public_key"), str):
                return _base64url(entry["public_key"]) or b""
    elif isinstance(keys.get(kid), (bytes, bytearray)):
        return bytes(keys[kid])
    raise ReceiptError("signed by an unknown key")


def _field(payload: Mapping[str, Any], name: str, kind: type, nullable: bool = False) -> Any:
    value = payload.get(name)
    if (value is None and nullable) or (isinstance(value, kind) and not isinstance(value, bool)):
        return value
    raise ReceiptError("not a VariantGate receipt")


def _claims(payload: Mapping[str, Any]) -> ReceiptClaims:
    if type(payload.get("v")) is not int or payload["v"] != 1:
        raise ReceiptError("not a VariantGate receipt")
    return ReceiptClaims(
        request_id=_field(payload, "rid", str),
        workspace_id=_field(payload, "ws", str),
        agent_key_id=_field(payload, "key", str, nullable=True),
        action=_field(payload, "act", str),
        amount=_field(payload, "amt", str, nullable=True),
        currency=_field(payload, "cur", str, nullable=True),
        digest=_field(payload, "dig", str),
        issued_at=_field(payload, "iat", int),
        expires_at=_field(payload, "exp", int),
        key_id=payload["kid"],
    )


def _decimal(value: Union[str, int, Decimal], what: str) -> Decimal:
    if isinstance(value, float):
        raise TypeError("pass the amount as a str, int or Decimal, never a float")
    try:
        number = Decimal(value)
    except (InvalidOperation, TypeError, ValueError):
        number = Decimal("NaN")
    if not number.is_finite() or number < 0:
        raise ReceiptError(f"{what} is not an amount of money")
    return number


def _check_amount(
    claims: ReceiptClaims, amount: Union[str, int, Decimal, None], currency: Optional[str]
) -> None:
    if claims.amount is None:
        if amount is not None:
            raise ReceiptError("this approval states no amount")
        return
    if amount is None:
        raise ReceiptError("this approval has an amount limit: pass the amount you will move")
    if (currency or "").upper() != (claims.currency or "").upper():
        raise ReceiptError("currency differs")
    if _decimal(amount, "the amount") > _decimal(claims.amount, "the approved amount"):
        raise ReceiptError("amount is above what was approved")


def _check_time(claims: ReceiptClaims, now: float) -> None:
    if now > claims.expires_at + RECEIPT_LEEWAY_SECONDS:
        raise ReceiptError("receipt has expired")
    if claims.issued_at > now + RECEIPT_LEEWAY_SECONDS:
        raise ReceiptError("receipt is from the future")


def _signed_claims(receipt: str, keys: Mapping[str, Any]) -> ReceiptClaims:
    parts = receipt.split(".") if isinstance(receipt, str) else []
    if len(parts) != 3 or parts[0] != _PREFIX:
        raise ReceiptError("not a VariantGate receipt")
    payload = _payload(parts[1])
    public_key = _public_key(keys, payload["kid"])
    signature = _base64url(parts[2]) or b""
    if not _signature_matches(public_key, f"{parts[0]}.{parts[1]}".encode(), signature):
        raise ReceiptError("signature does not match")
    return _claims(payload)


def verify_receipt(
    receipt: str,
    *,
    keys: Mapping[str, Any],
    workspace: str,
    action: str,
    details: Any = None,
    amount: Union[str, int, Decimal, None] = None,
    currency: Optional[str] = None,
    agent_key: Optional[str] = None,
    seen: Optional[SeenReceipts] = None,
    now: Optional[float] = None,
) -> ReceiptClaims:
    """Checks that ``receipt`` approves exactly this work now; returns its claims.

    ``keys`` is the JSON object ``GET /v1/receipt-keys`` serves, or a mapping
    of key id to the 32 raw bytes of an Ed25519 public key. ``details`` must
    be what the request carried (``{}`` when left out); ``amount``, a str,
    int or ``Decimal`` and never a float, is the money the work will move, at
    most the approved amount. ``seen`` (such as a ``set``) holds request ids
    already used: a receipt is refused a second time, and its id is added on
    success. Raises ``ReceiptError`` with the reason otherwise.
    """
    claims = _signed_claims(receipt, keys)
    if claims.workspace_id != workspace.lower():
        raise ReceiptError("receipt is for another workspace")
    if claims.action != action:
        raise ReceiptError("receipt is for another action")
    if claims.digest != details_digest({} if details is None else details):
        raise ReceiptError("details differ from what was approved")
    _check_amount(claims, amount, currency)
    if agent_key is not None and claims.agent_key_id != agent_key.lower():
        raise ReceiptError("approved for another agent key")
    _check_time(claims, time.time() if now is None else now)
    if seen is not None:
        if claims.request_id in seen:
            raise ReceiptError("receipt was already used")
        seen.add(claims.request_id)
    return claims
