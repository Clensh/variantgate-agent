# What does an approval hook actually print?

A reviewer changes “push to main” to “push only to staging”. Should the original push run? Try this with the bundled VariantGate runner and seven different shell events. You need Node.js 20+ and Git. No agent, model, package install or account is required.

```sh
git clone --depth 1 https://github.com/Clensh/variantgate-agent.git
cd variantgate-agent
node examples/compare-hook/run.mjs
```

The proposed `git push origin main` is a string in a fixture. The script starts a local reviewer on loopback and passes each event to a fresh hook process. The hook gets a dummy key or an empty configuration directory. It never runs Git or sends a request to VariantGate.

| Client | No key | Reviewer says no, pauses the workspace or approves an edit | Approves the original |
| --- | --- | --- | --- |
| Claude Code, Gemini CLI, Cursor, Qwen Code | Exit 2 | Deny | Allow |
| Codex | Exit 2 | Deny | Context only |
| Copilot CLI | Deny | Deny | No output |
| Cline | Cancel | Cancel | Continue |

The paused case uses a previously approved request with permission suspended. In the edited case, the approval covers a different action. The hook refuses the original and executes neither version.

## Inspect one exchange

```sh
node examples/compare-hook/run.mjs codex edited
node examples/compare-hook/run.mjs codex approved
node examples/compare-hook/run.mjs copilot approved
node --test examples/compare-hook/replay.test.mjs
```

Read the exit code and both output streams. Codex receives the reviewer's decision in `additionalContext` on approval. Copilot gets an empty string so its own tool rules still apply. The test suite checks every cell against the bundled runner.

Use the client and scenario names printed by the table. The fixtures test what the hook emits. They cannot tell whether your agent trusts the hook, matches the tool name or enforces a timeout.

## Try one real denial

[Choose your agent and install its hook](https://variantgate.com/articles/coding-agent-hooks-that-fail-open?utm_source=github&utm_medium=example&utm_campaign=hook_compare#approvals). In an empty project ask it to run `echo approval-check`. Deny the request in your inbox. Check the tool history for a refusal and confirm the command never ran. If the inbox stays empty, check the hook installation before relying on it.
