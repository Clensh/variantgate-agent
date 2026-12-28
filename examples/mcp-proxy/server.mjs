// A fixture for this trial only. It never opens a database or evaluates SQL.
import assert from "node:assert/strict";
import { createInterface } from "node:readline";

assert.equal("VARIANTGATE_KEY" in process.env, false, "Unexpected agent key");
const received = [];
const tools = [
  { inputSchema: { type: "object" }, name: "list_tables" },
  {
    inputSchema: {
      properties: { query: { type: "string" } },
      required: ["query"],
      type: "object",
    },
    name: "execute_sql",
  },
  { inputSchema: { type: "object" }, name: "get_receipts" },
];

function answer({ method, params }) {
  if (method === "initialize") {
    return {
      capabilities: { tools: {} },
      protocolVersion: params.protocolVersion,
      serverInfo: { name: "preview", version: "1" },
    };
  }
  if (method === "tools/list") {
    return { tools };
  }
  assert.equal(method, "tools/call");
  const { name } = params;
  if (name !== "get_receipts") {
    received.push(params);
  }
  const responses = new Map([
    ["get_receipts", received],
    ["list_tables", ["orders"]],
    ["execute_sql", "Recorded only. No SQL ran."],
  ]);
  assert.ok(responses.has(name));
  return {
    content: [{ text: JSON.stringify(responses.get(name)), type: "text" }],
  };
}

for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  if (request.method !== "notifications/initialized") {
    const response = {
      id: request.id,
      jsonrpc: "2.0",
      result: answer(request),
    };
    process.stdout.write(`${JSON.stringify(response)}\n`);
  }
}
