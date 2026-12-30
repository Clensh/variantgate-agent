# Human approval for FastMCP tools

Put the approval check on a Python FastMCP server. A tool call waits while
someone reviews it in VariantGate. The server skips the tool on denial,
an edit, a pause, expiry or a failed check. Tools without a review policy
are blocked too. Tool discovery stays available.

## Try it with no model or account

Run with [uv](https://docs.astral.sh/uv/) and Python 3.11 or newer.

```sh
uvx variantgate-fastmcp@0.1.0
```

A local server tries to close ticket T42 with a simulated reviewer outage.
Look for `T42 stayed open.` The command checks the in-memory ticket and
exits successfully for this expected refusal. No ticket service or model
is involved. The offline simulation sends no approval request.

## Decide from your phone

1. [Open a free inbox](https://variantgate.com/login?from=fastmcp-ticket&utm_source=pypi&utm_medium=readme&utm_campaign=fastmcp_ticket).
   Use a workspace without automatic rules. Under **Agents**, make a
   short-lived key scoped to `demo.ticket.close`.
2. Run `uvx variantgate-fastmcp@0.1.0 --inbox`. Paste the key at the hidden
   terminal prompt. Deny the request within two minutes. T42 stays open
   and the command exits with status 1.
3. Run it again. Approve without edits to see `T42 closed in memory.`
   Each run starts with a fresh ticket. Revoke the demo key afterwards.

Each inbox run with a valid key submits one real request. The demo reads
neither your existing environment key nor a custom API address.

## Protect a server

Install with `python -m pip install variantgate-fastmcp==0.1.0`.
Give only the server a private `VARIANTGATE_KEY` scoped to `ticket.close`.
Keep it out of chat, source and command arguments.

```python
import re

from fastmcp import FastMCP
from variantgate import ApprovalClient
from variantgate_fastmcp import ApprovalMiddleware, Review

server = FastMCP("Support")
closed: set[str] = set()


def describe(args: dict[str, object]) -> str:
    ticket = args.get("ticket")
    if set(args) != {"ticket"} or not isinstance(ticket, str):
        raise ValueError("Expected one ticket")
    if not re.fullmatch(r"T[0-9]{1,6}", ticket):
        raise ValueError("Invalid ticket")
    return f"Close support ticket {ticket} in memory"


@server.tool
def close_ticket(ticket: str) -> str:
    closed.add(ticket)
    return "Closed"


server.add_middleware(
    ApprovalMiddleware(
        ApprovalClient("support"),
        {"close_ticket": Review("ticket.close", describe)},
    )
)

if __name__ == "__main__":
    server.run()
```

Connect a stdio client and call `close_ticket` with `{"ticket":"T42"}`.
Set the client timeout above two minutes. The reviewer sees the action
and description. The middleware does not attach raw arguments. Descriptions
run before tool validation, so validate all fields, include everything that
changes the action and keep secrets out. Use only non-monetary operations.

## Scope

- Use fixed tool names and versions. Install the gate after authorization
  and argument transformations. Keep the tool and any downstream middleware
  trusted. Dispatch uses a private copy of the arguments taken before review.
- This covers ordinary calls through the server's tools/call middleware.
  Direct Python calls, resources, prompts and other servers are independent.
  Avoid background tasks, continuation flows and tools whose effect depends
  on mutable state the description cannot capture.
- An owner's matching allow rule can approve automatically. Require an ask
  rule when a person must decide. A grant covers one invocation. The gate
  does not record completion or guarantee that the tool succeeds.
- Disconnecting can leave a request in the inbox. Check the actual ticket
  before retrying. Never infer success from the approval alone.

See the [source and tests](https://github.com/Clensh/variantgate-agent/tree/main/packages/fastmcp)
or [connect a client to the hosted MCP server](https://variantgate.com/docs/mcp?utm_source=pypi&utm_medium=readme&utm_campaign=fastmcp_ticket)
if you only want the assistant to ask for a decision.
