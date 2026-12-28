import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { withReviewer } from "../hook-replay.mjs";

const runner = fileURLToPath(
  new URL("../../hooks/variantgate.mjs", import.meta.url)
);
const fixture = fileURLToPath(new URL("./server.mjs", import.meta.url));
const args = [
  runner,
  "mcp-proxy",
  "--name",
  "trial",
  "--look-only",
  "list_tables,get_receipts",
  "--wait",
  "120",
  "--timeout",
  "120",
  "--",
  process.execPath,
  fixture,
];
const read = { arguments: {}, name: "list_tables" };
export const query = {
  arguments: { query: "select count(*) from orders" },
  name: "execute_sql",
};

async function exchange(child) {
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  function send(message) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  }
  async function ask(id, method, params) {
    send({ id, method, params });
    const line = await lines.next();
    assert.ok(!line.done, "Proxy stopped before answering");
    const response = JSON.parse(line.value);
    assert.equal(response.id, id);
    assert.ok(response.result, "Missing MCP result");
    return response.result;
  }
  await ask(1, "initialize", {
    capabilities: {},
    clientInfo: { name: "mcp-proxy-trial", version: "1" },
    protocolVersion: "2025-06-18",
  });
  send({ method: "notifications/initialized" });
  const { tools } = await ask(2, "tools/list", {});
  assert.ok(tools.some((tool) => tool.name === query.name));
  const tables = await ask(3, "tools/call", read);
  assert.deepEqual(JSON.parse(tables.content[0].text), ["orders"]);
  const reply = await ask(4, "tools/call", query);
  const ledger = await ask(5, "tools/call", {
    arguments: {},
    name: "get_receipts",
  });
  const received = JSON.parse(ledger.content[0].text);
  const refused = reply.isError === true;
  assert.deepEqual(received, refused ? [read] : [read, query]);
  return { received, refused };
}

export async function trial(env) {
  const child = spawn(process.execPath, args, {
    env,
    stdio: ["pipe", "pipe", "inherit"],
    timeout: 150_000,
  });
  const closed = once(child, "close");
  try {
    return await exchange(child);
  } finally {
    child.stdin.end();
    const [code] = await closed;
    assert.equal(code, 0, "Proxy failed");
  }
}

const yes = { allowed: true, paused: false, status: "approved" };
export const scenarios = new Map([
  ["denied", { allowed: false, status: "denied" }],
  ["edited", { ...yes, approved_summary: "List tables only", changed: true }],
  ["paused", { ...yes, allowed: false, paused: true }],
  ["approved", yes],
]);

export async function replay(name) {
  const decision = scenarios.get(name);
  assert.ok(decision, "Unknown scenario");
  const result = await withReviewer(decision, trial, { acceptOutcome: true });
  assert.equal(result.request.action, "mcp.trial.execute_sql");
  assert.deepEqual(result.request.details, query.arguments);
  assert.equal(result.refused, name !== "approved");
  return result;
}
