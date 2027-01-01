# What happens if a Hermes approval arrives late?

From the repository root, with Python 3.9 or later, run

```sh
python3 -IS examples/hermes-hook/replay.py
```

Look for eight passing tests. No package install, Hermes account, model, or agent key is needed. The replay loads the plugin and Python client from this checkout. It supplies a fake Hermes context and answers HTTP requests in memory. It never runs a shell command or sends an approval request.

In the retry test, follow the three calls to `pwd` in one session.

1. The hook asks for approval. The simulated inbox returns pending, so the hook blocks the call.
2. The same call comes back after a simulated approval. The hook reads the original request and lets the call through once.
3. Another `pwd` needs a fresh decision. That request expires and the hook blocks it.

Changing the command or session also starts a fresh request. The other tests cover denial, a narrower approval, a pause, a missing key and an unreadable decision.

## Try a real decision without installing Hermes

Use the plugin hook from this checkout with a sample tool that only prints
`HERMES_OK`. The script supplies the settings and session that Hermes normally
provides. It uses no model, runs no shell tool and never reads your Hermes
configuration. This checks the inbox round trip. Check your actual Hermes
installation separately below.

From a terminal with Python 3.9 or later, clone the public repo if needed.

```sh
git clone --depth 1 https://github.com/Clensh/variantgate-agent
cd variantgate-agent
python3 -IS examples/hermes-hook/inbox.py --inbox
```

1. [Open a free inbox](https://variantgate.com/login?from=hermes-marker&utm_source=github&utm_medium=example&utm_campaign=hermes_marker).
   Use a workspace without automatic rules. Under **Agents**, make a short-lived
   key scoped to `hermes.demo_marker`. Paste it at the hidden prompt. The
   script ignores environment keys and uses the hosted API.
2. Wait for **First call blocked**. The hook waits just one second here.
   Deny the request from `hermes-marker`, then type `check` in the terminal.
   Expect **Marker blocked** and exit code 1.
3. Run the Python line again. Approve the new request without edits within
   15 minutes. Type `check` to retry the same call in the same session.
   Look for one line reading `HERMES_OK` and exit code 0. Revoke the key.

Each run submits at most one request. An immediate decision skips the
retry prompt. An edit, pause or error blocks the marker. Pressing Enter
without typing `check`, or checking too early, stops the trial and attempts
to withdraw the pending request. If interrupted or disconnected, check
the inbox and deny any request still open.

## Check the installed plugin

[Set up the plugin and a free inbox](https://variantgate.com/docs/integrations/hermes?utm_source=github&utm_medium=example&utm_campaign=hermes_replay#setup). Restart Hermes, ask it to run just `pwd` in the terminal and deny the request. Check that the tool was blocked. Ask again and approve the new request. Hermes still applies its own checks.

To try the late answer, wait for the plugin to report that it is still waiting (normally after 25 seconds). Approve in the inbox before the request expires, then ask for the identical call in the same running session. Restarting the plugin loses its record of pending calls.
