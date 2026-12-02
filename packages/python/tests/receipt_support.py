"""An Ed25519 signer (RFC 8032's reference code) and receipts the tests build.

The SDK only verifies; signing lives here so tests check real receipts.
"""

import base64
import hashlib
import json
from typing import Any

import pytest

from variantgate import ReceiptClaims, ReceiptError, details_digest, verify_receipt
from variantgate._ed25519 import BASE, L, encode, hash_to_scalar, multiply

SECRET = bytes(range(32))
KID = "rk_2026_11"
WORKSPACE = "7b0c6a0e-4c1e-4c35-9a52-2a8f4f7f1c01"
REQUEST = "0d9a3a51-1f39-4b51-8f47-62f4a6c3e2aa"
AGENT_KEY = "5e1f0f4b-2b7c-4d9e-a0d6-1c2b3a4d5e6f"
ACTION = "payment.refund"
DETAILS = {"order": "A-1001", "to": "ana@example.com"}
NOW = 1_800_000_000


def _secret_scalar(secret: bytes) -> tuple[int, bytes]:
    digest = hashlib.sha512(secret).digest()
    scalar = int.from_bytes(digest[:32], "little")
    scalar &= (1 << 254) - 8
    scalar |= 1 << 254
    return scalar, digest[32:]


def public_key(secret: bytes = SECRET) -> bytes:
    """The public key that goes with ``secret``."""
    return encode(multiply(_secret_scalar(secret)[0], BASE))


def sign(secret: bytes, message: bytes) -> bytes:
    """The Ed25519 signature of ``message`` with ``secret``."""
    scalar, prefix = _secret_scalar(secret)
    nonce = hash_to_scalar(prefix + message)
    commitment = encode(multiply(nonce, BASE))
    k = hash_to_scalar(commitment + public_key(secret) + message)
    return commitment + ((nonce + k * scalar) % L).to_bytes(32, "little")


def b64(data: bytes) -> str:
    """Base64url without padding, as receipts use it."""
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


KEYS = {KID: public_key()}
KEY_SET = {"keys": [{"kid": KID, "alg": "Ed25519", "public_key": b64(public_key())}]}


def claims(**fields: Any) -> dict[str, Any]:
    """A receipt's payload for a refund of at most 30.00 EUR, issued at ``NOW``."""
    base: dict[str, Any] = {
        "v": 1,
        "kid": KID,
        "rid": REQUEST,
        "ws": WORKSPACE,
        "key": AGENT_KEY,
        "act": ACTION,
        "amt": "30.00",
        "cur": "EUR",
        "dig": details_digest(DETAILS),
        "iat": NOW,
        "exp": NOW + 300,
    }
    return {**base, **fields}


def signed(payload: str, secret: bytes = SECRET) -> str:
    """``vgr1.<payload>.<signature>`` for a payload part already encoded."""
    return f"vgr1.{payload}.{b64(sign(secret, f'vgr1.{payload}'.encode()))}"


def receipt(secret: bytes = SECRET, **fields: Any) -> str:
    """A receipt signed with ``secret`` for ``claims(**fields)``."""
    return signed(b64(json.dumps(claims(**fields)).encode()), secret)


GOOD = receipt()


def check(token: str = GOOD, **overrides: Any) -> ReceiptClaims:
    """Checks ``token`` for the refund the receipts in these tests approve."""
    request: dict[str, Any] = {
        "keys": KEYS,
        "workspace": WORKSPACE,
        "action": ACTION,
        "details": DETAILS,
        "amount": "30.00",
        "currency": "EUR",
        "now": NOW,
    }
    return verify_receipt(token, **{**request, **overrides})


def refused(reason: str, token: str = GOOD, **overrides: Any) -> None:
    """Checks that ``check`` refuses with ``reason``."""
    with pytest.raises(ReceiptError, match=reason):
        check(token, **overrides)
