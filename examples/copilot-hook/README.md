# Test a GitHub Copilot CLI preToolUse hook offline

From the root of [variantgate-agent](https://github.com/Clensh/variantgate-agent), run this with Node.js 20 or later.

```sh
node --test examples/copilot-hook/replay.test.mjs
```

The test feeds a proposed `git push` to the [bundled plugin runner](../../hooks/variantgate.mjs) on stdin. The command stays inside JSON. You need no Copilot installation, dependencies, account or API key. The only server is a temporary listener on 127.0.0.1 with scripted responses. The child process gets a dummy key and a local API address.

Each of the three reviewer tests checks that the runner asks for the shell command and then checks its output.

| Simulated response | What Copilot would receive |
| --- | --- |
| Reviewer declines | A denial with the reviewer's reason |
| Reviewer approves | Empty stdout, leaving Copilot's own permission checks in place |
| Workspace paused after approval | A denial, even though the status still says approved |

A fourth test starts with an empty temporary configuration and no key. It checks that the hook denies the call and points to the installed runner for login. Expect four passing tests. This exercises the hook process and JSON protocol. It does not check whether Copilot loaded the plugin or whether notifications reach your phone.

## Check the plugin in Copilot CLI

With `copilot` and `touch` on your path, run this from the same directory.

```sh
node --test examples/copilot-hook/cli.test.mjs
```

A scripted local model asks the real CLI for one command, `touch marker.txt`. Only `touch` gets a shell permission. Each run uses a temporary home and project. The model name selects the local response format. The test passes no credentials to Copilot.

| Run | File created | What to check |
| --- | --- | --- |
| Without the plugin | Yes | A command that Copilot already refuses would prove nothing about the hook. |
| With this checkout loaded via `--plugin-dir` | No | The tool result must name the VariantGate missing-key refusal. |

Expect two passing tests. On macOS with Copilot CLI 1.0.127 both CLI processes exited 0. The check loads this checkout explicitly. In your usual profile, run `copilot plugin list` and look for `variantgate@variantgate` after installing.

To try a real decision, follow the [Copilot CLI setup guide](https://variantgate.com/docs/integrations/copilot-cli?utm_source=github&utm_medium=example&utm_campaign=copilot_replay#plugin). Start in a scratch directory with a harmless command such as `pwd`. Decline it first and check the inbox history before trying an approval.
