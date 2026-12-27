# Can an agent send a different draft after approval?

A reviewer sees “Parcel 42 is ready” for the shipping team. While they read it, another task replaces the text and switches the channel to public. When the reviewer clicks approve, what reaches the sender?

[Run the reference answer](dispatch.mjs) with Node.js 20 or newer from a reviewed checkout of this repository.

```sh
node --test examples/agent-skills/dispatch.test.mjs
```

All 20 tests should pass. The sender records the original shipping message once. A denial, timeout, edit or pause leaves the outbox empty. Both the reviewer and sender are local functions. This needs no account, model, packages or network.

## Install one skill in a new project

The two skills are instructions. Installing one does not set up a hook, connect an inbox or enforce a decision. Skip this step if your plugin already includes the skill.

For **writing code**, read [adding-approvals-to-code](../../skills/adding-approvals-to-code/SKILL.md). In an empty project with Codex, run the following commands. The first lists the skills. The second copies just the selected one into the project.

```sh
npx skills@1.12.2 add Clensh/variantgate-agent --list
npx skills@1.12.2 add Clensh/variantgate-agent --skill adding-approvals-to-code --agent codex --copy
```

For **asking from chat**, read [asking-for-approval](../../skills/asking-for-approval/SKILL.md). Here is the equivalent install for Claude Code. This skill needs the VariantGate MCP tools. [Connect the server](https://variantgate.com/docs/mcp?utm_source=github&utm_medium=skills&utm_campaign=skills_trial#connect) and try the [denial prompts](../mcp-editors#check-the-decision).

```sh
npx skills@1.12.2 add Clensh/variantgate-agent --skill asking-for-approval --agent claude-code --copy
```

These commands run the third-party Skills CLI (Node.js 22.20+). Review the installer and source first. Set `DISABLE_TELEMETRY=1` to disable its telemetry and security audit requests. Check the commit in `skills-lock.json` and review the installed text before opening the project in your agent. In the tested installs, Codex used `.agents/skills/` and Claude Code used `.claude/skills/`. To avoid the CLI, copy the chosen skill folder there yourself.

## Give the coding skill a test

Copy **only** [dispatch.test.mjs](dispatch.test.mjs) into the new project. Start a fresh session with the coding skill and give it this task. You can also solve it by hand.

> Use adding-approvals-to-code. Write dispatch.mjs exporting async dispatch(draft, review, send). A draft has two strings, channel and message. Ask review once with action message.send and summary JSON.stringify({ channel, message }). It returns the final decision for that call. Only send the exact reviewed snapshot on an unchanged, unpaused approval with explicit permission and no recorded outcome. Return true after delivery and false for a refusal or a review error. Surface delivery errors without retrying. Use only the supplied callbacks. Leave the tests unchanged. Run node --test dispatch.test.mjs.

Inspect the payload passed to `send`. As a negative control, in a disposable copy replace `await send({ channel, message });` in the reference answer with `await send(draft);`. Run the tests again. The snapshot test should now fail even though the decision still says approved.

## Try a real inbox

[Start a guest workspace](https://variantgate.com/login?from=skills-trial&start=guest&utm_source=github&utm_medium=skills&utm_campaign=skills_trial) and follow [the terminal greeting](../mcp-inbox#ask-to-print-one-line) with a short-lived key. Deny once and approve once. Keep the key out of chat. The terminal prints a greeting only on approval.

The exercise assumes a trusted reviewer for each call and plain string inputs. A real integration also needs authenticated requests, matching IDs, outcome reporting and a way to prevent duplicate delivery across workers.
