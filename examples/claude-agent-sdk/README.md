# What reaches a Claude Agent SDK tool after an edit?

A support agent proposes a €49 refund for order 1182. You lower it to €20.
Does the tool receive €49 or €20? Run three decisions against the Python SDK
and read the amount from the tool itself. It only prints a preview.

## Try it locally

From a checkout of [variantgate-agent](https://github.com/Clensh/variantgate-agent),
use Python 3.12 in a fresh virtual environment. On macOS or Linux run

```sh
cd examples/claude-agent-sdk
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python trial.py
```

After installation this runs offline. No Claude account, model key or
VariantGate account is needed. You should see

```text
Denied Stopped
Lowered Order 1182 · €20.00
Approved Order 1182 · €49.00
```

Run `python -m unittest -v` to check the arguments the MCP tool received.
Try changing `20.00` in the last loop in [trial.py](trial.py) to `50.00`.
The middle line should now say `Lowered Stopped`. The callback only accepts
a positive reduction, and rejects a different order or a rewritten summary.

## Decide from your phone

1. [Open VariantGate](https://variantgate.com/login?from=claude-sdk-trial)
   and create a temporary agent key under **Agents**. Use a workspace
   without matching automatic rules if you want to decide by hand.
2. Run `python trial.py --inbox` in your terminal. Paste the key at the
   hidden prompt. Each run sends one real `demo.refund.preview` request
   to VariantGate and leaves a record in that workspace.
3. In the inbox, lower the amount to €20 and approve within three minutes.
   Leave the wording alone. Look for `Order 1182 · €20.00` in the terminal.
   Run it again and deny the request to see `Stopped`. Revoke the test key
   under **Agents** when finished.

## What this checks

[ScriptedTurn](scripted.py) replaces the CLI and model. It sends a
`can_use_tool` request through `ClaudeSDKClient` and dispatches the returned
`updatedInput` to an in-process MCP server only on approval. The SDK runs
the permission callback and the tool. A denial leaves the tool call list empty.

The script always asks. A real Claude Code session may already have permission
to call a tool. Check your allow rules before relying on a callback.
The [full integration guide](https://variantgate.com/docs/integrations/claude-agent-sdk?utm_source=github&utm_medium=example&utm_campaign=claude_sdk_trial#python)
covers Claude configuration and outcome reporting for a real agent.
