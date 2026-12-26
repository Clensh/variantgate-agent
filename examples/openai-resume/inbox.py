"""One real approval, one resume and an in-memory shipment."""

import asyncio
import sqlite3
from contextlib import closing

from replay import ORDER, pause, resume, shipping_agent
from variantgate import ApprovalClient, NotApprovedError


async def run(client):
    with closing(sqlite3.connect(":memory:")) as db:
        db.execute("CREATE TABLE shipments (order_id TEXT PRIMARY KEY)")
        attempts = []
        agent = shipping_agent(db, attempts)
        saved, reviewed = await pause(agent)
        print("Check the VariantGate inbox. Waiting up to two minutes.")
        try:
            with client.require_approval(
                "demo.ship",
                f"Record one simulated shipment for order {ORDER} in memory",
                ttl_seconds=120,
                timeout=120,
            ):
                await resume(agent, saved, reviewed, "approve")
                if db.execute("SELECT order_id FROM shipments").fetchall() != [(ORDER,)]:
                    raise RuntimeError("Shipment was not recorded")
        except NotApprovedError:
            await resume(agent, saved, reviewed, "deny")
        return attempts


if __name__ == "__main__":
    print("Tool calls:", asyncio.run(run(ApprovalClient("shipping-demo"))))
