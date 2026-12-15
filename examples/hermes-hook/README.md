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

## Try it with a person

[Set up the plugin and a free inbox](https://variantgate.com/docs/integrations/hermes?utm_source=github&utm_medium=example&utm_campaign=hermes_replay#setup). Restart Hermes, ask it to run just `pwd` in the terminal and deny the request. Check that the tool was blocked. Ask again and approve the new request. Hermes still applies its own checks.

To try the late answer, wait for the plugin to report that it is still waiting (normally after 25 seconds). Approve in the inbox before the request expires, then ask for the identical call in the same running session. Restarting the plugin loses its record of pending calls.
