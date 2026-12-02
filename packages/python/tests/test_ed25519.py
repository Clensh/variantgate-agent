import pytest

from receipt_support import public_key, sign
from variantgate._ed25519 import L, P, verify

# RFC 8032 section 7.1, tests 1 to 3: secret key, public key, message, signature.
VECTORS = [
    (
        "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
        "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
        "",
        "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155"
        "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
    ),
    (
        "4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb",
        "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
        "72",
        "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da"
        "085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
    ),
    (
        "c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7",
        "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025",
        "af82",
        "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac"
        "18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a",
    ),
]
PUBLIC = bytes.fromhex(VECTORS[1][1])
MESSAGE = bytes.fromhex(VECTORS[1][2])
SIGNATURE = bytes.fromhex(VECTORS[1][3])


def little(number: int) -> bytes:
    return number.to_bytes(32, "little")


@pytest.mark.parametrize(("_secret", "public", "message", "signature"), VECTORS)
def test_the_rfc_8032_test_vectors_verify(
    _secret: str, public: str, message: str, signature: str
) -> None:
    hexes = (public, message, signature)

    assert verify(*(bytes.fromhex(value) for value in hexes))


@pytest.mark.parametrize(("secret", "public", "message", "signature"), VECTORS)
def test_the_test_signer_makes_the_rfc_8032_keys_and_signatures(
    secret: str, public: str, message: str, signature: str
) -> None:
    key = bytes.fromhex(secret)

    assert public_key(key).hex() == public
    assert sign(key, bytes.fromhex(message)).hex() == signature


@pytest.mark.parametrize("position", [0, 100, 300, 511])
def test_a_signature_with_one_flipped_bit_fails(position: int) -> None:
    flipped = bytearray(SIGNATURE)
    flipped[position // 8] ^= 1 << (position % 8)

    assert not verify(PUBLIC, MESSAGE, bytes(flipped))


def test_a_changed_message_fails_against_a_good_signature() -> None:
    assert not verify(PUBLIC, b"\x73", SIGNATURE)


def test_another_public_key_fails_against_a_good_signature() -> None:
    assert not verify(bytes.fromhex(VECTORS[0][1]), MESSAGE, SIGNATURE)


def test_an_s_at_or_above_the_group_order_is_refused() -> None:
    s = int.from_bytes(SIGNATURE[32:], "little")
    malleable = SIGNATURE[:32] + little(s + L)

    assert not verify(PUBLIC, MESSAGE, malleable)


@pytest.mark.parametrize(("public", "signature"), [(PUBLIC[:31], SIGNATURE), (PUBLIC, b"")])
def test_keys_and_signatures_of_the_wrong_length_fail(public: bytes, signature: bytes) -> None:
    assert not verify(public, MESSAGE, signature)


@pytest.mark.parametrize("other", [little(P + 1), little(1 | 1 << 255)])
def test_only_the_canonical_encoding_of_a_point_is_accepted(other: bytes) -> None:
    # The identity encoded as y = 1 verifies a zero signature; y = p + 1, or
    # the sign bit set on x = 0, names the same point and must be refused.
    identity, zero = little(1), bytes(32)

    assert verify(identity, MESSAGE, identity + zero)
    assert not verify(other, MESSAGE, identity + zero)
    assert not verify(identity, MESSAGE, other + zero)


def test_a_y_that_is_not_on_the_curve_is_refused() -> None:
    assert not verify(PUBLIC, MESSAGE, little(2) + SIGNATURE[32:])
