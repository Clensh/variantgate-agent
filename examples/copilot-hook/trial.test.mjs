import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { withReviewer } from "../hook-replay.mjs";

const run = promisify(execFile);
const script = fileURLToPath(new URL("./trial.mjs", import.meta.url));
const offline = /Offline rehearsal/u;
const usage = /Usage/u;
const login = /node hooks\/variantgate.mjs login/u;
const nativeChecks = /still check its own rules/u;
const blocked = /hook blocked/u;
const approved = { allowed: true, paused: false, status: "approved" };

test("the default rehearsal ignores configured credentials", async () => {
  const env = {
    VARIANTGATE_API_URL: "https://invalid.invalid",
    VARIANTGATE_KEY: "unused",
  };
  const { stdout } = await run(process.execPath, [script], { env });
  assert.match(stdout, offline);
  assert.match(stdout, blocked);
});

test("a misspelled inbox option fails without sending", async () => {
  await assert.rejects(
    run(process.execPath, [script, "--inbx"], { env: {} }),
    usage
  );
});

test("a missing key gives the login command", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "trial-"));
  t.after(() => rm(home, { force: true, recursive: true }));
  const env = { HOME: home, VARIANTGATE_CONFIG_DIR: home };
  await assert.rejects(
    run(process.execPath, [script, "--inbox"], { env }),
    login
  );
});

function inbox(decision) {
  return withReviewer(decision, (env) =>
    run(process.execPath, [script, "--inbox"], { env })
  );
}

test("the live path requests only the fixed sample command", async () => {
  const { request } = await inbox(approved);
  assert.equal(request.action, "shell.run");
  assert.equal(
    request.summary,
    "Run the command: echo variantgate-copilot-trial"
  );
});

test("approval leaves Copilot's own checks in place", async () => {
  const { stdout } = await inbox(approved);
  assert.match(stdout, nativeChecks);
});

test("a pause blocks the approved sample", async () => {
  const { stdout } = await inbox({ ...approved, allowed: false, paused: true });
  assert.match(stdout, blocked);
});

test("reviewer notes stay out of terminal output", async () => {
  const { stdout } = await inbox({
    allowed: false,
    decision_note: "private",
    paused: false,
    status: "denied",
  });
  assert.match(stdout, blocked);
  assert.ok(!stdout.includes("private"));
});

test("the trial gives the reviewer the plugin's two-minute window", async () => {
  const { request } = await inbox(approved);
  // The runner adds a 30-second withdrawal margin to its decision window.
  assert.equal(request.ttl_seconds, 120 + 30);
});
