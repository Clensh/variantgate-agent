# VariantGate agent tools

[![VariantGate on Glama](https://glama.ai/mcp/connectors/com.variantgate/approvals/badges/score.svg)](https://glama.ai/mcp/connectors/com.variantgate/approvals)

**Ask a person before your AI agent acts.** Hooks, plugins and middleware that send an agent's shell commands and tool calls to a person (phone notification, Slack, Teams, Telegram, email or the web inbox) and let the call run only after an explicit yes. For Claude Code, Codex, Gemini CLI, Copilot CLI, Qwen Code, Cursor, Hermes Agent, OpenClaw, goose, GitHub Actions, LangChain, Pydantic AI, Dify, Open WebUI and any MCP client. MIT licensed.

![One real run: an agent's terminal runs variantgate run for git push and waits, the request appears in the VariantGate inbox on a phone-sized screen, Approve is tapped, and the push runs.](https://variantgate.com/demo/approval-loop-wide.webp)

*One real run, recorded on a local copy of VariantGate with a demo workspace. The tap mark is drawn in.*

Why not just the agent's own permission prompt? That prompt only works while you sit at the terminal, and once you turn it off (`--yolo`, `--dangerously-skip-permissions`, allow-all) nothing asks at all. With VariantGate the question reaches you wherever you are, rules a workspace owner writes answer the routine cases, one inbox covers every agent, and each decision is recorded with who made it.

## Install

**Moving from HumanLayer** · [Download the Python migration trial](examples/humanlayer#try-it-with-one-download). Find approval decorators in local files and check five sample decisions offline. Run `python3 -IS migration.pyz --inbox` to decide on a fixed draft from your phone. No mail is sent.

[Inspect 84 hook responses](examples/compare-hook/responses) without installing anything. See why Cline can exit successfully and still cancel a push. [Replay the comparison or decide from your phone](examples/compare-hook) with Node.js 20+.

**Node.js** · [Install the SDK and CLI from GitHub](https://github.com/Clensh/variantgate-node#install) with the npm 12 archive or, where Git dependencies are enabled, `npm install github:Clensh/variantgate-node#v0.33.0`. Run `npx variantgate login`, then `npx variantgate demo` to decide from your phone.

**Claude Desktop** · [Download the desktop extension](https://github.com/Clensh/variantgate-desktop#install) and ask for approval in chat without editing JSON. [Try the bundled extension offline with one file](examples/mcp-inbox#test-the-desktop-download) or try a terminal approval without a model. Other tools still run independently.

**Git pre-push** · [Try a denial and an approval](examples/git-hook) with two temporary local remotes. Check which commit Git received, then use the hook with Git or Husky to review a GitHub branch update from your phone.

**GitHub Actions** · [Decide from your phone without a runner](https://github.com/Clensh/variantgate-approval#try-a-phone-approval-without-github-minutes). Check that a denial stops a local greeting before adding a repository secret.

**GitHub CLI** · [Try a push between preview and approval](https://github.com/Clensh/gh-variantgate#try-it-without-a-pull-request) with `gh extension install Clensh/gh-variantgate` and `gh variantgate trial`. No open PR or runner needed. Then use `gh variantgate preview` on your PR branch.

**Homebrew** · [Install the CLI](https://github.com/Clensh/homebrew-variantgate#install) with `brew install clensh/variantgate/variantgate`. Run `variantgate login`, then `variantgate demo` to approve a greeting. No clone required.

**Claude Agent SDK for Python** · [Require approval inside an SDK tool](packages/claude-agent-sdk) with `uvx variantgate-claude-agent-sdk@0.1.0`.

**Editing arguments** · [Lower a €49 refund to €20](examples/claude-agent-sdk) and check what the MCP tool receives. Try three decisions offline, then answer one from your phone. No model key or payment provider needed.

**n8n** · [Import a sample invoice workflow](examples/n8n). Deny the first preview, approve the second and see which branch runs. No email or payment is sent.

**Agent skills** · [Install one skill in Codex or Claude Code](examples/agent-skills) without a plugin. Try 20 offline tests, including a draft that changes while a reviewer reads it. No account needed for the tests.

**Agno** · [Review a paused tool call](packages/agno) with `uvx variantgate-agno@0.1.0`. Resume a scripted agent after an inbox refusal and check the archive. No model needed.

**FastMCP servers** · [Require approval before a tool runs](packages/fastmcp). [Run a ticket server in your editor](examples/fastmcp-ticket) and read back the ticket after a denial. One Python file, no model needed for the terminal check.

**MCP over stdio** · [Connect a local client](packages/mcp) with Python. List tools without an account with `uvx variantgate-mcp@0.2.0 --check`. Swap `--check` for `--inbox` to deny, approve or withdraw a greeting before configuring a chat app.

**MCP** · [See which calls reach a database tool](examples/mcp-proxy) through the stdio proxy. Try four decisions offline with Node.js, then deny a query from your inbox. No SQL runs.

[Add VariantGate to VS Code or Cursor](examples/mcp-editors) and test a denial in chat.

[Check the live server with one Python file](examples/mcp-inbox). List the four tools without an account, then try a denial and an approval from your inbox. No model or package install required.

**Cline CLI** · [Compare a direct read with a shell command](examples/cline-hook). Try six cases offline, then deny a simulated command in your real inbox.

**OpenAI Agents SDK for Python** · [Approve one of two shipping labels](packages/openai-agents) with `uvx variantgate-openai-agents@0.1.0`. Run the scripted agent offline or answer from your inbox.

[Resume one shipment twice in Colab](https://colab.research.google.com/github/Clensh/variantgate-agent/blob/main/examples/openai-resume/replay.ipynb) with a scripted model, or [answer a real request from your phone](examples/openai-resume#answer-in-variantgate). No OpenAI key is needed.

**Go** · [Review two draft announcements](https://github.com/Clensh/variantgate-go#review-two-drafts-in-go) with `go run github.com/Clensh/variantgate-go/cmd/drafts@v0.2.0`. Practice offline, then use `--inbox` to decide separately from your phone. Nothing is published.

**Python** · [Review two code changes](packages/python#review-two-code-changes) with `uvx variantgate@0.10.0 demo diff`. Refuse a jump to 100 retries and approve a longer timeout. Try it offline after installation or add `--inbox` to decide from your phone. Both edits stay in memory.

**Copilot CLI** users can [sign in with the installed plugin](#github-copilot-cli) and skip the clone. For other plugins, run the bundled command with Node.js 20+ from a checkout you trust. If you already have this repository, skip the first two lines. Login opens the browser, makes a workspace (free for 100 requests a month, no card; you can start without an email) and keeps an agent key on this computer:

```sh
git clone --depth 1 https://github.com/Clensh/variantgate-agent.git
cd variantgate-agent
node hooks/variantgate.mjs login
```

Try one real request before installing a hook. Run the command below and deny it in your inbox. It exits with code 1. Run it again and approve within two minutes to see `Hello from VariantGate!` and a successful outcome. Each run uses one request. No model or shell command runs.

```sh
node hooks/variantgate.mjs demo
```

[Use the same check without cloning](https://variantgate.com/docs/sdk?utm_source=github&utm_medium=readme&utm_campaign=node_demo#node-demo).

Then choose your agent. The relative paths below assume you are in the repository root.

```sh
# Claude Code
claude plugin marketplace add Clensh/variantgate-agent && claude plugin install variantgate@variantgate
# Codex (then trust the hook under /hooks)
codex plugin marketplace add Clensh/variantgate-agent && codex plugin add variantgate@variantgate
# Gemini CLI
gemini extensions install https://github.com/Clensh/variantgate-agent
# Qwen Code
qwen extensions install Clensh/variantgate-agent:variantgate
# GitHub Copilot CLI
copilot plugin marketplace add Clensh/variantgate-agent && copilot plugin install variantgate@variantgate
# Hermes Agent (run separately, accept the dependency and edit Agent key in settings)
hermes plugins install variantgate --enable
hermes plugins show variantgate
# OpenClaw (the plugin lives in its own repository, Clensh/openclaw-variantgate)
openclaw plugins install git:github.com/Clensh/openclaw-variantgate && openclaw config set plugins.entries.variantgate.config.agentKey gl_your_key

# goose (the plugin lives in its own repository, Clensh/variantgate-goose)
goose plugin install https://github.com/Clensh/variantgate-goose.git
# Crush (the plugin lives in its own repository, Clensh/variantgate-crush)
crush plugin install Clensh/variantgate-crush
# Pi (the package lives in its own repository, Clensh/variantgate-pi)
pi install git:github.com/Clensh/variantgate-pi
# Cursor (requires the standalone CLI, see per-agent details below)
variantgate setup cursor
# Python agents (set VARIANTGATE_KEY to an agent key): client, LangChain middleware, Pydantic AI capability
pip install variantgate          # or langchain-variantgate, pydantic-ai-variantgate
```

[Try Pi without an account](https://github.com/Clensh/variantgate-pi#try-a-write-without-an-account). A scripted local model asks Pi to read a note and write a file. Check which call runs, then repeat with your inbox connected.

**OpenClaw plugin:** install it from its own repository (OpenClaw installs a whole repository, so the plugin in `integrations/openclaw` is mirrored there) and give it an agent key:

```sh
openclaw plugins install git:github.com/Clensh/openclaw-variantgate
openclaw config set plugins.entries.variantgate.config.agentKey gl_your_key
```

Before OpenClaw runs an `exec`, `process` or `code_execution` call, the hook asks and waits up to 110 seconds. Only an explicit, unchanged yes lets that one call run; a no, a missing or wrong key and any error block it. A call still waiting is blocked, and the same call made again in the session runs once someone has approved it. Details: [OpenClaw guide](https://variantgate.com/docs/integrations/openclaw?utm_source=github&utm_medium=readme).

**GitHub Actions:** [try a manual workflow](examples/github-actions) that asks before printing a greeting. To gate a deployment, add `uses: Clensh/variantgate-approval@v1` before the step that deploys ([the action](https://github.com/Clensh/variantgate-approval), mirrored from `integrations/github-action`). The job waits for a person and goes on only after an explicit yes; it works in private repositories on every GitHub plan.

**Any MCP client:** add the remote server `https://api.variantgate.com/mcp` with an agent key as the bearer token ([MCP docs](https://variantgate.com/docs/mcp?utm_source=github&utm_medium=readme)). **Open WebUI:** import the tool from [its community listing](https://openwebui.com/posts/18849562-30e8-4e6b-8028-1b2527ab9417). **Dify:** install from the [Dify Marketplace](https://marketplace.dify.ai/plugins/variantgate/variantgate) and [connect the IF/ELSE gate](https://variantgate.com/docs/integrations/dify?utm_source=github&utm_medium=readme#workflow).

What each one asks about, how long it waits and what happens without an answer is under [Per-agent details](#per-agent-details). Guides for 30+ agents and frameworks: [variantgate.com/docs/integrations](https://variantgate.com/docs/integrations?utm_source=github&utm_medium=readme). To see the loop before installing anything, the [playground](https://variantgate.com/playground?utm_source=github&utm_medium=readme) runs it in your browser.

## What is in this repository

The open-source (MIT) clients that agents use to ask:

| Path | What it is |
|---|---|
| [`packages/agent`](packages/agent) | `@variantgate/agent`: a TypeScript client with no dependencies, the `variantgate` command for scripts and CI, and the hooks that put Claude Code, Codex, Cursor, Gemini CLI, Copilot CLI, Cline, OpenCode, Qwen Code, Kilo Code, Factory Droid, Amp, Crush and Pi tool calls through approval. |
| [`packages/python`](packages/python) | `variantgate` for Python 3.9+: a client and a `@require_approval` decorator, standard library only. |
| [`packages/langchain`](packages/langchain) | `langchain-variantgate`: LangChain 1.x middleware that asks a person before an agent's tool call runs. |
| [`packages/pydantic-ai`](packages/pydantic-ai) | `pydantic-ai-variantgate`: a Pydantic AI capability that asks a person before an agent's tool call runs. |
| [`integrations/dify`](integrations/dify) | A Dify tool plugin ([on the Dify Marketplace](https://marketplace.dify.ai/plugins/variantgate/variantgate)): Ask for approval returns `allowed`, true only after an explicit yes, for an IF/ELSE gate in front of the node that acts; Report outcome records how it went. |
| [`integrations/open-webui`](integrations/open-webui) | An Open WebUI tool: the model calls `ask_for_approval` before it acts and reads `ALLOWED` only after an explicit yes. |
| [`integrations/hermes`](integrations/hermes) | A Hermes Agent plugin: a `pre_tool_call` hook that sends each `terminal` and `execute_code` call to a person and lets it run only after an explicit yes. |
| [`integrations/github-action`](integrations/github-action) | A GitHub Action (also published as [Clensh/variantgate-approval](https://github.com/Clensh/variantgate-approval) for `uses:`): holds a job until a person approves it and fails the step on anything else. |
| [`integrations/openclaw`](integrations/openclaw) | An OpenClaw plugin (also published as [Clensh/openclaw-variantgate](https://github.com/Clensh/openclaw-variantgate) for `openclaw plugins install git:`): a `before_tool_call` hook that sends each `exec`, `process` and `code_execution` call to a person and lets it run only after an explicit yes. |
| [`integrations/claude-code`](integrations/claude-code) | A Claude Code plugin: the hook that puts every shell command through approval (run from a bundled copy of `packages/agent` in the plugin, so nothing is downloaded when it runs), the approvals MCP server and two skills. |
| [`gemini-extension.json`](gemini-extension.json), [`hooks`](hooks), [`skills`](skills) | A Gemini CLI extension: a hook that sends shell commands, file writes and edits for approval (run from `hooks/variantgate.mjs`, the same bundled copy of `packages/agent` the Copilot CLI plugin runs, so nothing is downloaded when it runs), the approvals MCP server and the same two skills. Each release also carries `variantgate-extension.tar.gz`, the same extension plus a `qwen-extension.json`, which Gemini CLI and Qwen Code install from. |
| [`plugin.json`](plugin.json), [`com.github.copilot`](com.github.copilot), [`skills`](skills) | A GitHub Copilot CLI plugin (Agent Plugins 1.0): a `preToolUse` hook that sends shell commands, file changes and MCP tool calls for approval (run from [`hooks/variantgate.mjs`](hooks), a bundled copy of `packages/agent`, so nothing is downloaded when it runs), and the same two skills. |
| [`integrations/codex`](integrations/codex), [`.agents/plugins`](.agents/plugins) | A Codex plugin and its marketplace file: a `PreToolUse` hook that sends shell commands for approval, and the same two skills. |
| [`examples`](examples) | Reproduce a [double refund in Pydantic AI](examples/pydantic-refund) with no account or model key, or [race two workers in Colab](https://colab.research.google.com/github/Clensh/variantgate-agent/blob/main/examples/pydantic-refund/workers.ipynb). Edit a paused LangGraph refund in [Colab](https://colab.research.google.com/github/Clensh/variantgate-agent/blob/main/examples/langgraph-refund/checkpoint.ipynb) or [locally](examples/langgraph-refund), or [approve one LangChain invoice and deny the next](examples/langchain-tool) locally. |

The approval service itself (the inbox, rules, record and API) is hosted at [variantgate.com](https://variantgate.com/?utm_source=github&utm_medium=readme). It is free for 100 requests a month, with no card, and hosted in Germany.

## How it works

1. The agent posts a request: who it is, the action (`payment.refund`), a summary a person can read, and optionally the details, an amount and what it read.
2. Until someone answers, the API returns `"allowed": false`. Pending, denied and expired all mean *don't act*.
3. A person decides, or a rule the workspace owner wrote does. The agent acts only when `allowed` is `true`.

Before anyone decides, VariantGate checks the request. It flags a summary that doesn't match the details (`"Refund €20"` over an amount of 2,000), untrusted input that steered the request, and actions that are unusual for that agent. A flagged request is never approved by a rule on its own.

## Per-agent details

**Any supported coding agent, through its settings file instead of a plugin** (the only way for Cursor, Cline, Factory Droid and Amp): if you already installed the standalone CLI, its setup command writes a hook into the agent’s settings. This separate setup can use npx at runtime. Skip it when using a plugin. Name the agent: `claude-code`, `codex`, `gemini`, `cursor`, `copilot`, `cline`, `opencode`, `qwen-code`, `kilo`, `droid`, `amp`, `crush` or `pi`.

```sh
variantgate setup claude-code
```

**Kilo Code CLI:** [Check the file plugin offline](https://github.com/Clensh/variantgate-opencode#check-a-refusal-offline) with `node check.mjs --kilo`. Try a shell decision with `node check.mjs --kilo --inbox` after login. Neither check runs the command or changes Kilo settings.

**OpenCode:** [Install the file plugin with its bundled runner](https://github.com/Clensh/variantgate-opencode). Run `node check.mjs` in the clone to check a refusal offline and print the local configuration. [Replay five tool calls locally](examples/opencode-hook) to see which calls the plugin stops, which it leaves to OpenCode, and what happens to an approved order if a later plugin tries to edit it. Requires only Node.js.

**Gemini CLI extension:** [Test a blocked command locally](examples/gemini-hook) without either account. Both test runs exit successfully, but only one creates a file. The full extension asks for an agent key from the Agents page while it installs and keeps it in your system keychain.

```sh
gemini extensions install https://github.com/Clensh/variantgate-agent
```

**Qwen Code extension** · [Run five checks without an account](examples/qwen-hook). Qwen Code reported success even when a reviewer denied the command. The tests check the file it was asked to create.

To connect your inbox, sign in once from the terminal (or set `VARIANTGATE_KEY`), then install it. Qwen Code takes it from this repository's release archive, which carries a `qwen-extension.json` with the hook.

```sh
node hooks/variantgate.mjs login
qwen extensions install Clensh/variantgate-agent:variantgate
```

Before Qwen Code runs a shell command, changes a file, fetches a page or calls an MCP tool, the hook asks and waits up to 30 seconds (Qwen Code lets a call run when a hook has not answered after 60). A no, no answer or a missing key blocks the call, also under `--yolo`. The hook runs the bundled `hooks/variantgate.mjs` from the archive, so nothing is downloaded when it runs. The key Qwen Code asks for while installing goes only to the MCP server. Details: [Qwen Code guide](https://variantgate.com/docs/integrations/qwen-code).

### GitHub Copilot CLI

With Node.js 20+, run `node examples/copilot-hook/trial.mjs` to see a local refusal. Then [send the same sample to your inbox](examples/copilot-hook#try-a-decision-before-installing-copilot). Neither step runs the proposed command. You can try both before installing Copilot.

Try the [Copilot CLI hook offline](examples/copilot-hook) before signing in. From this checkout, run `node --test examples/copilot-hook/replay.test.mjs` with Node.js 20 or later. Three tests show what the bundled hook prints for a refusal, an approval and a paused workspace. A fourth checks the login instructions when there is no key. No packages to install and no branch gets pushed. Already have Copilot CLI and `touch`? Run `node --test examples/copilot-hook/cli.test.mjs` to see which of six runs creates a file. Try a simulated approval with and without Copilot’s own deny rule.

Install from this marketplace and sign in with the very file Copilot will run. In Bash or zsh with Node.js 20+, run each line after the previous one succeeds.

```sh
copilot plugin marketplace add Clensh/variantgate-agent
copilot plugin install variantgate@variantgate
node "${COPILOT_HOME:-$HOME/.copilot}/installed-plugins/variantgate/variantgate/hooks/variantgate.mjs" login
```

The last line opens the browser and saves an agent key locally. It uses the installation layout tested with Copilot CLI 1.0.126. For another marketplace, replace the first `variantgate` after `installed-plugins/` with the marketplace name. On other layouts, use the installed path printed by the hook when it has no key. You can also skip login and supply `VARIANTGATE_KEY` through your secret manager. Keep the key out of chat and source control.

What it does, and what it doesn't:

- Before Copilot runs a shell command, creates or edits a file, fetches a page or calls an MCP tool, the hook asks and waits up to two minutes for a person (or a rule) to answer. Tools that only look (`view`, `grep`, `glob` and the like) are not asked about.
- A no, an expired request, no answer in time, a missing key or an unreachable service all block the call, and Copilot is told why. The hook never answers yes for Copilot: an approved call still goes through Copilot's own permission checks and `--deny-tool` rules.
- The two skills come along. `adding-approvals-to-code` helps when you build an agent of your own; `asking-for-approval` stays idle in Copilot, because it needs the approvals MCP server, and with the hook every call waits anyway.
- It needs a VariantGate workspace (free for 100 requests a month). The hook runs `hooks/variantgate.mjs`, the MIT client in [`packages/agent`](packages/agent) bundled into the plugin from the same commit, so nothing is downloaded when it runs (it needs Node.js 20 or later; if it cannot start, Copilot denies the call). Details: [Copilot CLI guide](https://variantgate.com/docs/integrations/copilot-cli).

### Other plugins

**Codex CLI** users can [test the plugin before signing in](examples/codex-hook). Run `python3 -IS examples/codex-hook/check.py` from a reviewed checkout on macOS. A scripted model asks the real CLI to create a file. See which decisions stop it and why an installed but untrusted hook lets it run.

**Codex plugin:** sign in once from the terminal (or set `VARIANTGATE_KEY`), add this repository as a plugin marketplace and install the plugin:

```sh
node hooks/variantgate.mjs login
codex plugin marketplace add Clensh/variantgate-agent
codex plugin add variantgate@variantgate
```

Then start Codex and trust the hook under `/hooks`: Codex runs no plugin hook until you do. Before Codex runs a shell command, the hook asks and waits up to two minutes for a person or a rule. A no, no answer, a missing key or an unreachable approvals service blocks the command, and Codex is told why. The hook runs the `variantgate` command bundled into the plugin (`integrations/codex/hooks/variantgate.mjs`) with `node`, so nothing is downloaded when it runs, and the plugin tells Codex to block the command if the hook cannot start at all, for example with no Node.js on the PATH. On Windows it starts the same command through npx, pinned to one version. Details: [Codex guide](https://variantgate.com/docs/integrations/codex).

**Hermes Agent plugin:** [deny a print and try a late approval](examples/hermes-hook#try-a-real-decision-without-installing-hermes) with a real inbox before installing Hermes. Or [try eight offline checks](examples/hermes-hook) with `python3 -IS examples/hermes-hook/replay.py` (Python 3.9+). See why retrying a pending command in another session needs a new approval. The offline checks need no dependencies or key.

Run one line at a time in an interactive terminal. Review the Hermes community catalog entry and accept the Python dependency to enable the plugin.

```sh
hermes plugins install variantgate --enable
hermes plugins show variantgate
```

Check for `Status: enabled`. A non-interactive install can skip dependencies and leave the plugin disabled. Run `hermes plugins enable variantgate` in a terminal and check again. If your catalog lacks the entry, install directly from the latest GitHub source with `hermes plugins install Clensh/variantgate-agent/integrations/hermes --enable`.

Run `hermes plugins doctor variantgate --ci` and look for one registered hook. Create an agent key under Agents in a [free workspace](https://variantgate.com/login?from=hermes-public-repo&start=guest&utm_source=github&utm_medium=readme&utm_campaign=hermes_catalog). In `hermes plugins config variantgate`, select **Agent key**, paste it and choose **Done**. Hermes keeps it as `VARIANTGATE_KEY` in its `.env`.

Restart the gateway or Desktop app, or start a new CLI session. In a workspace without rules, ask Hermes to run `pwd` with the terminal tool. Deny the request and check that the command did not run. Ask again and approve the new request within 25 seconds. If the command runs without a request, stop and [check the setup](https://variantgate.com/docs/integrations/hermes#verify).

Before Hermes runs a `terminal` or `execute_code` call, the hook asks and waits up to 25 seconds. Only an explicit, unchanged yes lets that one call run; a no, a missing or wrong key and any error block it. A call still waiting is blocked, and the same call made again in the session runs once someone has approved it. Hermes's own dangerous-command check still applies. Details: [Hermes guide](https://variantgate.com/docs/integrations/hermes?utm_source=github&utm_medium=readme).

**Any MCP client:** add the remote server `https://api.variantgate.com/mcp` with an agent key as the bearer token. See [the MCP docs](https://variantgate.com/docs/mcp).

**Claude Code plugin:** [test the hook offline](examples/claude-hook) with `node --test examples/claude-hook/replay.test.mjs` from this checkout. Already installed? [Check for missing files and duplicate installs](examples/claude-hook#check-the-installed-copy) with `claude plugin list --json | node examples/claude-hook/check-install.mjs`. Five replay cases cover an approval, a refusal, a workspace pause, an edit to Claude's settings and a missing key. No model or account needed.

To connect Claude Code from a terminal, install the plugin and sign in with its bundled runner. This example uses the default user install layout in Claude Code 2.1.346. If the version or path differs, check `claude plugin list --json` for the plugin's `installPath` and run `node "<installPath>/hooks/variantgate.mjs" login`. Skip login if you set `VARIANTGATE_KEY`.

```sh
claude plugin marketplace add Clensh/variantgate-agent
claude plugin install variantgate@variantgate
node "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/cache/variantgate/variantgate/0.33.0/hooks/variantgate.mjs" login
```

Restart Claude Code. Before it runs a shell command, the hook asks and waits up to two minutes for a person or a rule. A no, no answer or a missing key blocks the command, and Claude is told why. If the hook cannot start at all, the command is blocked too (`onFailure: block`, Claude Code 2.1.295 or later). Paste the key into the plugin's settings (`/plugin configure variantgate@variantgate`) for the MCP server. Details: [Claude Code guide](https://variantgate.com/docs/integrations/claude-code#plugin).

**Mastra:** [Run six refund tests](examples/mastra-refund) with Node.js 22.13+. See why an edited approval leaves the ledger empty, then decide a simulated refund from your own inbox. No model or payment provider needed.

**TypeScript:**

```ts
import { ApprovalClient } from "@variantgate/agent";

const approvals = new ApprovalClient({
  agent: "billing-bot",
  apiUrl: "https://api.variantgate.com",
  key: process.env.VARIANTGATE_KEY!,
});

await approvals.guard(
  { action: "payment.refund", summary: "Refund €49.00 to ana@example.com", amount: "49.00", currency: "EUR" },
  () => refundOrder(order) // runs only after a yes
);
```

**Python** (`pip install variantgate`):

```python
from variantgate import require_approval

@require_approval("deploy.production", "Deploy v2.14 to production")
def deploy():
    ...
```

**LangChain** · Run `uvx langchain-variantgate@0.1.3 demo` to [approve a greeting](packages/langchain#try-one-approval-without-a-model-api-key) with no model key. [Try two invoices in one turn in Colab](https://colab.research.google.com/github/Clensh/variantgate-agent/blob/main/examples/langchain-tool/batch.ipynb) or [run them one at a time locally](examples/langchain-tool):

```python
from langchain.agents import create_agent
from langchain_variantgate import VariantGateMiddleware

agent = create_agent(model, tools=[send_invoice, search_docs],
                     middleware=[VariantGateMiddleware(["send_invoice"])])
```

**Pydantic AI** (`pip install pydantic-ai-variantgate`) · [Approve one of two simulated refunds](packages/pydantic-ai#approve-one-of-two-refunds) with `uvx pydantic-ai-variantgate@0.1.2 demo`. No account or model key needed. Add `--inbox` to send two real requests with an agent key.

```python
from pydantic_ai import Agent
from pydantic_ai_variantgate import VariantGateCapability

agent = Agent(model, tools=[send_invoice, search_docs],
              capabilities=[VariantGateCapability(["send_invoice"])])
```

**Shell or CI:**

```sh
variantgate run --action deploy.production --summary "Deploy v2.14" -- ./deploy.sh
```

The Python packages are on PyPI: [variantgate](https://pypi.org/project/variantgate/), [langchain-variantgate](https://pypi.org/project/langchain-variantgate/) and [pydantic-ai-variantgate](https://pypi.org/project/pydantic-ai-variantgate/). Until the TypeScript package is on npm, it installs from variantgate.com, as shown above. Setup guides for 30+ agents and frameworks (LangGraph, OpenAI Agents SDK, CrewAI, Pydantic AI, Vercel AI SDK, Mastra, n8n, GitHub Actions and more) are at [variantgate.com/docs/integrations](https://variantgate.com/docs/integrations).

## Development

```sh
cd packages/agent && npm install && npm test
cd packages/python && uv run pytest
cd packages/langchain && uv run pytest
```

This repository is a mirror of the client code from VariantGate's main repository. Issues and pull requests are welcome here.

## Security

Report a vulnerability to support@variantgate.com. See [variantgate.com/docs/security](https://variantgate.com/docs/security).

## License

MIT
