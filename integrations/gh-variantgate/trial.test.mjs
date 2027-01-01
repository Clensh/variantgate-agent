import assert from "node:assert/strict";
import { test } from "node:test";
import { unchanged } from "./trial.mjs";

const approval = {
  allowed: true,
  changed: false,
  paused: false,
  status: "approved",
};

for (const [label, change] of [
  ["edited", { changed: true }],
  ["paused", { paused: true }],
  ["unknown pause", { paused: undefined }],
  ["unknown changes", { changed: undefined }],
  ["pending", { status: "pending" }],
  ["denied", { status: "denied" }],
  ["cancel window", { allowed: false }],
  ["malformed allowed", { allowed: "true" }],
]) {
  test(`the trial withholds the result for ${label}`, () => {
    assert.equal(
      unchanged({
        status: 0,
        stdout: JSON.stringify({ ...approval, ...change }),
      }),
      false
    );
  });
}

test("a failed runner cannot authorize a result", () => {
  assert.equal(
    unchanged({ status: 1, stdout: JSON.stringify(approval) }),
    false
  );
});

test("a broken reply cannot authorize a result", () => {
  assert.equal(unchanged({ status: 0, stdout: "{" }), false);
});
