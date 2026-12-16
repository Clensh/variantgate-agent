# Test a Claude Code PreToolUse hook offline

From the root of [variantgate-agent](https://github.com/Clensh/variantgate-agent), run this with Node.js 20 or later.

```sh
node --test examples/claude-hook/replay.test.mjs
```

The example sends synthetic Claude Code events to the [bundled hook](../../integrations/claude-code/hooks/variantgate.mjs). No Claude installation, account, model or package install is needed. A temporary service on 127.0.0.1 answers with scripted decisions. The proposed push and settings change stay in JSON. No command runs and no settings change.

| Case | What to look for |
| --- | --- |
| Approved push | The request names the command and the hook returns `allow`. |
| Refused push | Claude gets `deny` and the reviewer's reason. |
| Workspace paused after approval | The hook returns `deny` even with an approved status. |
| Refused write to .claude/settings.json | The hook requests `file.write` and returns `deny`. |
| No key | Exit code 2 blocks the call. The message names the local runner for login. |

Expect five passing tests. They exercise the hook process directly. To check whether Claude Code has loaded the plugin, [install it and try a real decision](https://variantgate.com/docs/integrations/claude-code?utm_source=github&utm_medium=example&utm_campaign=claude_replay#plugin). Ask Claude to run `pwd` in Bash in an empty directory. Decline the request and verify that the command did not run. Ask again and approve the new request.

## Check the installed copy

If you installed from buildwithclaude or directly from VariantGate, check the project where you use Claude Code. Run this from the public checkout to check that directory. For another project, change into it and substitute the absolute path to the script.

```sh
claude plugin list --json | node examples/claude-hook/check-install.mjs
```

Tested with Claude Code 2.1.348 and buildwithclaude 0.32.1. The script reads the list locally and prints neither paths nor configuration. It never runs the installed code. Keep the list private.

| Result | Next step |
| --- | --- |
| Missing or disabled | Open `/plugin` in the same project and install or enable one copy. |
| Multiple enabled copies | Keep one marketplace install. Check for manual hooks separately. |
| Unreadable or different file | Compare versions first. Use a trusted checkout of the matching release and reinstall if files are missing. |
| One enabled copy | The manifest, hook configuration and runner match the checkout byte for byte. Restart Claude Code and test a refusal. |

Exit status is zero only for a match. This check covers marketplace entries named `variantgate@…`. It cannot verify your key, detect manual hooks, or tell you whether Claude invoked the hook. [Try the live denial check](https://variantgate.com/docs/integrations/claude-code?utm_source=github&utm_medium=example&utm_campaign=claude_install#offline) to verify the whole path.
