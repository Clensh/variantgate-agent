from typing import Any

import pytest

from receipt_support import (
    ACTION,
    AGENT_KEY,
    DETAILS,
    GOOD,
    KEY_SET,
    KEYS,
    KID,
    NOW,
    REQUEST,
    WORKSPACE,
    b64,
    check,
    receipt,
    refused,
    signed,
)
from variantgate import ReceiptClaims


def test_a_good_receipt_returns_what_was_approved() -> None:
    claims = check(agent_key=AGENT_KEY)

    assert claims == ReceiptClaims(
        request_id=REQUEST,
        workspace_id=WORKSPACE,
        agent_key_id=AGENT_KEY,
        action=ACTION,
        amount="30.00",
        currency="EUR",
        digest=claims.digest,
        issued_at=NOW,
        expires_at=NOW + 300,
        key_id=KID,
    )


def test_the_key_set_the_api_serves_is_accepted_as_keys() -> None:
    assert check(keys=KEY_SET).request_id == REQUEST


@pytest.mark.parametrize("token", ["", "vgr1.abc", "vgr2.a.b", "vgr1.a.b.c", f"x{GOOD}", 42])
def test_text_that_is_not_shaped_like_a_receipt_is_refused(token: Any) -> None:
    refused("not a VariantGate receipt", token)


@pytest.mark.parametrize(
    "payload", ["", "!!!!", "e30=", "e31", b64(b"[1]"), b64(b"not json"), b64(b'{"kid":7}')]
)
def test_a_payload_that_is_not_a_json_object_with_a_key_id_is_refused(payload: str) -> None:
    refused("not a VariantGate receipt", signed(payload))


@pytest.mark.parametrize(
    "keys",
    [
        {"other": KEYS[KID]},
        {KID: b64(KEYS[KID])},
        {"keys": [{"kid": "other", "alg": "Ed25519", "public_key": b64(KEYS[KID])}]},
        {"keys": [{"kid": KID, "alg": "RS256", "public_key": b64(KEYS[KID])}]},
        {"keys": ["not a key", {"kid": KID, "alg": "Ed25519"}]},
    ],
)
def test_a_receipt_from_a_key_not_in_the_key_set_is_refused(keys: Any) -> None:
    refused("signed by an unknown key", keys=keys)


def test_a_receipt_signed_with_another_secret_is_refused() -> None:
    refused("signature does not match", receipt(secret=bytes(32)))


def test_a_receipt_whose_payload_was_changed_after_signing_is_refused() -> None:
    payload = receipt(act="deploy.production").split(".")[1]
    good_signature = GOOD.split(".")[2]

    refused("signature does not match", f"vgr1.{payload}.{good_signature}")


@pytest.mark.parametrize("signature", ["", "!!", "AA=", "AAAAA", "AB"])
def test_a_signature_that_is_not_base64url_is_refused(signature: str) -> None:
    token = GOOD.rsplit(".", 1)[0] + "." + signature

    refused("signature does not match", token)


def test_a_published_key_that_is_not_base64url_matches_nothing() -> None:
    keys = {"keys": [{"kid": KID, "alg": "Ed25519", "public_key": "not base64!"}]}

    refused("signature does not match", keys=keys)


@pytest.mark.parametrize("version", [2, "1", True, 1.0, None])
def test_a_receipt_of_another_version_is_refused(version: Any) -> None:
    refused("not a VariantGate receipt", receipt(v=version))


@pytest.mark.parametrize(
    "field", [{"rid": None}, {"ws": 7}, {"key": 7}, {"amt": 30}, {"iat": True}, {"exp": 1.5}]
)
def test_a_signed_receipt_with_fields_of_the_wrong_type_is_refused(field: Any) -> None:
    refused("not a VariantGate receipt", receipt(**field))


def test_a_receipt_for_another_workspace_is_refused() -> None:
    refused("receipt is for another workspace", workspace=AGENT_KEY)


def test_a_workspace_id_written_in_capitals_still_matches() -> None:
    assert check(workspace=WORKSPACE.upper()).workspace_id == WORKSPACE


def test_a_receipt_for_another_action_is_refused() -> None:
    refused("receipt is for another action", action="payment.payout")


def test_details_other_than_the_approved_ones_are_refused() -> None:
    refused("details differ", details={**DETAILS, "to": "eve@example.com"})


def test_details_left_out_are_checked_as_an_empty_object() -> None:
    refused("details differ", details=None)


def test_a_receipt_without_details_matches_none_passed() -> None:
    token = receipt(dig="44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a")

    assert check(token, details=None).request_id == REQUEST
