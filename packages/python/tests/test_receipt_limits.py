import time
from decimal import Decimal
from typing import Any, Union

import pytest

from receipt_support import AGENT_KEY, NOW, REQUEST, check, receipt, refused
from variantgate import ReceiptError, VariantGateError


@pytest.mark.parametrize("amount", ["30.00", "30", 30, Decimal("12.5"), "0"])
def test_an_amount_up_to_the_approved_one_passes(amount: Union[str, int, Decimal]) -> None:
    assert check(amount=amount).amount == "30.00"


@pytest.mark.parametrize("amount", ["30.01", 31, Decimal("30.000001")])
def test_an_amount_above_the_approved_one_is_refused(amount: Union[str, int, Decimal]) -> None:
    refused("amount is above what was approved", amount=amount)


def test_leaving_the_amount_out_of_an_approval_with_a_limit_is_refused() -> None:
    refused("pass the amount you will move", amount=None)


@pytest.mark.parametrize("currency", ["USD", None])
def test_another_currency_is_refused(currency: Any) -> None:
    refused("currency differs", currency=currency)


def test_the_currency_is_compared_without_regard_to_case() -> None:
    assert check(currency="eur").currency == "EUR"


def test_an_amount_given_for_an_approval_that_states_none_is_refused() -> None:
    refused("this approval states no amount", receipt(amt=None, cur=None))


def test_an_approval_without_an_amount_passes_without_one() -> None:
    assert check(receipt(amt=None, cur=None), amount=None, currency=None).amount is None


def test_a_float_amount_is_a_type_error() -> None:
    with pytest.raises(TypeError, match="never a float"):
        check(amount=30.0)


@pytest.mark.parametrize("amount", ["thirty", "NaN", "Infinity", "-1", [30]])
def test_an_amount_that_is_not_money_is_refused(amount: Any) -> None:
    refused("the amount is not an amount of money", amount=amount)


def test_an_approved_amount_that_is_not_money_is_refused() -> None:
    refused("the approved amount is not an amount of money", receipt(amt="lots"))


def test_a_receipt_for_another_agent_key_is_refused() -> None:
    refused("approved for another agent key", agent_key=REQUEST)


def test_a_receipt_without_an_agent_key_is_refused_when_one_is_expected() -> None:
    refused("approved for another agent key", receipt(key=None), agent_key=AGENT_KEY)


def test_a_receipt_is_accepted_up_to_thirty_seconds_after_it_expires() -> None:
    assert check(now=NOW + 330).issued_at == NOW


def test_an_expired_receipt_is_refused() -> None:
    refused("receipt has expired", now=NOW + 331)


def test_a_receipt_up_to_thirty_seconds_ahead_of_this_clock_is_accepted() -> None:
    assert check(now=NOW - 30).issued_at == NOW


def test_a_receipt_from_the_future_is_refused() -> None:
    refused("receipt is from the future", now=NOW - 31)


def test_a_fresh_receipt_is_checked_against_the_clock() -> None:
    now = int(time.time())

    assert check(receipt(iat=now, exp=now + 300), now=None).issued_at == now


def test_a_receipt_is_accepted_once_and_its_request_id_remembered() -> None:
    seen: set[str] = set()

    check(seen=seen)

    assert seen == {REQUEST}


def test_a_receipt_already_used_is_refused() -> None:
    refused("receipt was already used", seen={REQUEST})


def test_a_refused_receipt_is_not_remembered_as_used() -> None:
    seen: set[str] = set()

    with pytest.raises(ReceiptError):
        check(seen=seen, amount="31")

    assert seen == set()


def test_a_receipt_error_is_a_variantgate_error() -> None:
    assert issubclass(ReceiptError, VariantGateError)
