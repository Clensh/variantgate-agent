# Try a FastMCP approval over stdio

Does a refused tool call actually leave the ticket open? This Python example
starts a server in a separate process, calls its tool and reads the ticket
back over MCP. The only state is one ticket in memory. Restarting the server
resets it. No model or ticketing account is needed.

## Check a refusal

[Download ticket_server.py](https://github.com/Clensh/variantgate-agent/releases/download/fastmcp-stdio-1/ticket_server.py)
into a trusted folder. Review [the script](ticket_server.py) and compare
its SHA-256 with the [release](https://github.com/Clensh/variantgate-agent/releases/tag/fastmcp-stdio-1).
Use [uv](https://docs.astral.sh/uv/) with Python 3.11 or newer.

```sh
uv run --script ticket_server.py
```

The first run downloads dependencies. The simulated reviewer always refuses
and needs no key. The check lists the tool, reads the resource, calls
`close_ticket` and reads the resource again. Expect exit 0 and these lines.

```text
T42 is open. Calling close_ticket.
Tool stopped. T42 is still open.
```

## Decide from your phone

1. [Open a free inbox](https://variantgate.com/login?from=fastmcp-stdio&utm_source=github&utm_medium=example&utm_campaign=fastmcp_stdio).
   Choose a workspace without automatic rules. In **Agents**, create a
   short-lived key limited to `demo.ticket.close`.
2. Run `uv run --script ticket_server.py --inbox`. Enter the key at the
   hidden prompt. Look for **fastmcp-stdio** and decide within two minutes.
3. Deny first. The ticket stays open and the command exits 1. Run again
   and approve unchanged. Expect `T42 closed in memory.` and exit 0.
   An edited approval also stops the call. If the check fails with exit 2,
   inspect the inbox before retrying. Revoke the key when finished.

Each inbox run with a valid key submits one real request. A matching owner
rule can decide automatically. The local check reports the state in the
terminal. It sends no outcome back to the inbox.

## Attach your editor

For a client that starts stdio servers, use this entry under its server map.
Replace the path with the absolute path to the reviewed file. Use a tool
timeout of at least 160 seconds for live decisions.

```json
{
  "ticket-desk": {
    "command": "uv",
    "args": ["run", "--script", "/absolute/path/ticket_server.py", "--simulate"]
  }
}
```

Read `ticket://demo/T42` in a client that supports resources. Call
`close_ticket` once with `{"ticket":"T42"}`. Read the same resource in the
same server process and confirm it still says `open`.

For a real decision, replace `--simulate` with `--serve` and supply
`VARIANTGATE_KEY` through the client's private environment for this server.
Keep the key out of chat, arguments and shared configuration. Restart the
server. A fresh call asks again even if T42 is already closed.

## Adapt the example

The resource is deliberately public to connected clients. Keep sensitive
reads behind your own authorization. The [middleware](../../packages/fastmcp)
checks tool calls only. A missing policy blocks a new tool. Validate the
complete input before describing an action, and include every detail that
affects what the reviewer agrees to. The example accepts only T42.

From this directory, run the tests against the published packages with
`uv run --no-project --python 3.13 --with pytest --with variantgate-fastmcp==0.1.0 --with fastmcp==4.2.12 --with variantgate==0.10.0 python -m pytest -q test_ticket.py`.
