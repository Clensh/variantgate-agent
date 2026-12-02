import hashlib
import math
from collections import OrderedDict

import pytest

from variantgate import canonical_json, details_digest

# The API and the TypeScript SDK must write exactly this text for these details.
SHARED_DETAILS = {
    "order": "A-1001",
    "amount": "30.00",
    "to": {"name": "Ana", "email": "ana@example.com"},
    "items": [2, 1.5, True, None],
}
SHARED_CANONICAL = (
    '{"amount":"30.00","items":[2,1.5,true,null],"order":"A-1001",'
    '"to":{"email":"ana@example.com","name":"Ana"}}'
)


def test_the_cross_language_details_have_the_shared_canonical_form() -> None:
    assert canonical_json(SHARED_DETAILS) == SHARED_CANONICAL


def test_the_cross_language_details_have_the_shared_digest() -> None:
    expected = hashlib.sha256(SHARED_CANONICAL.encode("utf-8")).hexdigest()

    assert details_digest(SHARED_DETAILS) == expected


def test_object_keys_are_sorted_at_every_depth_without_whitespace() -> None:
    value = {"to": "ana@example.com", "amount": 30, "b": [1, {"z": 1, "a": 2}]}

    assert canonical_json(value) == '{"amount":30,"b":[1,{"a":2,"z":1}],"to":"ana@example.com"}'


def test_keys_are_sorted_by_utf16_code_unit_not_by_code_point() -> None:
    # U+FF61 is below U+1F600 as a code point, above its surrogate D83D in UTF-16.
    value = {"｡": 1, "\U0001f600": 2}

    assert canonical_json(value) == '{"\U0001f600":2,"｡":1}'


def test_whole_floats_are_written_as_integers() -> None:
    assert canonical_json([1.0, -0.0, 2.5, -40.0]) == "[1,0,2.5,-40]"


def test_floats_too_big_to_be_safe_integers_keep_their_shortest_form() -> None:
    assert canonical_json([2.0**53, 1e300, 0.1]) == "[9007199254740992.0,1e+300,0.1]"


def test_strings_are_escaped_like_javascript() -> None:
    value = {"note": 'line\nbreak "quoted" \x01 é'}

    assert canonical_json(value) == '{"note":"line\\nbreak \\"quoted\\" \\u0001 é"}'


def test_every_control_character_has_its_javascript_escape() -> None:
    expected = '"\\b\\f\\n\\r\\t\\u001f\\\\/\x7f"'

    assert canonical_json("\b\f\n\r\t\x1f\\/\x7f") == expected


def test_a_lone_surrogate_is_escaped_in_lowercase_hex() -> None:
    assert canonical_json("a\udbffb") == '"a\\udbffb"'


def test_tuples_and_other_mappings_are_written_as_arrays_and_objects() -> None:
    value = OrderedDict([("b", (1, False)), ("a", None)])

    assert canonical_json(value) == '{"a":null,"b":[1,false]}'


def test_big_integers_are_written_in_full() -> None:
    assert canonical_json(2**64) == "18446744073709551616"


@pytest.mark.parametrize("number", [math.nan, math.inf, -math.inf])
def test_numbers_json_cannot_hold_are_refused(number: float) -> None:
    with pytest.raises(ValueError, match="NaN or infinity"):
        canonical_json({"amount": number})


def test_object_keys_that_are_not_strings_are_refused() -> None:
    with pytest.raises(TypeError, match="keys are strings, not int"):
        canonical_json({1: "one"})


def test_values_that_are_not_json_are_refused() -> None:
    with pytest.raises(TypeError, match="set is not JSON"):
        canonical_json({"tags": {"a"}})
