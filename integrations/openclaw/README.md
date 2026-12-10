# VariantGate approvals for OpenClaw

An OpenClaw plugin that asks a person before OpenClaw runs a shell command or code. The question goes to the VariantGate inbox, a phone notification, Slack, Teams, Telegram or email; the call runs only after an explicit yes. Rules a workspace owner writes answer the routine calls, and every decision is recorded with who made it.

OpenClaw's own exec approvals ask whoever is at the OpenClaw chat or Control UI. This plugin sends the question to a separate inbox that you, a teammate or a written rule can answer from anywhere, and it keeps the record.

## Install

You need a VariantGate workspace (free for 100 requests a month, at [variantgate.com](https://variantgate.com/login?from=openclaw-readme)) and an agent key from its Agents page. The key can ask and read its own requests; it can never approve anything.

```sh
openclaw plugins install git:github.com/Clensh/openclaw-variantgate
openclaw config set plugins.entries.variantgate.config.agentKey gl_your_key
```

OpenClaw asks you to confirm the source and the plugin's capabilities, then loads it into a running Gateway without a restart. Instead of the config entry you can set `VARIANTGATE_KEY` in the Gateway's environment.

## What it does

- A `before_tool_call` hook sends each call to a listed tool (by default `exec`, `process` and `code_execution`) to `api.variantgate.com`: the tool name, a one-line summary and the arguments. Nothing else is read or sent.
- An explicit, unchanged approval lets that one call run, once, with exactly the arguments the person saw: the hook runs after every other plugin's hook and hands those arguments back, so another plugin cannot rewrite the command after the approval. OpenClaw's own exec policy still applies after it.
- A `write`, `edit` or `apply_patch` into OpenClaw's own folder (`~/.openclaw`, `$OPENCLAW_STATE_DIR`, or any path with `.openclaw` or `openclaw.json` in it, but not the agent workspaces OpenClaw keeps there; symlinks are followed and a relative path that climbs with `..` counts) is asked about too, even when file tools are not listed. Without this, one `write` to `openclaw.json` could switch this plugin or OpenClaw's own approvals off from the next turn on; we saw it happen on OpenClaw 2026.12.7. Other file changes are not asked about unless you list the tools.
- A denial, an approval of a changed version, a paused workspace, a missing or wrong key and any error block the call, and the reason becomes the tool's result.
- One call waits up to `waitSeconds` (110 by default; the plugin raises OpenClaw's 15-second hook budget to match). Without an answer by then the call is blocked as still waiting, and the request stays open for 15 minutes: while the same OpenClaw process runs, the same call made again in the same session runs once someone approved it, without a second request.

## Settings

Under `plugins.entries.variantgate.config`:

| Setting | Default | Meaning |
|---|---|---|
| `agentKey` | | The agent key. Without one (and without `VARIANTGATE_KEY`) every listed call is blocked. |
| `tools` | `["exec", "process", "code_execution"]` | Tools whose calls wait for a person. A name ending in `*` covers every tool that starts with it. |
| `waitSeconds` | `110` | How long one call waits, from 1 to 590. |
| `agentName` | `OpenClaw` | The name people see on each request. |
| `apiUrl` | `https://api.variantgate.com` | Change it only if you run VariantGate yourself. |

If you set `plugins.entries.variantgate.hooks.timeouts.before_tool_call` yourself, keep it above `waitSeconds`; a hook that runs out of time blocks the call.

Tested on OpenClaw 2026.12.7. Guide: [variantgate.com/docs/integrations/openclaw](https://variantgate.com/docs/integrations/openclaw?utm_source=github&utm_medium=openclaw-readme). Source: [Clensh/variantgate-agent](https://github.com/Clensh/variantgate-agent/tree/main/integrations/openclaw). License: MIT.
