"""Resume a paused tool call twice against one in-memory shipping ledger."""

import asyncio
import json
import sqlite3
from contextlib import closing

from agents import Agent, RunConfig, Runner, RunState, function_tool
from agents.testing import ScriptedModel, assistant_message, function_call

CONFIG = RunConfig(tracing_disabled=True)
ORDER = "A17"


def shipping_agent(db, attempts):
    @function_tool(needs_approval=True, failure_error_function=None)
    async def ship(order: str) -> str:
        """Record one simulated shipment for this order."""
        attempts.append(order)
        with db:
            row = db.execute("INSERT INTO shipments VALUES (?) ON CONFLICT DO NOTHING", (order,))
        return "Recorded" if row.rowcount else "Already recorded"

    call = function_call("ship", {"order": ORDER}, call_id="shipment-1")
    done = assistant_message("Finished")
    model = ScriptedModel([[call], [done], [done]])
    return Agent(name="warehouse", model=model, tools=[ship])


async def pause(agent):
    result = await Runner.run(agent, "Ship A17", run_config=CONFIG)
    (item,) = result.interruptions
    if item.name != "ship" or json.loads(item.arguments) != {"order": ORDER} or not item.call_id:
        raise ValueError("Unexpected shipment")
    return result.to_state().to_string(), (item.call_id, item.name, item.arguments)


async def resume(agent, saved, reviewed, answer):
    state = await RunState.from_string(agent, saved)
    (item,) = state.get_interruptions()
    if answer == "approve" and reviewed == (item.call_id, item.name, item.arguments):
        state.approve(item)
    else:
        state.reject(item)
    await Runner.run(agent, state, run_config=CONFIG)


async def trial(answer="deny", *, changed=False):
    with closing(sqlite3.connect(":memory:")) as db:
        db.execute("CREATE TABLE shipments (order_id TEXT PRIMARY KEY)")
        attempts = []
        agent = shipping_agent(db, attempts)
        saved, reviewed = await pause(agent)
        if changed:
            reviewed = (*reviewed[:2], '{"order":"B29"}')
        await asyncio.gather(
            resume(agent, saved, reviewed, answer), resume(agent, saved, reviewed, answer)
        )
        shipments = [order for (order,) in db.execute("SELECT order_id FROM shipments")]
        print("Tool calls:", attempts, "Shipments:", shipments)
        return attempts, shipments
