# VariantGate approvals for Hermes Agent

A Hermes plugin that asks a person before Hermes runs a terminal command or code. The question goes to the VariantGate inbox, a phone notification, Slack, Teams, Telegram or email; the call runs only after an explicit yes. Rules a workspace owner writes answer the routine calls, and every decision is recorded with who made it.

## Install

You need a VariantGate workspace (free for 100 requests a month, at [variantgate.com](https://variantgate.com/login)) and an agent key from its Agents page. The key can ask and read its own requests; it can never approve anything.

```sh
hermes plugins install Clensh/variantgate-agent/integrations/hermes --enable
hermes plugins config variantgate
```

Paste the key as the agent key (it is stored as `VARIANTGATE_KEY` in Hermes's `.env`), then restart the gateway or the Desktop app so a running Hermes loads the plugin.

## What it does

- A `pre_tool_call` hook sends each call to a listed tool (by default `terminal` and `execute_code`) to `api.variantgate.com`: the tool name, a one-line summary and the arguments. Nothing else is read or sent.
- An explicit, unchanged approval lets that one call run, once. Hermes's own dangerous-command check still applies after it.
- A denial, an approval of a changed version, a paused workspace, a missing or wrong key and any error block the call, and the reason becomes the tool's result.
- Hermes gives a plugin hook at most 30 seconds (`plugins.hook_callback_timeout`). After `wait_seconds` (25 by default) without an answer the call is blocked as still waiting, and the request stays open for 15 minutes: the same call made again in the same session runs once someone approved it, without a second request.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `agent_key` | | The agent key, kept as `VARIANTGATE_KEY`. Without one every listed call is blocked. |
| `tools` | `[terminal, execute_code]` | Tools whose calls wait for a person. A name ending in `*` covers every tool that starts with it, such as `mcp__stripe__*`. |
| `wait_seconds` | `25` | How long one call waits. Keep it under `plugins.hook_callback_timeout`. |
| `agent_name` | `Hermes Agent` | The name people see on each request. |
| `api_url` | `https://api.variantgate.com` | Change it only if you run VariantGate yourself. |

Hermes's `--safe-mode` turns off every plugin, this one included.

Guide: [variantgate.com/docs/integrations/hermes](https://variantgate.com/docs/integrations/hermes). License: MIT.
