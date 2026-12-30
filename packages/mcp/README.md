# VariantGate MCP server for stdio clients

Ask someone to review a proposed action on their phone from an MCP client
that launches local commands. The command relays requests to VariantGate over
HTTPS. It needs Python 3.9+ and has no runtime dependencies.

## Check the connection

With [uv](https://docs.astral.sh/uv/) installed, run this once from a terminal.

```sh
uvx variantgate-mcp@0.1.0 --check
```

Look for `request_approval`, `check_approval`, `withdraw_request` and
`report_outcome`. This asks the public endpoint for its tool list without
using a key. It creates no request and cannot verify your workspace.

## Connect a client

1. [Open a free inbox](https://variantgate.com/login?from=python-mcp&utm_source=pypi&utm_medium=readme&utm_campaign=python_mcp).
   Under **Agents**, make a short-lived key scoped to `demo.greet`. Use a
   workspace without automatic rules. Leave the inbox open.
2. In your client's local MCP server settings use the command `uvx` with
   one argument, `variantgate-mcp@0.1.0`. Leave off `--check`. If you installed
   with `python -m pip install variantgate-mcp==0.1.0`, use the installed
   `variantgate-mcp` command with no arguments instead.
3. Set `VARIANTGATE_KEY` in the client's private environment for this server
   only. Keep the key out of chat, command arguments and shared files.
   Restart the server. Allow at least 40 seconds per tool call.

## Try a denial

Send this to your assistant in a new chat.

> Call request_approval once with agent python-mcp, action demo.greet and
> summary "Print Hello in this chat." If pending, call check_approval with
> the same request ID. Print Hello only if allowed is true and the approved
> summary is unchanged. After printing, report_outcome with succeeded.
> Otherwise stop. Use no other tools.

Choose **Deny**. Check that the assistant skipped the greeting. Repeat in a
new chat and approve the new request. Look for its outcome in the inbox.
Revoke the test key when finished.

These tools let an assistant ask. They cannot force another tool to wait.
For enforcement, [gate the tool that acts](https://variantgate.com/docs/mcp?utm_source=pypi&utm_medium=readme&utm_campaign=python_mcp).
Use the hosted endpoint directly if your client already supports it.

## Data sent

The bridge sends the method, request ID, parameters (including client
information or tool arguments) and bearer key to `https://api.variantgate.com/mcp`.
It never retries a submission. If a reply is lost, check the inbox before
retrying. Closing the client does not withdraw a pending request.

<!-- mcp-name: com.variantgate/approvals -->
