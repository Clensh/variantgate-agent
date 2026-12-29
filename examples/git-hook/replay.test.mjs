import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { withReviewer } from "../hook-replay.mjs";
import { pushRequest } from "./request.mjs";
import { trial } from "./trial.mjs";

const run = promisify(execFile);
const badDestination = /standard GitHub/u;
const approved = { allowed: true, status: "approved" };
const url = "https://github.com/example/shop.git";
const oldHead = "a".repeat(40);
const newHead = "b".repeat(40);
const line = `HEAD ${newHead} refs/heads/main ${oldHead}\n`;

test("approval sends precisely the reviewed commit to a local bare repository", async () => {
  const { head, pushed, received, request } = await withReviewer(
    approved,
    trial
  );
  assert.equal(pushed, true);
  assert.equal(received, `${head} refs/heads/trial`);
  assert.equal(request.action, "git.push.branch");
  assert.deepEqual(request.details, {
    after: head,
    before: "0".repeat(40),
    ref: "refs/heads/trial",
    repository: "example/approval-trial",
  });
});

for (const [reason, decision] of [
  ["denial", { allowed: false, status: "denied" }],
  ["expiry", { allowed: false, status: "expired" }],
  ["pause", { allowed: false, paused: true, status: "approved" }],
  [
    "changed approval",
    { ...approved, approved_summary: "Use another branch", changed: true },
  ],
]) {
  test(`${reason} leaves the bare repository empty`, async () => {
    const result = await withReviewer(decision, trial);
    assert.equal(result.pushed, false);
    assert.equal(result.received, "");
  });
}

test("a missing key blocks the push", async () => {
  const result = await trial({});
  assert.equal(result.pushed, false);
  assert.equal(result.received, "");
});

test("an update shows both full object IDs without the local ref", () => {
  const request = pushRequest(url, line);
  assert.equal(
    request.summary,
    `Update example/shop refs/heads/main at ${newHead} (was ${oldHead})`
  );
});

for (const [label, input] of [
  ["multiple updates", line + line],
  ["deletion", line.replace(newHead, "0".repeat(40))],
  ["tag", line.replace("heads", "tags")],
  ["missing input", ""],
  ["truncated ID", line.replace(oldHead, "abc")],
  ["extra fields", line.replace("\n", " extra\n")],
  ["ambiguous branch", line.replace("main", "bad name")],
]) {
  test(`rejects ${label} before asking`, () => {
    assert.throws(() => pushRequest(url, input));
  });
}

for (const destination of [
  "https://user@github.com/example/shop",
  "https://github.com.example.org/example/shop",
  "../local",
  "git@github.com:example/..",
]) {
  test(`refuses unsupported remote ${destination}`, () => {
    assert.throws(() => pushRequest(destination, line), badDestination);
  });
}

async function invoke(args, env) {
  const file = fileURLToPath(new URL("./run.mjs", import.meta.url));
  try {
    const { stdout } = await run(process.execPath, [file, ...args], {
      env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, ...env },
    });
    return { code: 0, stdout };
  } catch (error) {
    return { code: error.code, stdout: error.stdout };
  }
}

test("the offline trial ignores configured credentials", async () => {
  const result = await withReviewer(null, (env) => invoke([], env), {
    expectRequest: false,
  });
  assert.equal(result.code, 0);
  assert.ok(result.stdout.includes("Local remote: empty"));
  assert.ok(result.stdout.includes("refs/heads/trial"));
});

test("inbox mode submits one branch and reports refusal", async () => {
  const result = await withReviewer(
    { allowed: false, status: "denied" },
    (env) => invoke(["--inbox"], env)
  );
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes("Local remote: empty"));
  assert.equal(result.request.agent, "git-pre-push");
});

test("extra options cannot trigger an inbox request", async () => {
  const result = await withReviewer(
    null,
    (env) => invoke(["--inbox", "extra"], env),
    { expectRequest: false }
  );
  assert.equal(result.code, 2);
});
