/** What `variantgate` prints when it is called wrongly. */

export const USAGE = `Usage:
  variantgate login [--name NAME] [--no-browser]
  variantgate demo
  variantgate ask --action ACTION --summary TEXT [options]
  variantgate run --action ACTION --summary TEXT [options] -- COMMAND [ARGS...]
  variantgate withdraw REQUEST_ID
  variantgate outcome REQUEST_ID succeeded|failed [--note TEXT]
  variantgate hook claude-code|codex|gemini|cursor|copilot|cline|opencode|qwen-code|kilo|droid|amp|crush|pi|goose
  variantgate setup claude-code|codex|gemini|cursor|copilot|cline|opencode|qwen-code|kilo|droid|amp|crush|pi [--print] [--name NAME] [--no-browser]
  variantgate setup claude-desktop|vscode|mcp [--file PATH] [--print] [--undo]
  variantgate logout
  variantgate mcp-proxy --name NAME [--look-only TOOLS] [--wait SECONDS] -- COMMAND [ARGS...]

demo sends one real request. Approve within two minutes to print a greeting
in this terminal. Deny it to see the command stop with exit code 1.

Options for ask and run:
  --amount N --currency EUR   the money the action would move
  --details JSON              facts for the person deciding, as a JSON object
  --agent NAME                defaults to $VARIANTGATE_AGENT or "cli"
  --run ID                    the run (one job or session) it belongs to;
                              defaults to $VARIANTGATE_RUN. A person can stop
                              a run: then nothing in it is approved
  --timeout SECONDS           stop waiting after this long (default: 15 minutes)
  --json                      print the request as JSON on stdout

setup logs in if needed, then adds the approval hook to that agent's own
settings (~/.claude/settings.json, ~/.codex/config.toml,
~/.gemini/settings.json, ~/.cursor/hooks.json,
~/.copilot/hooks/variantgate.json, ~/.cline/hooks/PreToolUse or
~/.config/opencode/plugins/variantgate.js,
~/.qwen/settings.json, ~/.config/kilo/plugins/variantgate.js,
~/.factory/settings.json or ~/.config/amp/plugins/variantgate.ts), keeping
the old file beside it.
--print only prints the entry to add.

setup claude-desktop, setup vscode and setup mcp --file PATH put every
stdio MCP server in that client's settings file behind mcp-proxy, keeping
the old file beside it. Servers variantgate.com has sorted tool by tool let
their read-only tools through; every other call asks. --undo puts each
server back on its own command.

login connects this computer to a workspace in the browser and saves an
agent key in ~/.config/variantgate/credentials.json ($VARIANTGATE_CONFIG_DIR
changes the folder). The other commands use VARIANTGATE_KEY if it is set,
else the saved key. logout deletes the saved key; revoke it on the Agents page.

mcp-proxy starts the stdio MCP server COMMAND and stands between it and the
MCP client: tools named in --look-only (comma-separated) run at once, every
other tool call is asked as mcp.NAME.TOOL and reaches the server only once
approved. A call unanswered after --wait seconds (default 45) tells the model
to call again; the same call then waits on the same request (--timeout,
default 15 minutes).

The hooks send the agent's session as the run (such as claude-code:ID), and
mcp-proxy one run per process; VARIANTGATE_RUN sets it instead.

Reads VARIANTGATE_KEY, and VARIANTGATE_API_URL (default https://api.variantgate.com).
Exit codes: 0 approved, 1 not approved, 2 mistake or unreachable API,
3 approved only with changes: do only the approved version it prints.
run never runs COMMAND on a changed approval.
login and setup: 0 connected, 1 denied in the browser, 2 expired or refused.`;
