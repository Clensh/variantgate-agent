# VariantGate approvals for Hermes Agent

A Hermes plugin that asks a person before Hermes runs a terminal command or code. The question goes to the VariantGate inbox, a phone notification, Slack, Teams, Telegram or email; the call runs only after an explicit yes. Rules a workspace owner writes answer the routine calls, and every decision is recorded with who made it.

## Check a decision before installing

[Run the sample tool](../../examples/hermes-hook#try-a-real-decision-without-installing-hermes)
with Python and a free inbox. Deny a print, then approve a fresh one after
the hook stops waiting. No Hermes installation or model key needed.

## Install

Run one line at a time in an interactive terminal. Review the Hermes community catalog entry and accept the Python dependency to enable the plugin.

```sh
hermes plugins install variantgate --enable
hermes plugins show variantgate
```

Check for `Status: enabled`. A non-interactive install can skip dependencies and leave the plugin disabled. Run `hermes plugins enable variantgate` in a terminal and check again. If your catalog lacks the entry, install directly from the latest GitHub source with `hermes plugins install Clensh/variantgate-agent/integrations/hermes --enable`.

Run `hermes plugins doctor variantgate --ci` and look for one registered hook. Create an agent key under Agents in a [free workspace](https://variantgate.com/login?from=hermes-plugin&start=guest&utm_source=github&utm_medium=readme&utm_campaign=hermes_catalog). In `hermes plugins config variantgate`, select **Agent key**, paste it and choose **Done**. Hermes keeps it as `VARIANTGATE_KEY` in its `.env`.

Restart the gateway or Desktop app, or start a new CLI session. In a workspace without rules, ask Hermes to run `pwd` with the terminal tool. Deny the request and check that the command did not run. Ask again and approve the new request within 25 seconds. If the command runs without a request, stop and [check the setup](https://variantgate.com/docs/integrations/hermes#verify).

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
