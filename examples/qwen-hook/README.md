# Did Qwen Code run the command?

Qwen Code exited with status 0 in all five runs below. Only two created a file.
The scripted model always asks for `touch marker.txt` once and then says “Done”.
Check the tool result and the file to see what happened.

## Run the five checks

Use a trusted checkout of [variantgate-agent](https://github.com/Clensh/variantgate-agent)
with Node.js, `qwen` and `touch` on PATH. We tested on macOS with Node.js 24.16,
Qwen Code 0.32.0 and VariantGate 0.33.0. No account or model key needed.

```sh
git clone --depth 1 https://github.com/Clensh/variantgate-agent.git
cd variantgate-agent
node --test examples/qwen-hook/cli.test.mjs
```

| Case under `--yolo` | `tool_result.is_error` | marker.txt |
| --- | --- | --- |
| No hook | false | Present |
| Hook without a key | true | Absent |
| Reviewer denies | true | Absent |
| Approved request in a paused workspace | true | Absent |
| Reviewer approves in an active workspace | false | Present |

Expect five passing tests. If the first one fails, check whether Qwen can run
a shell command in a fresh directory. If any refusal creates a file, stop
and check your CLI version before relying on the hook.

[The probe](probe.mjs) starts a separate CLI process with a temporary home and
project for each case. It matches the tool call ID to its result and checks the
file before removing the project. The model and reviewer run on loopback.
The CLI loads the [release hook definition](../../integrations/qwen-code/qwen-extension.json)
and [bundled runner](../../hooks/variantgate.mjs) in a minimal extension.
It leaves out MCP and account settings. This checks the checkout. It cannot
tell whether your usual project has the extension enabled.

## Try a real denial

Follow the [Qwen extension setup](https://variantgate.com/docs/integrations/qwen-code?utm_source=github&utm_medium=example&utm_campaign=qwen_marker#extension)
in a workspace without automatic rules. Use a fresh empty directory and a
configured Qwen model. Ask it to run only `touch marker.txt` once. Deny
the matching shell request in your inbox. Check that the file is absent.
Repeat and approve within 30 seconds. Check that the file exists.
Each request counts toward your workspace limit and your model provider
may charge for these turns.
