# Try a denial in VS Code or Cursor

Can your editor send a request to the right inbox and read back a refusal? Use a greeting as the test. Nothing needs to run in a terminal. If you want to avoid using a model, [try the Python example](../mcp-inbox) instead.

## Prepare a test key

[Open a free workspace](https://variantgate.com/login?from=mcp-editors&start=guest&utm_source=github&utm_medium=example&utm_campaign=mcp_editors) and keep the inbox open. Use a workspace without automatic rules. Under **Agents**, create a short-lived key scoped to `demo.greet`. One test uses one request.

Keep the key out of chat, URLs and project files. Both links below contain only a placeholder. Before accepting, check that the server is named `variantgate`, connects to `https://api.variantgate.com/mcp` and runs no local command. Choose just one editor.

## VS Code

[Add VariantGate to VS Code](https://vscode.dev/redirect/mcp/install?name=variantgate&inputs=%5B%7B%22description%22%3A%22VARIANTGATE_AGENT_KEY%22%2C%22id%22%3A%22variantgate-agent-key%22%2C%22password%22%3Atrue%2C%22type%22%3A%22promptString%22%7D%5D&config=%7B%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fapi.variantgate.com%2Fmcp%22%2C%22headers%22%3A%7B%22Authorization%22%3A%22Bearer%20%24%7Binput%3Avariantgate-agent-key%7D%22%7D%7D)

Start the server from **MCP: List Servers**. Enter the key alone in the password prompt for `VARIANTGATE_AGENT_KEY`. If the link doesn't open the editor, use **MCP: Open User Configuration** and merge these entries into the existing lists. Keep any other servers and inputs.

```json
{
  "inputs": [
    {
      "id": "variantgate-agent-key",
      "type": "promptString",
      "description": "VARIANTGATE_AGENT_KEY",
      "password": true
    }
  ],
  "servers": {
    "variantgate": {
      "type": "http",
      "url": "https://api.variantgate.com/mcp",
      "headers": {
        "Authorization": "Bearer ${input:variantgate-agent-key}"
      }
    }
  }
}
```

## Cursor

Make `VARIANTGATE_AGENT_KEY` available to the editor through your environment. Fully quit and reopen Cursor from that environment. Use a trusted project because child processes may inherit the key.

[Add VariantGate to Cursor](https://cursor.com/install-mcp?name=variantgate&config=eyJ1cmwiOiJodHRwczovL2FwaS52YXJpYW50Z2F0ZS5jb20vbWNwIiwiaGVhZGVycyI6eyJBdXRob3JpemF0aW9uIjoiQmVhcmVyICR7ZW52OlZBUklBTlRHQVRFX0FHRU5UX0tFWX0ifX0%3D)

If the browser hands you back to a sign-in page, add the entry under `mcpServers` in your user file `~/.cursor/mcp.json` instead.

```json
{
  "mcpServers": {
    "variantgate": {
      "url": "https://api.variantgate.com/mcp",
      "headers": {
        "Authorization": "Bearer ${env:VARIANTGATE_AGENT_KEY}"
      }
    }
  }
}
```

## Check the decision

1. Enable only the VariantGate tools for this chat. Seeing the tools confirms discovery. Calls still need a working key.
2. Send the first prompt below. Review the tool arguments before letting the editor send the request. That local confirmation lets the call reach the inbox.
3. Deny the matching request in the inbox within two minutes. Send the second prompt in the same chat. Inspect the tool result itself. Expect the same ID, `status: "denied"` and `allowed: false`.

> Call request_approval once with agent "editor-demo", action "demo.greet", summary "Print a greeting", ttl_seconds 120 and wait_seconds 0. Show me the request ID and stop. Do not print a greeting or use any other tool.

> Call check_approval with that request_id and wait_seconds 0. Show me the status and allowed fields. Do nothing else.

If the call fails, check the inbox before retrying. For an authentication error, check the key's lifetime and scope, and whether the editor received the variable. If the ID differs or the result is pending, stop. Revoke the test key and remove the server and test variable when finished.

This checks the round trip. A model can skip an optional tool. For enforcement, [put the decision check in the code that performs the action](../mcp-inbox/inbox.py).
