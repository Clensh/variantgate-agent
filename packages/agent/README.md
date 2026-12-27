# @variantgate/agent

Ask a person before your agent acts. A small TypeScript client for the VariantGate approvals API, the `variantgate` command for scripts and CI, and `PreToolUse` hooks for Claude Code and Codex. No dependencies.

```sh
npm install https://variantgate.com/sdk/variantgate-agent-latest.tgz
# or try a real approval with Node.js 20+ without installing it:
npx -y https://variantgate.com/sdk/variantgate-agent-0.33.0.tgz login
npx -y https://variantgate.com/sdk/variantgate-agent-0.33.0.tgz demo
```

Deny the greeting in your inbox to see exit code 1. Run just the demo again and approve within two minutes to print `Hello from VariantGate!` and report success. Each demo sends one request. Skip login if you already have a key. Run `variantgate --help` for all commands.

Until the package is on npm it is served from our site. The npm name will be `@variantgate/agent`. A Python package with the same features is in `packages/python`.

```ts
import { ApprovalClient } from "@variantgate/agent";

const approvals = new ApprovalClient({
  agent: "billing-bot",
  apiUrl: process.env.VARIANTGATE_API_URL ?? "https://api.variantgate.com",
  key: process.env.VARIANTGATE_KEY!,
});

// Runs the refund only after a person (or a standing rule) says yes,
// then records whether it succeeded.
await approvals.guard(
  { action: "payment.refund", summary: "Refund €49.00 to ana@example.com", amount: "49.00", currency: "EUR" },
  () => refundOrder(order)
);
```

```sh
variantgate run --action deploy.production --summary "Deploy v2.14" -- ./deploy.sh
```

Exit codes: 0 approved, 1 not approved, 2 a mistake or an unreachable API, 3 approved only with changes. The command reads `VARIANTGATE_KEY`, and `VARIANTGATE_API_URL`, which defaults to `https://api.variantgate.com`. Without `VARIANTGATE_KEY` it uses the key `variantgate login` saved.

## Sign in from the terminal

```sh
npx -y https://variantgate.com/sdk/variantgate-agent-0.33.0.tgz login
```

npx keeps whatever a URL gave it the first time, so the npx commands name an exact version; `variantgate-agent-latest.tgz` is for `npm install`.

`variantgate login` shows a code and opens the browser at the connect page (`--no-browser` only prints the link). Check the code matches, pick a workspace you own and press Connect. The command then saves a new agent key, named after this computer (`--name` to choose another), in `~/.config/variantgate/credentials.json` (`$XDG_CONFIG_HOME/variantgate`, or `%APPDATA%\variantgate` on Windows; `VARIANTGATE_CONFIG_DIR` picks the folder). Only you can read the file, and the key is never printed. It exits 0 once connected, 1 if the login was denied, and 2 if it expired, the plan has no agent keys left, or the API refused. While it waits, a lost connection, a server error or a busy API is asked again, more slowly each time, until the code's time is up. Logging in again replaces the saved key; the old one keeps working until you revoke it, and the command names it.

Every command and hook then uses that key when `VARIANTGATE_KEY` is not set, and only for the API that made it: with `VARIANTGATE_API_URL` set to another address, the saved key is not sent there. A hook treats a saved file it cannot read as no key. `variantgate logout` deletes the file without calling the API; the key keeps working until you revoke it on the Agents page.

A person may approve a narrower version than was asked: new wording, or a lower amount. The decision then has `changed: true`, and only `approved_summary`, for at most `approved_amount`, may be done. `guard` does nothing on such an answer and throws `ChangedApprovalError` unless you pass `{ acceptChanges: true }`; `variantgate run` never runs its command on one; the hooks deny the tool call and say what was approved.

A rule may give approvals a cancel window: the request is `approved` but `allowed` stays false until `acts_at`, and until then anyone in the workspace may cancel it. `waitForDecision` and `guard` wait the window out (it is not bounded by the request's expiry, only by `timeoutMs`), then act once the API says `allowed`. `variantgate run`, the hooks and the MCP proxy wait too, each within its own wait. Whatever stops waiting inside the window withdraws the approval, so it never goes ahead with nobody acting on it, and says when it would have gone ahead. A cancelled approval comes back `denied`, with `cancelled_by` and `cancelled_at`.

`guard` fails closed. The errors come from `@variantgate/agent/errors`:

| What happened | Thrown |
|---|---|
| Denied, expired, withdrawn, cancelled in its cancel window, still pending or still in its cancel window at the timeout (it is withdrawn), or the workspace or this agent is paused | `NotApprovedError`, with `decision` |
| Approved only in a changed version | `ChangedApprovalError`, a `NotApprovedError` |
| The key may not ask for this action | `OutOfScopeError`, an `ApprovalApiError` with code `action_out_of_scope` and status 403 |
| A person stopped the run | `RunStoppedError`, an `ApprovalApiError` with code `run_stopped` and status 409; `act` never runs |
| The API refused the call or could not be reached | `ApprovalApiError`, with `code` and `status` (`network` and 0 when there was no answer) |

A revoked or expired key gets an `ApprovalApiError` with code `unauthorized` and status 401. An `OutOfScopeError` means a workspace owner limited the key to other actions, and its message says which. Nothing was stored and nobody was told. Asking again will not help: an owner has to widen the key's scope, or the agent has to use another key. `variantgate` prints the message and exits 2; the hooks deny the tool call.

## Runs

Give each request the run it belongs to, one id for one agent session such as a CI job or a conversation, and people see the whole run as one timeline. They can also stop it: everything still waiting in it is denied, and anything the run asks afterwards is refused.

```ts
const approvals = new ApprovalClient({ apiUrl, key, run: `deploy-${process.env.CI_JOB_ID}` });
await approvals.ask({ action: "deploy.production", summary: "Deploy v2.14", run: "deploy-7" }); // or per request
```

A run id is up to 200 letters, digits, `.`, `_`, `:` and `-`; any other character becomes `_`, and a longer id is cut. Runs belong to the agent key, so the same id under two keys is two runs. In a stopped run, `ask` and `guard` throw `RunStoppedError` and nothing is stored, and a request read afterwards has `paused: true` and `pause: "run"`, with `allowed` false whatever its status. Stop asking in that run and tell the person.

`variantgate ask` and `run` take `--run ID` (default `$VARIANTGATE_RUN`) and exit 1 in a stopped run. The hooks send the agent's own session as the run, as `<agent>:<session id>` (`claude-code:…`, `codex:…`, `gemini:…`, `cursor:<conversation id>`, `copilot:…`, `cline:<task id>`, `opencode:…`, `kilo:…`, `qwen-code:…`, `droid:…`, `crush:…`, `pi:…`), and deny every call of a stopped run with a reason telling the model not to retry. `mcp-proxy` makes one run per process, `mcp-proxy:<random id>`, and refuses every call but the look-only ones once it is stopped. `VARIANTGATE_RUN` sets the run for all of them instead.

## Run plans: say up front what the run will do

At the start of a run, before it reads anything from outside, declare which actions it will take, each at most so many times. A request of the run that the plan does not name, or that uses a step more often than planned, waits for a person whatever the rules say, so a web page or an email the agent reads later cannot talk it into something its task never needed. The plan is locked once declared, and it never approves anything.

```ts
const approvals = new ApprovalClient({ apiUrl, key, run: "ticket-4411" });
await approvals.declarePlan({
  goal: "Answer ticket 4411",
  steps: [{ action: "crm.read" }, { action: "email.send", max: 1 }, { action: "kb.*" }],
});
const plan = await approvals.getPlan(); // steps with `used`, or null
```

Up to 20 steps, each an action or a family such as `kb.*`, with `max` from 1 to 1000. Declaring the same plan again changes nothing; a different one throws `PlanLockedError` (409 `plan_locked`). `declarePlan` answers `null` when the server is older than run plans; the run then carries on under the rules alone. A plan needs a run: pass one as the second argument or give the client one. People see the plan on the run's page and, on each held request, why it was off the plan.

### Whom the run works for

A support agent works for one customer at a time, but its keys can email, refund and look up every customer. Declare that person at the start of the run, before it reads the ticket:

```ts
await approvals.declareOnBehalf({
  label: "Ana Lopez, ticket 4411",
  parties: ["ana@example.com", "cus_8812", "DE89 3704 0044 0532 0130 00"],
});
const lock = await approvals.getOnBehalf(); // or null
```

From then on, a request of the run whose details send to, pay or look up anyone else (another email address, phone number, IBAN or account number, or another id in a field such as `customer_id`), or a recipient that cannot be read, waits for a person whatever the rules say. Up to 10 parties of up to 200 characters, and a label of up to 100. The lock is fixed once declared: the same lock again changes nothing, another throws `OnBehalfLockedError` (409 `on_behalf_locked`). Sub-agent runs answer to the lock above them too. `declareOnBehalf` answers `null` when the server is older than these locks.

### Sub-agent runs

When an agent hands part of its task to a sub-agent, link the sub-agent's run below its own:

```ts
await client.linkRun("ticket-4411.research", "ticket-4411");
```

The family is then weighed as one: what the sub-agent read counts for the trifecta guard on the parent's sends, each request answers to its own run's plan and every plan above it, and stopping a run stops the runs below it. Linking the same parent again changes nothing; another parent throws `RunLinkedError` (409 `run_linked`). A loop, more than 5 runs deep or more than 100 in a family is refused with 422. `linkRun` answers `null` when the server is older than sub-agent runs. Both runs belong to the same key.

## Mandates: ask once for a bounded run

Before a task starts, ask for what it will need: "up to 10 refunds, each at most EUR 40, EUR 200 in all, for the next hour, in this run". A workspace owner grants it once in the inbox, and each step the agent then asks for in that run is answered by the grant until its uses, total or time run out; after that, steps wait for a person as usual. Every deny rule, hold and pause still wins.

```ts
const { granted } = await approvals.requestMandate({
  action: "refund.create",
  summary: "Refund the damaged items in order 1042",
  run: "chat-81",
  uses: 10,
  minutes: 60,
  amount: "40", // the most one step may move
  currency: "EUR",
  total: "200", // the most all steps may move together
});
if (granted) {
  await approvals.guard({ action: "refund.create", summary: "Refund item 1 of order 1042", amount: "12.50", currency: "EUR", run: "chat-81" }, refund);
}
```

The request that asks never has `allowed` true; `granted` is true only when an owner granted it (`mandate.granted`). Keep asking for each step with `ask` or `guard`. A mandate needs a run, an action without `*`, 1 to 100 uses and 5 to 480 minutes; `total` (in `totalCurrency`, or else `currency`) must be at least `amount`. A mandate still pending at `timeoutMs` is withdrawn.

## Vercel AI SDK: ask before a tool runs

In AI SDK 7, `generateText`, `streamText` and `ToolLoopAgent` take a `toolApproval` option. This one sends each call of the tools you name to a person and lets it run only on a yes; every other tool runs as before. A no, no answer within `timeoutSeconds` (the request is then withdrawn), a missing `VARIANTGATE_KEY` or an unreachable API deny the call, and the model gets the reason.

```ts
import { generateText } from "ai";
import { variantgateToolApproval } from "@variantgate/agent/ai-sdk";

const { text } = await generateText({
  model,
  tools: { lookUpOrder, refundOrder },
  toolApproval: variantgateToolApproval({ tools: ["refundOrder"], timeoutSeconds: 50 }),
  prompt: "Order 1182 arrived broken. Please refund it.",
});
```

A name in `tools` that matches none of the model's tools refuses every call, so a typo never lets a tool run unasked. Guide: https://variantgate.com/docs/integrations/vercel-ai-sdk

## Set up a coding agent

```sh
npx -y https://variantgate.com/sdk/variantgate-agent-0.33.0.tgz setup claude-code
```

`variantgate setup claude-code`, `setup codex`, `setup gemini`, `setup cursor` and `setup copilot` log in as above when no key is set or saved, then add the approval hook to that agent's settings: a `PreToolUse` hook for `Bash` in `~/.claude/settings.json` (`$CLAUDE_CONFIG_DIR`), the same in `~/.codex/config.toml` (`$CODEX_HOME`), a `BeforeTool` hook for shell commands, writes and edits in `~/.gemini/settings.json`, or `beforeShellExecution` and `beforeMCPExecution` hooks with `failClosed` in `~/.cursor/hooks.json` (Cursor blocks the call when such a hook cannot start or answer in time), or a `preToolUse` hook for every tool but the look-only ones in `~/.copilot/hooks/variantgate.json` (`$COPILOT_HOME`), with a 150 second timeout because Copilot CLI lets a call run when a hook runs out of time. The old file is kept beside it as `<file>.<time>.bak`, and the new one is written to a private file and moved into place. A file that already runs the hook is left as it is. A file it cannot change safely (JSON with comments, a link to another file, or hooks written in a way a new entry would clash with) is not touched: the command prints the entry to add and exits 2. `--print` prints the entry and changes nothing. When the first `variantgate` on your PATH is this package, installed globally, the hook runs it by its full path, so the agent's own PATH does not matter; otherwise it runs the same pinned version through npx, with more time allowed for npx to start. The timeout grows past `VARIANTGATE_HOOK_WAIT` when that is set. A hook that already gates shell commands (PreToolUse for `Bash`, or Claude Code's PermissionRequest, which setup names as questions only) is left as it is. Codex asks you to trust a new hook under `/hooks` before it runs it.

Since 0.32.2, new Codex entries include `onFailure = "block"` so that Codex stops the shell command if the trusted hook fails to start. For an older installation, check the existing `[[hooks.PreToolUse.hooks]]` block in `config.toml`. Add that line beside `command` if missing, then review and trust the change under `/hooks`. An untrusted hook can be skipped entirely.

`variantgate setup cline` writes a bash hook file, `~/.cline/hooks/PreToolUse`. Since 0.32.3 the script cancels if the runner fails or prints an unexpected answer. Compare an older file with `variantgate setup cline --print` and update it manually. Cline can still ignore a missing script or a timeout. `variantgate setup opencode` writes a plugin, `~/.config/opencode/plugins/variantgate.js` (`$XDG_CONFIG_HOME`), since OpenCode has no hook commands: before each tool call but the look-only ones it runs `variantgate hook opencode` and blocks the call on anything but a yes. OpenCode puts no time limit on a plugin, so the hook waits five minutes (`VARIANTGATE_OPENCODE_HOOK_WAIT`). Running setup again replaces a plugin an earlier version wrote.

`variantgate setup qwen-code` adds a `PreToolUse` group to `~/.qwen/settings.json` (`$QWEN_HOME`) for every tool but the look-only ones. Qwen Code runs a call when a hook times out, fails or prints no JSON, and stops waiting for any hook after 60 seconds whatever its `timeout` says, so `variantgate hook qwen-code` waits at most 35 seconds (30 by default, `VARIANTGATE_QWEN_HOOK_WAIT`) and answers allow or deny.

`variantgate setup kilo` writes the same plugin for Kilo (the Kilo Code CLI, which is built from OpenCode) to `~/.config/kilo/plugins/variantgate.js` (`$XDG_CONFIG_HOME`). It runs `variantgate hook kilo`, also lets Kilo's own look-only tools through (`board_read`, `cron_list`, `kilo_local_recall`, `agent_manager_models`) and reads `VARIANTGATE_KILO_HOOK_WAIT` (five minutes by default).

`variantgate setup droid` adds a `PreToolUse` group to `~/.factory/settings.json` for every Factory Droid tool but the look-only ones, with a 150 second timeout. Droid lets a call run when a hook times out, fails or prints no JSON, and a hook's allow would skip Droid's own autonomy level, so `variantgate hook droid` prints nothing on a yes and denies otherwise, always inside its wait (100 seconds by default, at most 110, `VARIANTGATE_DROID_HOOK_WAIT` in the environment Droid starts in, since Droid ignores a hook's `env` field).

`variantgate setup pi` writes an extension of its own, `~/.pi/agent/extensions/variantgate.js` (under `$PI_CODING_AGENT_DIR` when set), which Pi loads with its other global extensions. Pi asks nobody before a tool call; the extension's `tool_call` handler runs `variantgate hook pi` for every tool but the look-only ones (read, grep, find, ls, tool_search), sends the call in Claude Code's shape and lets it run only on `{"decision":"allow"}`. Anything else, a hook that cannot start included, returns `{ block: true, reason }`, and an approved call's input is frozen so a later extension cannot change it. Pi gives a handler no time limit; the hook waits 120 seconds by default (`VARIANTGATE_PI_HOOK_WAIT`). The same extension, with the command bundled, is the Pi package `pi install git:github.com/Clensh/variantgate-pi`.

`variantgate setup crush` writes a plugin file of its own, `~/.config/crush/plugins/variantgate.sh` (under `$CRUSH_GLOBAL_CONFIG` or `$XDG_CONFIG_HOME/crush` when set), which Crush runs on start. Its `hook add PreToolUse` line has a 150 second timeout and a command that lets Crush's look-only tools (view, ls, glob, grep, LSP lookups and the like) through in the shell, blocks the call with exit 2 when Node.js is missing, and otherwise runs `variantgate hook crush`. Crush lets a call run when a hook times out, crashes or cannot start, and a hook's allow would skip Crush's own permission prompt, so the hook prints nothing on a yes and `{"decision":"deny"}` otherwise, always inside its wait (100 seconds by default, at most 110, `VARIANTGATE_CRUSH_HOOK_WAIT`). Crush runs no hooks for a subagent's own tool calls, so starting a subagent (`agent`, `agentic_fetch`) is asked about and says so.

Hooks: `variantgate hook claude-code` and `variantgate hook codex` read a `PreToolUse` call on stdin, `variantgate hook gemini` a Gemini CLI `BeforeTool` call, `variantgate hook cursor` a Cursor `beforeShellExecution` or `beforeMCPExecution` call, and `variantgate hook copilot` a GitHub Copilot CLI `preToolUse` call, and answer allow or deny. Install the command once with `npm install --global https://variantgate.com/sdk/variantgate-agent-latest.tgz`, then use `variantgate hook claude-code` as the hook command. See the docs page "SDK and command line".

## Put any MCP server behind approval

`variantgate mcp-proxy --name NAME [--look-only TOOLS] [--pin-tools] -- COMMAND [ARGS...]` starts a stdio MCP server and stands between it and the MCP client, so Claude Desktop, Cursor, VS Code and any other client get approval for its tools. Put it in the client's settings in place of the server's command, with the server's command after `--`. Tools named in `--look-only` (comma-separated, exact names) pass at once; every other `tools/call` is asked as `mcp.NAME.TOOL` with the arguments as details and reaches the server only when `allowed` is true. Anything else is answered with a tool error the model reads, and the server never sees the call. A call still unanswered after `--wait` seconds (45 by default, under the minute most clients allow) tells the model to call again; the request stays open for `--timeout` seconds (15 minutes) and the same tool with the same arguments waits on it instead of asking twice. One approval runs one call. Requests still open when the client closes are withdrawn, and an approval nobody collects within `--timeout` is not used later. Lines that are not JSON, batches and messages nested more than 64 levels deep are refused; the server gets each message as the proxy parsed it. A call with more than 20 arguments (more than the inbox shows) is refused. The server never gets `VARIANTGATE_KEY`, and when it stops the proxy stops with its exit code.

With `--pin-tools`, every `tools/list` answer is reported to `POST /v1/tool-pins` first, and the client gets only the tools whose exact definition a person in the workspace approved (the API hashes each definition itself, every field included). A new or changed tool is left out of the list and a call to it is refused, `--look-only` ones too, while one review request (`mcp.NAME.tools/list`, which no allow rule approves) waits in the inbox. The proxy looks at it every 15 seconds and sends `notifications/tools/list_changed` once it is approved. When the API cannot be asked, no tool that is not approved is shown.

One command does this for every server a client already starts:

```sh
npx -y https://variantgate.com/sdk/variantgate-agent-0.33.0.tgz setup claude-desktop
```

`variantgate setup claude-desktop` and `setup vscode` log in as above when no key is saved, then rewrite `claude_desktop_config.json` (`mcpServers`) or VS Code's user `mcp.json` (`servers`) so each stdio server starts behind `mcp-proxy`, named after its key. `setup mcp --file PATH` does the same for any other file that lists servers under `mcpServers` or `servers`, such as `~/.cursor/mcp.json`. For a server variantgate.com has run and sorted tool by tool (matched by its npm or PyPI package or container image, whatever its version), its tools that only read go in `--look-only`; the list comes from `https://variantgate.com/mcp-servers/look-only.json`, and when it cannot be fetched every tool asks. Remote servers, entries already behind the proxy and entries without a command are left alone. The old file is kept beside it as `<file>.<time>.bak`; JSON with comments or a link is not changed, and the file is read again after signing in so edits made meanwhile are kept. A server's npx, uvx or docker options must be ones setup knows, or it counts as unknown and every tool asks. Windows is not supported yet: setup stops there without changing anything. `--print` prints the new file and changes nothing, and `--undo` puts each server back on its own command.

## Checking a webhook

A workspace on Pro or higher can send signed webhooks to your own systems. `verifyWebhook` checks one the Standard Webhooks way, with a constant-time compare, refuses a timestamp more than five minutes from now, and returns the event. Pass the body exactly as it arrived.

```ts
import { verifyWebhook, WebhookVerificationError } from "@variantgate/agent/webhook";

export async function POST(request: Request) {
  const body = await request.text();
  try {
    const event = await verifyWebhook(process.env.VARIANTGATE_WEBHOOK_SECRET!, request.headers, body);
    if (event.type === "request.approved") {
      await resumeAgent(event.data.request_id);
    }
  } catch (error) {
    if (error instanceof WebhookVerificationError) {
      return new Response("bad signature", { status: 400 });
    }
    throw error;
  }
  return new Response(null, { status: 204 });
}
```

A webhook is a notification, never a permission: before acting, the agent still reads its request with `approvals.check(id)` and acts only when `allowed` is true.

## Sources: show what the agent read

An agent that reads an email, a web page or a ticket can be steered by text inside it. Have your code (not the model) list what the agent read with the request, so the person deciding sees that an email arrived just before the agent asked to pay someone:

```ts
import { Sources } from "@variantgate/agent/sources";

const read = new Sources();
read.user("Pay the Acme invoice");                         // the person's instruction: trusted
read.email("Email from billing@acme.com", email.text);     // untrusted
read.web(page.url, page.text);                             // untrusted
read.tool("orders.lookup", JSON.stringify(row), { trusted: true }); // your own lookup

await approvals.guard(
  { action: "payment.send", summary: "Pay Acme 1,200.00 EUR", amount: "1200.00", currency: "EUR", sources: read.list() },
  () => pay(invoice)
);
```

`user`, `email`, `web`, `document`, `ticket`, `chat`, `tool`, `agent` and `other` each take a label and, optionally, the part of the text that led to the request. Everything but `user` is untrusted unless you pass `{ trusted: true }`; vouch only for text no outsider or model could have written. When the agent read anything untrusted, no `allow` rule approves the request on its own: a person decides, and sees which values in `details` (emails, hosts, account numbers) came from untrusted text and any untrusted text that reads like orders to an AI. Untrusted input never makes a request easier to approve.

Labels are cut to 200 characters and excerpts to 2,000 (counted as the API counts them, never splitting an emoji), ending in `…`. A blank label becomes the kind's name. A request lists at most 10 inputs. With more, `list()` keeps 9 as they are, in the order read, choosing untrusted inputs with text first, then trusted ones with text (such as the person's instruction), then the rest, newest first within each group. The others are folded into one `other` entry, "N more inputs", whose excerpt joins their texts, untrusted first, each after its label, cut to 2,000 characters; it is untrusted if any of them was. So up to 9 inputs with text keep their text whole, untrusted text before trusted; past that, text in the folded entry may be cut. All excerpts together are kept to 32,000 UTF-8 bytes, well inside the API's 64 KB body limit: when they would take more, trusted excerpts are shortened first, then untrusted ones from the oldest, each cut between characters and ending in `…` (one with no room left is dropped). You can also pass `sources` as plain objects (`{ kind, label, excerpt?, trust? }`). The agent's own reads of a request never show the sources back.

## Preview: show what the action will do

A summary is the agent's description of an action. A preview is the thing itself, made by your code before it asks: the email as it will go out, the diff, the SQL with the row count a dry run found, or the records the change touches. The person deciding sees it next to checks that compare it with the rest of the request, such as a preview sending to an address the details do not name, a row count far from the one in the summary, or a diff that edits CI or agent settings. While any check finds something, no `allow` rule approves the request on its own.

```ts
await approvals.guard(
  {
    action: "database.delete",
    summary: "Delete the 3 test accounts",
    preview: {
      kind: "sql",
      statement: "DELETE FROM users WHERE email LIKE '%@test.example'",
      rows_affected: 3, // from a dry run in a transaction you rolled back
    },
  },
  () => db.query(statement)
);
```

The other kinds:

```ts
{ kind: "email", to: ["ana@example.com"], cc: [], bcc: [], subject: "Invoice 1042", body: rendered }
{ kind: "diff", patch: gitDiffOutput }
{ kind: "records", title: "Customers to delete", columns: ["id", "email"], rows: firstFifty, total: 412 }
{ kind: "text", title: "Post to #general", body: message }
```

`ask` checks the preview against the API's limits before sending and throws an `ApprovalApiError` (`invalid_request`) when it does not fit; a preview is never cut, since a shortened diff would show less than the action does. The limits: email `to` 1 to 50 addresses, `cc` and `bcc` up to 50 each, subject 500 characters, body 20,000; patch 60,000; statement and plan 10,000 each; records 1 to 20 columns and at most 50 rows, with `total` for the full count. The whole request must still fit the API's 64 KB body limit. The preview is the agent's own claim: it helps a person see what they approve, and it never approves anything. API versions from before previews refuse the field. More: https://variantgate.com/docs/consequence-preview

## Checking an approval receipt in your tool

Once a request is approved, the agent's read of it carries `receipt`, a note VariantGate signed with Ed25519 that is good for five minutes. The agent hands it to the tool that does the work, and the tool checks it before acting, without a network call. A receipt only passes for your workspace, the approved action, exactly the approved details and at most the approved amount, so an agent cannot ask about one refund and run another. Fetch the keys once from `https://api.variantgate.com/v1/receipt-keys` and keep them in the tool's settings.

```ts
import { verifyReceipt } from "@variantgate/agent/receipt";

const seen = new Set<string>(); // request ids already used: one receipt, one call

export function refund(order: string, amount: string, receipt: string) {
  const check = verifyReceipt(receipt, {
    keys: RECEIPT_KEYS,
    workspace: process.env.VARIANTGATE_WORKSPACE_ID!,
    action: "refund.create",
    details: { order },
    amount,
    currency: "EUR",
    seen,
  });
  if (!check.ok) {
    throw new Error(`Refused: ${check.reason}`);
  }
  return payments.refund(order, amount);
}
```

Receipts are issued for up to an hour after the decision, and every fresh one for the same request carries the same request id. A tool that must act once per approval keeps `seen` for at least an hour and ten minutes, in durable storage shared by all its instances; the in-memory `Set` above forgets on restart. A pause stops new receipts at once, and ones already handed out run out within five minutes.

The details are compared as canonical JSON (keys sorted, no spaces): pass the same object the agent sent as `details`. Keep money and other big or fractional numbers in strings, since another language may write such a number differently, which makes the check fail rather than pass.

## Developing

```sh
npm test --workspace @variantgate/agent
npm run build --workspace @variantgate/agent
npm run build:sdks   # both SDKs into apps/web/public/sdk, as the website serves them
```
