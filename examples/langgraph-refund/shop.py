"""A stand-in for your payment code. Replace it with the real refund call."""

import uuid


class Shop:
    def refund(self, order_id: str, amount_eur: str) -> str:
        refund_id = f"re_{uuid.uuid4().hex[:8]}"
        print(f"shop: refunded €{amount_eur} for order {order_id} ({refund_id})")
        return refund_id


shop = Shop()
