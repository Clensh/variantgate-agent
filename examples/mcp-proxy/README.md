# Does an MCP server receive a denied SQL query?

Run a client, the bundled VariantGate stdio proxy and a simulated database server on your computer. The server records the calls it receives in memory. It never connects to a database or executes SQL.

## Try four decisions offline

Use Git and Node.js 20 or newer. No account, package install, AI model or database key is needed.

```sh
git clone --depth 1 https://github.com/Clensh/variantgate-agent.git
cd variantgate-agent
node examples/mcp-proxy/run.mjs
```

Each row starts a fresh proxy with a simulated reviewer on loopback. The trial ignores saved credentials and environment keys.

```text
denied     server received: list_tables
edited     server received: list_tables
paused     server received: list_tables
approved   server received: list_tables, execute_sql
```

The [client](trial.mjs) asks for the table names and then proposes `select count(*) from orders`. The proxy forwards `list_tables` because we explicitly marked it look-only. It asks for every `execute_sql` call, even a SELECT. The setting matches a tool name. It does not interpret SQL.

In the edited case the reviewer approves listing tables only. In the paused case an earlier approval is suspended. Neither lets the original query through.

Finally the client calls a second look-only tool, `get_receipts`, to read back the [server's record](server.mjs) of the first two calls. The trial checks the exact arguments and order against the MCP reply. You can run the checks separately with `node --test examples/mcp-proxy/replay.test.mjs`.

## Decide one real request

1. [Open a free guest inbox](https://variantgate.com/login?from=mcp-proxy-trial&utm_source=github&utm_medium=example&utm_campaign=mcp_proxy_trial) without automatic rules. Under **Agents**, create a short-lived key scoped to `mcp.trial.execute_sql`.
2. Supply it as `VARIANTGATE_KEY` through your secret manager. Leave `VARIANTGATE_API_URL` unset. The inbox trial requires an explicit environment key and sends the sample query to the hosted VariantGate API.
3. Run `node examples/mcp-proxy/run.mjs --inbox`. Deny the request from `mcp-proxy-trial` within two minutes. Expect only `list_tables` and exit 1. A timeout or API error can also block the call, so confirm the denial in the inbox.
4. Run it again and approve unchanged. Expect both tool names and exit 0. Each run asks once. Revoke the trial key and clear it from your environment when finished.

The database remains simulated even during the inbox trial. If your own client can also connect directly to a server, those direct calls do not go through the proxy. [Set up the proxy for your MCP client](https://variantgate.com/docs/integrations/mcp-proxy?utm_source=github&utm_medium=example&utm_campaign=mcp_proxy_trial) and review which tools can run without asking.
