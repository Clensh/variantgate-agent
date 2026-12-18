# Which OpenCode calls need approval?

Run this from a terminal with Git and Node.js 20 or newer on macOS or Linux.

```sh
git clone --depth 1 https://github.com/Clensh/variantgate-agent.git
cd variantgate-agent
node --test examples/opencode-hook/replay.test.mjs
```

Look for five passing tests. After cloning, you can disconnect from the internet. No npm install, model, OpenCode installation or account is needed.

| Proposed call | What to look for |
| --- | --- |
| Read a fictional `/demo/.env` | The plugin lets the call through. Keep [OpenCode read rules](https://variantgate.com/articles/stop-opencode-reading-env-files?utm_source=github&utm_medium=example&utm_campaign=opencode_replay) in place. |
| Run `echo hello` without a key | The hook refuses before asking anyone. |
| Run the same command with a reviewer | The reviewer receives `shell.run`. The plugin throws with the reviewer's “Keep it local” note. |
| Write a draft after the workspace was paused | A previous approval no longer lets the write through. |
| Approve a refund from the fictional shop MCP server | The reviewer receives `mcp.shop.refund`. The plugin freezes the arguments, including the nested order, so a later plugin cannot change its ID in place. |

## What runs

The test runs the bundled CLI's setup in a temporary home. It points the generated plugin's hook command at the local bundle instead of npx. [The probe](probe.mjs) stands in for OpenCode and calls the plugin's `tool.execute.before` handler. A [loopback server](../hook-replay.mjs) plays the reviewer. No proposed tool runs, no actual .env file is opened, and the test removes its temporary home.

This checks the plugin's decisions. It cannot tell whether your OpenCode installation loaded the plugin. To check that, [set up the plugin and deny a harmless command](https://variantgate.com/docs/integrations/opencode?utm_source=github&utm_medium=example&utm_campaign=opencode_replay#step-1) in your own inbox. If no request appears, stop and check the installation before giving the agent real work.
