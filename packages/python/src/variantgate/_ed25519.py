"""Checking an Ed25519 signature (RFC 8032), in plain Python.

Only verification lives here: VariantGate signs, tools check. It follows the
RFC's reference code and section 5.1.7, with the cofactorless check
``[S]B == R + [k]A``. A signature whose ``S`` is not below the group order,
and a point whose encoding is not canonical or not on the curve, are
refused. It is not constant time, which a check of public data does not need.
"""

import hashlib
from typing import Optional

Point = tuple[int, int, int, int]
"""A point in extended coordinates (X, Y, Z, T) with x = X/Z, y = Y/Z, xy = T/Z."""

P = 2**255 - 19
L = 2**252 + 27742317777372353535851937790883648493
"""The order of the group the base point makes."""

_D = -121665 * pow(121666, P - 2, P) % P
_SQRT_M1 = pow(2, (P - 1) // 4, P)
_BASE_X = 15112221349535400772501151409588531511454012693041857206046113283949847762202
_BASE_Y = 4 * pow(5, P - 2, P) % P
BASE: Point = (_BASE_X, _BASE_Y, 1, _BASE_X * _BASE_Y % P)
_IDENTITY: Point = (0, 1, 1, 0)


def _add(a: Point, b: Point) -> Point:
    first = (a[1] - a[0]) * (b[1] - b[0]) % P
    second = (a[1] + a[0]) * (b[1] + b[0]) % P
    third = 2 * a[3] * b[3] * _D % P
    fourth = 2 * a[2] * b[2] % P
    e, f, g, h = second - first, fourth - third, fourth + third, second + first
    return (e * f % P, g * h % P, f * g % P, e * h % P)


def multiply(scalar: int, point: Point) -> Point:
    """``scalar`` times ``point``, by double and add."""
    result = _IDENTITY
    while scalar > 0:
        if scalar & 1:
            result = _add(result, point)
        point = _add(point, point)
        scalar >>= 1
    return result


def encode(point: Point) -> bytes:
    """The 32-byte encoding: y, little-endian, with the low bit of x on top."""
    z_inverse = pow(point[2], P - 2, P)
    x, y = point[0] * z_inverse % P, point[1] * z_inverse % P
    return (y | ((x & 1) << 255)).to_bytes(32, "little")


def _recover_x(y: int, sign: int) -> Optional[int]:
    if y >= P:
        return None
    x2 = (y * y - 1) * pow(_D * y * y + 1, P - 2, P) % P
    if x2 == 0:
        return None if sign else 0
    x = pow(x2, (P + 3) // 8, P)
    if (x * x - x2) % P != 0:
        x = x * _SQRT_M1 % P
    if (x * x - x2) % P != 0:
        return None
    return P - x if (x & 1) != sign else x


def _decode(data: bytes) -> Optional[Point]:
    y = int.from_bytes(data, "little")
    sign, y = y >> 255, y & ((1 << 255) - 1)
    x = _recover_x(y, sign)
    if x is None:
        return None
    return (x, y, 1, x * y % P)


def hash_to_scalar(data: bytes) -> int:
    """SHA-512 of ``data`` as a little-endian number modulo ``L``."""
    return int.from_bytes(hashlib.sha512(data).digest(), "little") % L


def verify(public_key: bytes, message: bytes, signature: bytes) -> bool:
    """True only when ``signature`` is ``public_key``'s signature of ``message``."""
    if len(public_key) != 32 or len(signature) != 64:
        return False
    signer, commitment = _decode(public_key), _decode(signature[:32])
    s = int.from_bytes(signature[32:], "little")
    if signer is None or commitment is None or s >= L:
        return False
    k = hash_to_scalar(signature[:32] + public_key + message)
    return encode(multiply(s, BASE)) == encode(_add(commitment, multiply(k, signer)))
