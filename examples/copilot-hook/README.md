# Test a GitHub Copilot CLI preToolUse hook offline

## Try a decision before installing Copilot

Run this from the checkout with Node.js 20 or later. No package install or model needed.

```sh
node examples/copilot-hook/trial.mjs
```

A local reviewer declines a sample shell call. This first run ignores your saved key and sends nothing to your workspace. Neither mode runs the command.

To try your [own inbox](https://variantgate.com/docs/integrations/copilot-cli?utm_source=github&utm_medium=example&utm_campaign=copilot_trial#inbox-trial), sign in once. Skip the first line if you already have the right key configured. Login opens a browser and saves an agent key on this computer.

```sh
node hooks/variantgate.mjs login
node examples/copilot-hook/trial.mjs --inbox
```

Each `--inbox` run asks for one real `shell.run` decision about `echo variantgate-copilot-trial`. Check the workspace before sending. Rules and notifications apply. You have up to two minutes to answer each request. Deny the first call, then repeat the last line and approve. Look in History for the actual decisions. A block can also mean the service was unreachable. An empty hook response leaves Copilot’s own checks in place. The trial never starts Copilot or installs a plugin.

## Run the offline tests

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

A scripted local model asks the real CLI to run `touch marker.txt`. Each test gives Copilot a temporary home and project and allows only `touch` as a shell command. The last test also adds an explicit deny rule. The tests use no real credentials.

| Setup | File created | Evidence |
| --- | --- | --- |
| No plugin | Yes | Copilot can run the command in this environment. |
| Plugin without a key | No | The model receives the missing-key refusal. |
| Reviewer approves | Yes | The plugin asked about the exact command and Copilot ran it. |
| Reviewer declines | No | The model receives the reviewer's “Keep it local” note. |
| Approved request in a paused workspace | No | The model receives a pause message. |
| Reviewer approves, Copilot denies | No | The tool result names Copilot’s `shell(touch)` rule. |

Expect six passing tests. On macOS with Copilot CLI 1.0.127 every process exited 0. Check the file and tool result to see what ran. The last four tests each require exactly one request to a simulated reviewer on the loopback interface. If the approval case fails, a missing file in the other cases proves little.

The tests load this checkout with `--plugin-dir`. In your usual profile, run `copilot plugin list` and look for `variantgate@variantgate` after installing.

To try a real decision, follow the [Copilot CLI setup guide](https://variantgate.com/docs/integrations/copilot-cli?utm_source=github&utm_medium=example&utm_campaign=copilot_decisions#plugin). Start in a scratch directory with a harmless command such as `pwd`. Decline it first and check the inbox history before trying an approval.
