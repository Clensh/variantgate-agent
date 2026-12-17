# Does the Codex plugin stop a command?

An installed plugin can show up as enabled while Codex still runs commands
without asking. This check uses the real Codex CLI, the marketplace in this
checkout and the bundled VariantGate hook. A scripted model always asks for
`touch marker.txt`. A second local endpoint supplies sample inbox decisions.
No model subscription, agent key or VariantGate account is needed.

From a **reviewed public checkout** on macOS with Codex CLI, Node.js and
Python 3 on PATH, run the following command. Tested with Codex 0.178.0.

```sh
python3 -IS examples/codex-hook/check.py
```

Read [the check](check.py) and [the hook](../../integrations/codex/hooks/hooks.json)
first. Each case creates a new temporary home and project, starts Codex in its workspace sandbox and uses either the local plugin or the setup output. The six trusted
cases use Codex's automation flag to run the checkout's hook without an
interactive trust prompt for that invocation. Keep that flag out of your own
setup. The test passes no saved credentials to Codex and removes the scratch
directories on exit.

| Case | Marker created? | Requests to the local decision endpoint |
| --- | --- | --- |
| Installed, hook still untrusted | Yes | 0 |
| Trusted, no key | No | 0 |
| Denied | No | 1 |
| Approved | Yes | 1 |
| Approved but workspace paused | No | 1 |
| Setup, missing program, failure policy removed | Yes | 0 |
| Setup, missing program, generated policy | No | 0 |

All seven tests should pass. The first is a control. If even that command
cannot run, check that `touch` is on PATH and that Codex can write in the
temporary project. The refusals also check what Codex reported to the model.
A missing file on its own could just mean a broken command.

## Reproduce a startup failure

Run just the two setup cases with `python3 -IS examples/codex-hook/check.py SetupCheck`.
The bundled CLI prints the TOML it would install. The test replaces the
command with a nonexistent program in a temporary project. No package is
downloaded. Removing only `onFailure = "block"` lets the shell command run
on Codex 0.178.0. Version 0.32.2 includes the setting on new installations.
If you already use setup, check the existing command in
`[[hooks.PreToolUse.hooks]]` and review any edits under `/hooks`.

## Check your real workspace

The temporary tests cannot tell whether your usual profile trusts the hook.
[Install the plugin and sign in](https://variantgate.com/docs/integrations/codex?utm_source=github&utm_medium=example&utm_campaign=codex_marker#plugin).
Review the hook under `/hooks`. In an empty scratch folder, ask Codex to run
`touch vg-denied.txt` once. Deny it in the inbox and check the folder yourself.
Then try `touch vg-approved.txt` and approve it. Only the second file should
exist. If no request arrives, check hook trust, the key and any matching
workspace rules before relying on the setup.
