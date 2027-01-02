# What does an approval hook actually print?

[Browse the recorded inputs and outputs for all 14 agents](https://github.com/Clensh/variantgate-agent/tree/main/examples/compare-hook/responses). No installation needed.

A reviewer changes “push to main” to “push only to staging”. What does your agent see? Compare 14 shell events using the same bundled VariantGate runner. You need Git and Node.js 20+. The comparison runs offline without a model, account or agent installation.

```sh
git clone --depth 1 https://github.com/Clensh/variantgate-agent.git
cd variantgate-agent
node examples/compare-hook/run.mjs
```

The proposed `git push origin main` is text in a fixture. Each hook runs in a fresh process with a loopback reviewer or an empty configuration directory. The script never runs Git. Only the optional `--inbox` step below contacts your configured VariantGate service.

| Client | No key | Refusal | Original approved |
| --- | --- | --- | --- |
| Claude Code, Gemini CLI, Cursor, Qwen Code | Exit 2 | Deny | Allow |
| Amp, Kilo CLI, OpenCode, Pi | Deny | Deny | Allow |
| Codex | Exit 2 | Deny | Context only |
| Copilot CLI | Deny | Deny | No output |
| Crush, Factory Droid | Exit 2 | Deny | No output |
| goose | Exit 2 | Block | No output |
| Cline | Cancel | Cancel | Continue |

The four refusal columns cover a denial, an expired request, an approval suspended by a workspace pause and an approval with edits. In the edited case, the hook refuses the original push. Neither version runs.

## Inspect one exchange

```sh
node examples/compare-hook/run.mjs goose expired
node examples/compare-hook/run.mjs codex edited
node examples/compare-hook/run.mjs codex approved
node examples/compare-hook/run.mjs copilot approved
node --test examples/compare-hook/replay.test.mjs
```

Use the client and scenario names printed by the table. Read the exit code and both output streams. Codex receives the reviewer's decision in `additionalContext` on approval. Copilot gets an empty string so its own tool rules still apply. The tests check every cell against the bundled runner.

## Try one decision from your phone

Use a test workspace without matching automatic rules. Sign in once, then run one example. Replace `goose` with any client name from the table.

```sh
node hooks/variantgate.mjs login
node examples/compare-hook/run.mjs goose --inbox
```

Open [the inbox](https://variantgate.com/inbox?utm_source=github&utm_medium=example&utm_campaign=hook_compare) on your phone. Deny the `shell.run` request for `echo variantgate-hook-comparison`. Look for `Hook output: block` in the terminal. Run the same example again and approve the original to see `silent`. Each invocation asks about one fixed greeting. No command runs, even on approval.

The example reports the hook response and hides reviewer notes. A successful diagnostic can report a denial. Never use its exit code as permission to act. If nothing arrives, check the selected workspace, credentials and rules.

## Check the installed agent

This tests the runner. Your agent still needs to load its hook, match the tool name and enforce the response. [Choose your agent and install its hook](https://variantgate.com/articles/coding-agent-hooks-that-fail-open?utm_source=github&utm_medium=example&utm_campaign=hook_compare#approvals). In an empty project ask it to run `echo approval-check`. Deny the request in your inbox. Check the tool history for a refusal and confirm the command never ran.
