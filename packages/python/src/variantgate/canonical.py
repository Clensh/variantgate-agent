"""One exact JSON text for a value, so two programs can hash the same details.

The API, the TypeScript SDK and this module write the same text: object keys
sorted by UTF-16 code unit, no whitespace, and strings escaped the way
JavaScript's ``JSON.stringify`` escapes them.
"""

import hashlib
import json
import math
import re
from collections.abc import Mapping
from typing import Any

_MAX_SAFE_INTEGER = 2**53
_LONE_SURROGATE = re.compile("[\ud800-\udfff]")


def _string(text: str) -> str:
    written = json.dumps(text, ensure_ascii=False)
    return _LONE_SURROGATE.sub(lambda match: f"\\u{ord(match.group()):04x}", written)


def _number(number: float) -> str:
    if not math.isfinite(number):
        raise ValueError("JSON has no NaN or infinity")
    if number.is_integer() and abs(number) < _MAX_SAFE_INTEGER:
        return str(int(number))
    return repr(number)


def _object(value: Mapping[Any, Any]) -> str:
    for key in value:
        if not isinstance(key, str):
            raise TypeError(f"JSON object keys are strings, not {type(key).__name__}")
    keys = sorted(value, key=lambda key: key.encode("utf-16-be"))
    return "{" + ",".join(f"{_string(key)}:{canonical_json(value[key])}" for key in keys) + "}"


def canonical_json(value: Any) -> str:
    """``value`` as canonical JSON text.

    Objects (any mapping with string keys), lists and tuples, strings,
    booleans, ``None``, integers and floats are written; anything else raises
    ``TypeError``, and NaN or infinity raises ``ValueError``. A whole float
    below 2**53 is written as an integer, so ``1.0`` is ``1`` and ``-0.0`` is
    ``0``.

    A number JavaScript cannot hold exactly (an integer of 2**53 or more, or
    a float such as ``1e-7`` or ``1e16`` that the languages print
    differently) may make a receipt check fail, never pass. Keep such values,
    and money, in strings.
    """
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return _number(value)
    if isinstance(value, str):
        return _string(value)
    if isinstance(value, Mapping):
        return _object(value)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonical_json(item) for item in value) + "]"
    raise TypeError(f"{type(value).__name__} is not JSON")


def details_digest(details: Any) -> str:
    """The lowercase hex SHA-256 of ``details``' canonical JSON, as UTF-8."""
    return hashlib.sha256(canonical_json(details).encode()).hexdigest()
