// Run inside the disposable n8n container in README.md.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";
import { promisify } from "node:util";

const execute = promisify(execFile);
const yes = {
  allowed: true,
  changed: false,
  paused: false,
  status: "approved",
};
const cases = [
  ["unchanged", {}],
  ["paused", { paused: true }],
  ["edited", { changed: true }],
  ["denied", { allowed: false, status: "denied" }],
  ["expired", { allowed: false, status: "expired" }],
  ["pending", { allowed: false, status: "pending" }],
  ["cancel window", { allowed: false }],
  ["wrong status", { status: "denied" }],
  ["string permission", { allowed: "true" }],
  ["unknown change", { changed: undefined }],
  ["unknown pause", { paused: undefined }],
  ["missing permission", { allowed: undefined }],
  ["missing status", { status: undefined }],
];

async function prepare(url) {
  const workflow = JSON.parse(
    readFileSync(new URL("./invoice.json", import.meta.url), "utf8")
  );
  const ask = workflow.nodes.find((node) => node.name === "Ask");
  const credential = { id: "invoiceFixture", name: "Loopback" };
  workflow.id = "invoiceProbe0001";
  ask.parameters.url = url;
  ask.credentials = { httpHeaderAuth: credential };
  const credentials = [
    {
      ...credential,
      data: { name: "Authorization", value: "Bearer fixture" },
      type: "httpHeaderAuth",
    },
  ];
  // n8n must have the credential before it can bind it to the workflow.
  await importIntoN8n("credentials", credentials);
  await importIntoN8n("workflow", workflow);
  return workflow.id;
}

async function importIntoN8n(kind, value) {
  const file = `/home/node/${kind}.json`;
  writeFileSync(file, JSON.stringify(value), { flag: "wx" });
  await execute("n8n", [`import:${kind}`, `--input=${file}`]);
}

const calls = [];
const server = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
  }
  calls.push([
    request.method,
    request.url,
    request.headers.authorization,
    JSON.parse(body).action,
  ]);
  response.setHeader("Content-Type", "application/json");
  // One response array gives n8n one item per case in the same execution.
  response.end(
    JSON.stringify(cases.map(([id, fields]) => ({ ...yes, ...fields, id })))
  );
});

async function replay() {
  await promisify(server.listen.bind(server))(0, "127.0.0.1");
  try {
    const id = await prepare(
      `http://127.0.0.1:${server.address().port}/v1/requests`
    );
    const { stdout } = await execute("n8n", [
      "execute",
      `--id=${id}`,
      "--rawOutput",
    ]);
    // The CLI prints runner startup notices before the execution record.
    const result = JSON.parse(stdout.slice(stdout.indexOf('{\n  "data":')));
    assert.equal(result.status, "success");
    return result.data.resultData.runData;
  } finally {
    server.close();
  }
}

const run = await replay();
test("Ask submits one authenticated sample", () => {
  assert.deepEqual(calls, [
    ["POST", "/v1/requests", "Bearer fixture", "demo.invoice.preview"],
  ]);
});

function results(node, id) {
  return run[node]
    .flatMap((step) => step.data.main[0])
    .filter((item) => item.json.request_id === id)
    .map((item) => item.json.result);
}
for (const [id] of cases) {
  const preview = id === "unchanged";
  test(`${id} reaches only ${preview ? "Preview" : "Stop"}`, () => {
    assert.deepEqual(
      results("Preview", id),
      preview ? ["INV-42 · EUR 42.00 · preview only"] : []
    );
    assert.deepEqual(results("Stop", id), preview ? [] : ["No preview"]);
  });
}
