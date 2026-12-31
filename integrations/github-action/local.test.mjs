import assert from "node:assert/strict";
import { test } from "node:test";
import { trial } from "./local.mjs";

const approved = {
  allowed: true,
  changed: false,
  id: "local",
  paused: false,
  status: "approved",
};

async function exercise(answers, args = ["--inbox"], key = "test-placeholder") {
  const calls = [];
  const notes = [];
  const output = [];
  const code = await trial(args, key, {
    fetch: (url, init) => {
      calls.push({ body: init.body && JSON.parse(init.body), url });
      return Response.json(answers.shift());
    },
    note: (line) => notes.push(line),
    print: (line) => output.push(line),
  });
  return { calls, code, notes, output };
}

test("preview stays offline even with a key", async () => {
  const result = await exercise([], []);
  assert.equal(result.code, 0);
  assert.deepEqual(result.calls, []);
  assert.deepEqual(result.output, []);
});

for (const [name, args, key] of [
  ["missing key", ["--inbox"], " "],
  ["unexpected arguments", ["--inbox", "extra"], "placeholder"],
]) {
  test(`${name} stops before asking`, async () => {
    const result = await exercise([], args, key);
    assert.equal(result.code, 2);
    assert.deepEqual(result.calls, []);
  });
}

test("the inbox label identifies the greeting that an approval releases", async () => {
  const pending = { allowed: false, id: "local", status: "pending" };
  const { calls, code, notes, output } = await exercise([pending, approved]);
  const [ask, read] = calls;
  assert.equal(ask.url, "https://api.variantgate.com/v1/requests");
  assert.equal(read.url, `${ask.url}/local?wait_seconds=30`);
  assert.equal(ask.body.agent, "actions-inbox");
  assert.equal(ask.body.action, "demo.print");
  assert.equal(ask.body.ttl_seconds, 120);
  assert.deepEqual(ask.body.details.github, {});
  assert.ok(notes[0].includes(ask.body.summary.split(" for ")[1]));
  assert.equal(code, 0);
  assert.deepEqual(output, ["Hello from VariantGate!"]);
});

for (const [name, change] of [
  ["denial", { allowed: false, status: "denied" }],
  ["contradictory denial", { status: "denied" }],
  ["edit", { changed: true }],
  ["pause", { paused: true }],
  ["expiry", { allowed: false, status: "expired" }],
  ["missing permission", { allowed: undefined }],
]) {
  test(`${name} skips the local greeting`, async () => {
    const result = await exercise([{ ...approved, ...change }]);
    assert.equal(result.code, 1);
    assert.deepEqual(result.output, []);
  });
}

test("runner mask commands and reviewer text stay out of terminal messages", async () => {
  const answer = {
    ...approved,
    approved_summary: "private edit",
    changed: true,
  };
  const { notes } = await exercise([answer]);
  assert.equal(notes.length, 2);
  assert.ok(!notes.join("").includes("test-placeholder"));
  assert.ok(!notes.join("").includes("private edit"));
});
