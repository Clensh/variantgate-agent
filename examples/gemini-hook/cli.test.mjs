import assert from "node:assert/strict";
import { test } from "node:test";
import { probe } from "./probe.mjs";

const blocked =
  /Tool execution blocked: variantgate: No VariantGate agent key/u;
test("Gemini can create the marker without a hook", async (t) => {
  const { created, result } = await probe(t);
  assert.equal(result.status, "success");
  assert.equal(created, true);
});

test("Gemini reports the missing-key denial even when the process succeeds", async (t) => {
  const { created, result } = await probe(t, { extension: true });
  assert.equal(result.status, "error");
  assert.match(result.output, blocked);
  assert.equal(created, false);
});
