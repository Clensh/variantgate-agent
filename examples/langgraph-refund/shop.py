"""Simulate a provider that remembers completed refunds for this process only."""

import uuid
from threading import Lock


class Shop:
    def __init__(self) -> None:
        self._completed: dict[str, tuple[str, str, str]] = {}
        self._lock = Lock()

    def refund(self, order_id: str, amount_eur: str, *, idempotency_key: str) -> str:
        with self._lock:
            if previous := self._completed.get(idempotency_key):
                order, amount, receipt = previous
                if (order, amount) != (order_id, amount_eur):
                    raise ValueError("This key belongs to a different refund")
                return receipt
            receipt = f"re_{uuid.uuid4().hex[:8]}"
            self._completed[idempotency_key] = order_id, amount_eur, receipt
            print(f"shop: refunded €{amount_eur} for order {order_id} ({receipt})")
            return receipt


shop = Shop()
