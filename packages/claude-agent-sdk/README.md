# Human approval for Claude Agent SDK tools

Use `@reviewed_tool` in place of `@tool` on a Python SDK tool that
changes something. Even if the agent has permission to call the tool,
the handler waits for a separate VariantGate decision on that call.

## Try a release note

Run the SDK tool handler directly. No Claude account, model, or VariantGate
key is needed. After installation this first command works offline.

```sh
uvx variantgate-claude-agent-sdk@0.1.0
```

The demo tries to publish draft D7 to a list in memory while the inbox
is disconnected. Look for `In-memory change log: []`. That empty list
means the publish function never ran.

To decide from your phone, [open a free inbox](https://variantgate.com/login?from=claude-sdk-note&utm_source=pypi&utm_medium=readme&utm_campaign=claude_sdk_note).
You can start as a guest. In **Agents**, make a short-lived key scoped to
`demo.note.publish`. Pick a workspace without automatic rules. Keep the inbox open.

```sh
uvx variantgate-claude-agent-sdk@0.1.0 --inbox
```

Paste the key at the hidden prompt. Each run creates one real request
in your workspace. Approve D7 unchanged within two minutes to see
`In-memory change log: ['Added CSV export.']`. Try again and deny it.
The list stays empty and the command exits with status 1. Nothing is
published externally. Revoke the demo key when finished.

## Register a tool in your agent

Install with `python -m pip install variantgate-claude-agent-sdk` on
Python 3.11 or later. At the prompt, paste a temporary agent key scoped
to `release.publish`. Keep credentials out of the model's context and
any environment accessible to agent commands.

```python
from getpass import getpass

from claude_agent_sdk import ClaudeAgentOptions, create_sdk_mcp_server
from variantgate import ApprovalClient
from variantgate_claude_agent_sdk import reviewed_tool

drafts = {"D7": "Added CSV export.", "D8": "Fixed the print layout."}
published = []


def describe(args):
    draft = args["draft"]
    if set(args) != {"draft"} or not isinstance(draft, str) or draft not in drafts:
        raise ValueError("Expected one known draft")
    return f"Publish {draft} in memory — {drafts[draft]}"


@reviewed_tool(
    "publish",
    "Publish a draft in memory",
    {"draft": str},
    client=ApprovalClient("release-editor", key=getpass("Agent key: "), environ={}),
    action="release.publish",
    describe=describe,
)
async def publish(args):
    published.append(drafts[args["draft"]])
    return {"content": [{"type": "text", "text": "Published"}]}


server = create_sdk_mcp_server("notes", tools=[publish])
options = ClaudeAgentOptions(mcp_servers={"notes": server})
```

Pass `options` to your SDK client. Keep your existing Claude permissions.
Only this registered handler is covered. Shell commands, built-in tools
and other servers have their own permissions.

- Validate **every** field in `describe`. Include the destination and
  effect in the summary. Leave out secrets. The summary goes to reviewers.
- The example uses fixed drafts. For changing data, bind an immutable
  revision to the request and verify it at write time. The wrapper snapshots
  JSON arguments, not database rows. Make writes idempotent.
- Denials, pauses, edits, missing decisions and review errors return an
  SDK tool error. A matching owner allow rule can approve automatically.
  Use a workspace without such rules for human review on every call.
- Every call asks again. A timeout or cancellation can leave an outstanding
  request. Check the inbox and the destination before retrying. Keep handler
  errors safe to display because the SDK may pass them back to the model.

For an example that applies a smaller approved amount through
`can_use_tool`, see [the refund walkthrough](https://github.com/Clensh/variantgate-agent/tree/main/examples/claude-agent-sdk).
