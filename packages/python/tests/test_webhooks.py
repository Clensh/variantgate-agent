import base64
import hashlib
import hmac
import time

import pytest

from variantgate import VariantGateError, WebhookVerificationError, verify_webhook

# The Standard Webhooks spec's own example.
SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"
MSG_ID = "msg_p5jXN8AQM9LWM0D4loKWxJek"
TIMESTAMP = 1614265330
BODY = b'{"test": 2432232314}'
SIGNATURE = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="


def headers(signature: str = SIGNATURE, timestamp: str = str(TIMESTAMP)) -> dict[str, str]:
    return {"webhook-id": MSG_ID, "webhook-timestamp": timestamp, "webhook-signature": signature}


def sign(timestamp: int, body: bytes) -> str:
    key = base64.b64decode(SECRET[len("whsec_") :])
    digest = hmac.new(key, f"{MSG_ID}.{timestamp}.".encode() + body, hashlib.sha256).digest()
    return "v1," + base64.b64encode(digest).decode()


def test_the_standard_webhooks_test_vector_is_accepted() -> None:
    assert verify_webhook(SECRET, headers(), BODY, now=TIMESTAMP) == {"test": 2432232314}


def test_a_text_body_and_headers_in_another_case_are_accepted() -> None:
    mixed = {name.title(): value for name, value in headers().items()}

    assert verify_webhook(SECRET, mixed, BODY.decode(), now=TIMESTAMP) == {"test": 2432232314}


def test_one_matching_signature_among_several_is_enough() -> None:
    several = f"v1,bm90IGl0 v2,other {SIGNATURE}"

    assert verify_webhook(SECRET, headers(several), BODY, now=TIMESTAMP)


def test_a_changed_body_is_refused() -> None:
    with pytest.raises(WebhookVerificationError, match="no signature matches"):
        verify_webhook(SECRET, headers(), b'{"test": 2432232315}', now=TIMESTAMP)


def test_another_secret_is_refused() -> None:
    other = "whsec_dGhpcyBpcyBhIGRpZmZlcmVudCBzZWNyZXQ="

    with pytest.raises(WebhookVerificationError):
        verify_webhook(other, headers(), BODY, now=TIMESTAMP)


def test_a_timestamp_more_than_five_minutes_old_is_refused() -> None:
    with pytest.raises(WebhookVerificationError, match="too far from now"):
        verify_webhook(SECRET, headers(), BODY, now=TIMESTAMP + 301)


def test_a_timestamp_from_the_future_is_refused_too() -> None:
    future = TIMESTAMP + 400

    with pytest.raises(WebhookVerificationError, match="too far from now"):
        verify_webhook(SECRET, headers(sign(future, BODY), str(future)), BODY, now=TIMESTAMP)


def test_a_fresh_message_is_checked_against_the_clock() -> None:
    now = int(time.time())

    assert verify_webhook(SECRET, headers(sign(now, b"{}"), str(now)), b"{}") == {}


def test_missing_headers_are_refused() -> None:
    with pytest.raises(WebhookVerificationError, match="webhook-id header is missing"):
        verify_webhook(SECRET, {}, BODY, now=TIMESTAMP)


def test_a_timestamp_that_is_not_a_number_is_refused() -> None:
    with pytest.raises(WebhookVerificationError, match="not a time"):
        verify_webhook(SECRET, headers(timestamp="soon"), BODY, now=TIMESTAMP)


@pytest.mark.parametrize("secret", ["MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw", "whsec_", "whsec_!!"])
def test_a_secret_that_is_not_a_signing_secret_is_refused(secret: str) -> None:
    with pytest.raises(WebhookVerificationError, match="not a signing secret"):
        verify_webhook(secret, headers(), BODY, now=TIMESTAMP)


def test_a_signature_with_other_characters_is_refused_not_crashed() -> None:
    with pytest.raises(WebhookVerificationError, match="no signature matches"):
        verify_webhook(SECRET, headers("v1,é"), BODY, now=TIMESTAMP)


def test_a_verification_error_is_a_variantgate_error() -> None:
    assert issubclass(WebhookVerificationError, VariantGateError)
