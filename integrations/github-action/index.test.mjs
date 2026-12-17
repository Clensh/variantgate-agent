import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inputsOf, run } from "./index.mjs";

const PENDING = {
  allowed: false,
  changed: false,
  id: "r1",
  paused: false,
  status: "pending",
};
const APPROVED = {
  ...PENDING,
  allowed: true,
  approved_summary: "Deploy abc",
  decided_by: "ana@example.com",
  status: "approved",
};
const WRONG_KEY_SAID = /::error::Nothing was approved: invalid agent key/u;
const DENIED_SAID = /::error::Not approved\. A person denied/u;
const ALLOWED_TRUE = /allowed=true/u;
const ALLOWED_FALSE = /allowed=false/u;

/** A fake API: each call gets the next [status, body] and is recorded. */
function fakeApi(answers) {
  const calls = [];
  const fetch = (url, init) => {
    calls.push({
      body: init.body && JSON.parse(init.body),
      method: init.method,
      url,
    });
    const [status, body] = answers.shift();
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { calls, fetch };
}

/** A step's environment with GitHub's output file, and its log. */
function step(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "vg-action-"));
  const output = join(dir, "out");
  writeFileSync(output, "");
  const env = {
    GITHUB_OUTPUT: output,
    INPUT_ACTION: "deploy.production",
    INPUT_KEY: "vg_secret",
    INPUT_SUMMARY: "Deploy abc",
    ...extra,
  };
  const lines = [];
  const io = {
    log: (line) => lines.push(line),
    now: () => 0,
    sleep: () => Promise.resolve(),
  };
  return { env, io, lines, outputs: () => readFileSync(output, "utf8") };
}

test("an approval passes the step and sets allowed=true", async () => {
  const s = step();
  const api = fakeApi([
    [200, PENDING],
    [200, APPROVED],
  ]);

  const code = await run(s.env, { ...s.io, fetch: api.fetch });

  assert.equal(code, 0);
  assert.match(s.outputs(), ALLOWED_TRUE);
});

test("a denial fails the step and says so", async () => {
  const s = step();
  const api = fakeApi([[200, { ...PENDING, status: "denied" }]]);

  const code = await run(s.env, { ...s.io, fetch: api.fetch });

  assert.equal(code, 1);
  assert.match(s.lines.join("\n"), DENIED_SAID);
  assert.match(s.outputs(), ALLOWED_FALSE);
});

test("a wrong key fails at once, without asking again", async () => {
  const s = step();
  const api = fakeApi([[401, { error: { message: "invalid agent key" } }]]);

  const code = await run(s.env, { ...s.io, fetch: api.fetch });

  assert.equal(code, 1);
  assert.equal(api.calls.length, 1);
  assert.match(s.lines.join("\n"), WRONG_KEY_SAID);
});

test("a busy API is asked again, and an approval after that still counts", async () => {
  const s = step();
  const api = fakeApi([
    [503, {}],
    [200, APPROVED],
  ]);

  assert.equal(await run(s.env, { ...s.io, fetch: api.fetch }), 0);
});

test("an API that stays down fails the step", async () => {
  const s = step();
  const api = fakeApi(Array.from({ length: 5 }, () => [502, {}]));

  assert.equal(await run(s.env, { ...s.io, fetch: api.fetch }), 1);
  assert.equal(api.calls.length, 5);
});

test("the log never shows who decided", async () => {
  const s = step();
  const api = fakeApi([[200, APPROVED]]);

  await run(s.env, { ...s.io, fetch: api.fetch });

  assert.equal(s.lines.join("\n").includes("ana@example.com"), false);
});

test("the key is masked in the log before anything is asked", async () => {
  const s = step();
  const api = fakeApi([[200, APPROVED]]);

  await run(s.env, { ...s.io, fetch: api.fetch });

  assert.equal(s.lines[0], "::add-mask::vg_secret");
});

test("hyphenated inputs are read the way GitHub names them", () => {
  assert.equal(inputsOf({ "INPUT_TTL-SECONDS": "600" })["ttl-seconds"], "600");
});

test("the request asks with the step's action, summary and time limit", async () => {
  const s = step({ "INPUT_TTL-SECONDS": "600" });
  const api = fakeApi([[200, APPROVED]]);

  await run(s.env, { ...s.io, fetch: api.fetch });

  const { body, url } = api.calls[0];
  assert.equal(url, "https://api.variantgate.com/v1/requests");
  assert.deepEqual(
    [body.action, body.summary, body.ttl_seconds, body.wait_seconds],
    ["deploy.production", "Deploy abc", 600, 0]
  );
});
