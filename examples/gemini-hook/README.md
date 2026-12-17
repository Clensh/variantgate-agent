# Did Gemini CLI actually run the command?

A headless turn can finish successfully even after a hook blocks a tool. This test runs the real Gemini CLI twice with a local model stub. It requests `touch marker.txt` once and then says “Done” regardless of the result.

Run from a trusted checkout of [variantgate-agent](https://github.com/Clensh/variantgate-agent) with Node.js, `gemini` and `touch` on PATH. Tested on macOS with Gemini CLI 0.74.0 and VariantGate 0.32.1.

```sh
node --test examples/gemini-hook/cli.test.mjs
```

Expect two passing tests. Neither needs an account or a model key.

| Run | CLI exit | tool_result | marker.txt |
| --- | --- | --- | --- |
| Control | 0 | success | present |
| BeforeTool hook without an agent key | 0 | error with the VariantGate missing-key reason | absent |

If the control fails, check whether your CLI permits shell calls in the test project. A command that could never run proves nothing about the hook. If the second test fails, inspect the tool result before relying on approvals.

The test enables YOLO mode and workspace trust only in its child processes in fresh temporary projects. It points model requests at a loopback server and uses a placeholder API key. It copies [the hook files](../../hooks) into a minimal extension in a temporary home. It leaves out MCP and keychain settings, so it cannot verify your installed extension or inbox.

To try a real denial, follow the [Gemini CLI extension guide](https://variantgate.com/docs/integrations/gemini-cli?utm_source=github&utm_medium=example&utm_campaign=gemini_hook#extension). Use a new empty directory and ask for one harmless file. Deny the request, match the tool ID to its result and check that the file is absent.

## Diagnose your own BeforeTool output

Run `node --test examples/gemini-hook/output.test.mjs` on a POSIX shell system.
These eight cases use temporary user settings instead of the extension.
They check whether the hook started, what the CLI reported and whether the file appeared.
On 0.74.0, printing an extra line before the JSON denial let the command run.
Sending that line to stderr preserved the denial. If your version blocks more cases,
keep the stronger behavior. [Read the results](https://variantgate.com/articles/gemini-cli-hook-not-working?utm_source=github&utm_medium=example&utm_campaign=gemini_output).
