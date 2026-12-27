import assert from "node:assert/strict";
import { test } from "node:test";
import { withReviewer } from "../hook-replay.mjs";
import { probe } from "./probe.mjs";

test("Qwen creates the marker without a hook", async (t) => {
  const { created, result } = await probe(t);
  assert.equal(result.is_error, false);
  assert.equal(created, true);
});

test("a missing agent key blocks the marker", async (t) => {
  const { created, result } = await probe(t, {});
  assert.equal(result.is_error, true);
  assert.ok(result.content.includes("No VariantGate agent key"));
  assert.equal(created, false);
});

for (const [scenario, decision] of [
  ["denial", { allowed: false, paused: false, status: "denied" }],
  ["paused workspace", { allowed: false, paused: true, status: "approved" }],
  ["approval", { allowed: true, paused: false, status: "approved" }],
]) {
  test(`Qwen respects the reviewer result under --yolo (${scenario})`, async (t) => {
    const { created, request, result } = await withReviewer(decision, (env) =>
      probe(t, env)
    );
    assert.equal(request.action, "shell.run");
    assert.ok(request.summary.includes("touch marker.txt"));
    assert.equal(result.is_error, !decision.allowed);
    assert.equal(created, decision.allowed);
  });
}
