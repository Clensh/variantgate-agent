# VariantGate approvals for Claude Code

A Claude Code plugin that asks a person before Claude runs a shell command. The person approves or denies it from the VariantGate inbox, a phone notification, Slack, Teams, Telegram or email, and standing rules answer the routine commands. Every decision is recorded.

## Install

You need a VariantGate workspace (free for 100 requests a month, at [variantgate.com](https://variantgate.com/login)). Install the plugin, then give it an agent key from the Agents page with `/plugin configure variantgate@variantgate`, or set `VARIANTGATE_KEY`:

```sh
claude plugin marketplace add Clensh/variantgate-agent
claude plugin install variantgate@variantgate
```

Without a key, the first blocked command tells you how to sign in from the terminal with the plugin's own runner, which saves a key on this computer.

## What it does

- A `PreToolUse` hook for `Bash` runs the open-source `variantgate` command from [`packages/agent`](https://github.com/Clensh/variantgate-agent/tree/main/packages/agent), bundled into one file at `hooks/variantgate.mjs` with `node`. Nothing is downloaded when the hook runs: it runs the code of the commit you installed. The file is plain JavaScript built from `packages/agent/src` in the same commit by [`scripts/build-hook-runner.mjs`](https://github.com/Clensh/variantgate-agent/blob/main/scripts/build-hook-runner.mjs); its second line names the package version. It needs Node.js 20 or later. It sends the command and its folder to the approvals API at `api.variantgate.com` and waits up to two minutes for an answer (`VARIANTGATE_HOOK_WAIT` changes that).
- A second `PreToolUse` hook for `Write`, `Edit` and `MultiEdit` guards Claude Code's own settings. A short bash check looks for `settings`, `claude.json` or `plugins` in the call and otherwise exits at once, without starting `node`. If one of those appears, the same command checks the real path, symlinks included. It asks a person only for `settings.json` or `settings.local.json` in a `.claude` folder or the config folder, `~/.claude.json`, `managed-settings.json` or a file in the plugins folder. Without this, an agent under `--dangerously-skip-permissions` could switch the shell hook off with one Write (tested on Claude Code 2.1.341).
- A yes lets the command run. A no, or no answer in time, blocks it and tells Claude why. Without a key every command is blocked, with a message that says how to add one.
- If the approvals service cannot be reached or refuses the key, Claude Code shows its own permission prompt for that command instead. Under `--dangerously-skip-permissions`, which has no prompt and would run it, the command is blocked.
- The approvals MCP server (`request_approval`, `check_approval`) and two skills: `asking-for-approval`, for asking before sending, paying or deleting through other tools, and `adding-approvals-to-code`, for putting approval checks in an agent you are building.

If you also added the hook to your settings with `variantgate setup claude-code`, remove that entry: with both, every command is asked about twice.

Guide: [variantgate.com/docs/integrations/claude-code](https://variantgate.com/docs/integrations/claude-code). License: MIT.
