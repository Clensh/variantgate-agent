# VariantGate for goose

A [goose](https://github.com/aaif-goose/goose) plugin that asks a person before goose runs a shell command, writes or edits a file, starts a subagent, turns on an extension or uses an extension's tool. The person approves or denies from the [VariantGate](https://variantgate.com/?utm_source=github&utm_medium=goose-readme) inbox, a phone notification, Slack, Teams or Telegram. A no blocks the call and tells the model why.

It works in every goose mode, including `GOOSE_MODE=auto`, because goose runs plugin hooks before its own permission check.

## Install

Needs goose 1.63 or later and Node.js 18 or later.

```sh
goose plugin install https://github.com/Clensh/variantgate-goose.git
```

Then give it an agent key, once per computer:

```sh
node ~/.agents/plugins/variantgate/hooks/variantgate.mjs login
```

That opens the browser to sign in or make a free account and saves a key on this computer. Or make a key on the Agents page at [variantgate.com](https://variantgate.com/login?from=goose-readme) and set `VARIANTGATE_KEY` in the environment goose starts in.

Start a new goose session. Every call except the tools that only look (`tree`, `analyze`, `load`, `load_skill`, `read_image` on a local file, listing extensions or apps) now waits for a yes.

## How it behaves

- **Approved:** the hook prints nothing and goose runs the call.
- **Denied, approved with changes, expired or withdrawn:** the call is blocked with the reason.
- **No key, the service cannot be reached, or Node.js is missing:** the call is blocked. The hook uses `on_failure: "block"`, so a hook that cannot run never lets a call through.
- **Nobody answers in 120 seconds:** the request is withdrawn and the call is blocked. Set `VARIANTGATE_GOOSE_HOOK_WAIT` (at most 130) in goose's environment to change the wait.

Requests are named `goose` in the inbox, grouped by goose session, and use the same action names as the Claude Code hook (`shell.run`, `file.write`, `file.edit`, `mcp.<extension>.<tool>`), so one set of rules covers both.

## What is in this repository

- `plugin.json`: the plugin manifest.
- `hooks/hooks.json`: one `PreToolUse` hook for every tool, with `on_failure: "block"`.
- `hooks/variantgate.mjs`: the open-source `variantgate` command, bundled from [packages/agent](https://github.com/Clensh/variantgate-agent/tree/main/packages/agent) at the commit named on its second line. Nothing is downloaded when the hook runs.

Turn the plugin off by adding `"variantgate"` to `disabledPlugins` in `~/.config/goose/settings.json`, or remove `~/.agents/plugins/variantgate`.

Guide: [variantgate.com/docs/integrations/goose](https://variantgate.com/docs/integrations/goose?utm_source=github&utm_medium=goose-readme). MIT licensed.
