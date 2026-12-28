import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const workflow = JSON.parse(
  readFileSync(new URL("./invoice.json", import.meta.url), "utf8")
);
const ask = workflow.nodes.find((node) => node.name === "Ask");

test("the imported example can only request a preview and display text", () => {
  assert.equal(workflow.active, false);
  assert.deepEqual(
    workflow.nodes.map((node) => node.type.split(".").at(-1)),
    ["manualTrigger", "httpRequest", "if", "set", "set", "stickyNote"]
  );
  assert.deepEqual(JSON.parse(ask.parameters.jsonBody), {
    action: "demo.invoice.preview",
    agent: "n8n-invoices",
    amount: "42.00",
    currency: "EUR",
    summary:
      "Show a preview of invoice INV-42 for EUR 42.00. Nothing will be sent.",
    ttl_seconds: 30,
    wait_seconds: 30,
  });
});

test("Ask takes its key from n8n and never follows a redirect", () => {
  assert.equal(ask.credentials, undefined);
  assert.equal(ask.parameters.url, "https://api.variantgate.com/v1/requests");
  assert.equal(ask.parameters.method, "POST");
  assert.equal(ask.parameters.authentication, "genericCredentialType");
  assert.equal(ask.parameters.genericAuthType, "httpHeaderAuth");
  assert.equal(ask.parameters.sendHeaders, undefined);
  assert.equal(ask.parameters.options.redirect.redirect.followRedirects, false);
});

test("only the true branch connects to Preview", () => {
  const edges = Object.entries(workflow.connections).flatMap(
    ([name, outputs]) =>
      outputs.main.flatMap((targets, index) =>
        targets.map((target) => [name, index, target.node])
      )
  );
  assert.deepEqual(edges, [
    ["Try one invoice", 0, "Ask"],
    ["Ask", 0, "Approved as written"],
    ["Approved as written", 0, "Preview"],
    ["Approved as written", 1, "Stop"],
  ]);
});
