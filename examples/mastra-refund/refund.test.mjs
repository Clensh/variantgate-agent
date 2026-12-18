import assert from "node:assert/strict";
import { test } from "node:test";
import { ApprovalClient } from "@variantgate/agent";
import { refundTool, sample } from "./refund.mjs";

const yes = {
  allowed: true,
  changed: false,
  paused: false,
  status: "approved",
};

function trial(decision, failReport = false) {
  const ledger = [];
  const calls = [];
  const client = new ApprovalClient({
    agent: "mastra-demo",
    apiUrl: "https://example.invalid",
    fetch: (url, init) => {
      calls.push({ body: JSON.parse(init.body), path: new URL(url).pathname });
      if (failReport && calls.length === 2) {
        return Promise.resolve(
          Response.json(
            { error: { code: "invalid_request", message: "Fixture refusal" } },
            { status: 422 }
          )
        );
      }
      return Promise.resolve(
        Response.json({ allowed: false, id: "demo", ...decision })
      );
    },
    key: "fixture",
  });
  const run = () => refundTool(client, ledger).execute(sample);
  return { calls, ledger, run };
}

test("an explicit yes records the exact amount once and reports success", async () => {
  const { run, ledger, calls } = trial(yes);
  assert.equal(await run(), "Recorded");
  assert.deepEqual(ledger, [sample]);
  assert.equal(calls[0].path, "/v1/requests");
  assert.equal(calls[0].body.amount, sample.euros);
  assert.equal(calls[0].body.currency, "EUR");
  assert.equal(calls[0].body.details.order, sample.order);
  assert.equal(calls[1].path, "/v1/requests/demo/outcome");
  assert.equal(calls[1].body.outcome, "succeeded");
});

for (const [name, decision] of Object.entries({
  denial: { status: "denied" },
  expiry: { status: "expired" },
  pause: { ...yes, allowed: false, paused: true },
})) {
  test(`A workspace decision ending in ${name} leaves the ledger empty`, async () => {
    const { run, ledger, calls } = trial(decision);
    assert.equal(await run(), "Blocked");
    assert.deepEqual(ledger, []);
    assert.equal(calls.length, 1);
  });
}

test("a cut to €5 blocks the original €25 and reports failure", async () => {
  const { run, ledger, calls } = trial({
    ...yes,
    approved_amount: "5.00",
    approved_summary: "Simulate €5 only",
    changed: true,
  });
  assert.equal(await run(), "Blocked");
  assert.deepEqual(ledger, []);
  assert.equal(calls[1].body.outcome, "failed");
});

test("a failed outcome report preserves the receipt and warns against retrying", async () => {
  const { run, ledger } = trial(yes, true);
  assert.ok((await run()).includes("Do not retry"));
  assert.deepEqual(ledger, [sample]);
});
