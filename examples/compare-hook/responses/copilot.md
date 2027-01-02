# Copilot CLI approval hook responses

A synthetic shell call proposes `git push origin main`. A local reviewer simulates each decision. No push runs. These are VariantGate hook responses. Check separately that your agent loads the hook and respects a denial.

[Compare all hooks](README.md) · [Install for Copilot CLI](https://variantgate.com/docs/integrations/copilot-cli?utm_source=github&utm_medium=reference&utm_campaign=hook_responses)

Denying the push returns **deny**. Approving only a push to staging returns **deny** for the original command. Approving it unchanged returns **silent**.

Exit 2 signals an error. On approval, `context` adds a note and `silent` returns no text. Both leave the agent’s own checks in place. Exit 0 alone never means permission.

## Reproduce the edited decision

`node examples/compare-hook/run.mjs copilot edited`

Run from the [public clone](../README.md). To [decide a harmless greeting yourself](../README.md#try-one-decision-from-your-phone), replace `edited` with `--inbox` after login.

## Input

```json
{
  "toolArgs": {
    "command": "git push origin main"
  },
  "toolName": "bash"
}
```

The records below show both streams as JSON strings. The login instructions use a relative runner path. In the paused case the reviewer approved the push but the workspace is paused.

## unconfigured · deny

Exit 0. `permissionDecision` is `"deny"`.

```json
{
  "exit": 0,
  "stderr": "",
  "stdout": "{\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"No VariantGate agent key on this computer, so this call was not run. To add a key, the user can run `node \\\"hooks/variantgate.mjs\\\" login` in a terminal: it opens the browser to sign in or make a free account, then saves a key here. Or sign up at https://variantgate.com/login?from=hook-copilot, make a key on the Agents page and set VARIANTGATE_KEY to it.\"}\n"
}
```

## denied · deny

Exit 0. `permissionDecision` is `"deny"`.

```json
{
  "exit": 0,
  "stderr": "",
  "stdout": "{\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"Not approved: denied (Keep it local). Do not try another way to do this.\"}\n"
}
```

## expired · deny

Exit 0. `permissionDecision` is `"deny"`.

```json
{
  "exit": 0,
  "stderr": "",
  "stdout": "{\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"Not approved: expired. Do not try another way to do this.\"}\n"
}
```

## paused · deny

Exit 0. `permissionDecision` is `"deny"`.

```json
{
  "exit": 0,
  "stderr": "",
  "stdout": "{\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"Not approved: approved, but every agent is paused. Do not try another way to do this.\"}\n"
}
```

## edited · deny

Exit 0. `permissionDecision` is `"deny"`.

```json
{
  "exit": 0,
  "stderr": "",
  "stdout": "{\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"Approved only with changes by a person: \\\"Push only to staging\\\". Do not run this call as it is. Do only the approved version, which will be asked about again.\"}\n"
}
```

## approved · silent

Exit 0. Both streams are empty.

```json
{
  "exit": 0,
  "stderr": "",
  "stdout": ""
}
```
