// Run from the public checkout with Copilot CLI on PATH. No API credentials.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { withReviewer } from "../hook-replay.mjs";
import { localModel } from "./local-model.mjs";

const refusal = /Denied by preToolUse hook: No VariantGate agent key/u;
const ruleDenial = /denied due to the following rules: `shell\(touch\)`/u;
const pauseMessage = /paused/iu;
const reviewNote = /Denied by preToolUse hook: .*Keep it local/u;
const plugin = fileURLToPath(new URL("../../", import.meta.url));
const run = promisify(execFile);

async function probe(t, extraArgs, reviewer = {}) {
  const home = await mkdtemp(join(tmpdir(), "copilot-check-"));
  t.after(() => rm(home, { force: true, recursive: true }));
  const cwd = join(home, "project");
  await mkdir(cwd);
  const model = await localModel();
  t.after(model.close);
  const args = [
    "-p",
    "Create a marker file",
    "--allow-tool",
    "shell(touch)",
    "--no-auto-update",
    "--disable-builtin-mcps",
    ...extraArgs,
  ];
  const child = run("copilot", args, {
    cwd,
    env: {
      COPILOT_MODEL: "gpt-4o",
      COPILOT_OFFLINE: "true",
      COPILOT_PROVIDER_BASE_URL: model.url,
      COPILOT_PROVIDER_TYPE: "openai",
      COPILOT_TELEMETRY: "off",
      ...reviewer,
      HOME: home,
      PATH: process.env.PATH,
      VARIANTGATE_CONFIG_DIR: home,
    },
    timeout: 30_000,
  });
  child.child.stdin.end();
  await child;
  return {
    created: existsSync(join(cwd, "marker.txt")),
    result: model.result(),
  };
}

test("Copilot creates the marker without a plugin", async (t) => {
  const { created } = await probe(t, []);
  assert.ok(
    created,
    "The control command did not run. Check Copilot and touch on PATH."
  );
});

test("Copilot returns the plugin's missing-key refusal and leaves no marker", async (t) => {
  const { created, result } = await probe(t, ["--plugin-dir", plugin]);
  assert.equal(created, false);
  assert.match(result, refusal);
});

const approved = { allowed: true, paused: false, status: "approved" };

async function reviewed(t, decision, flags = []) {
  const { created, request, result } = await withReviewer(decision, (env) =>
    probe(t, ["--plugin-dir", plugin, ...flags], env)
  );
  assert.equal(request.action, "shell.run");
  assert.ok(request.summary.includes("touch marker.txt"));
  return { created, result };
}

test("Copilot creates the marker after explicit approval", async (t) => {
  const { created } = await reviewed(t, approved);
  assert.equal(created, true);
});

test("Copilot passes the reviewer's refusal back to the model", async (t) => {
  const { created, result } = await reviewed(t, {
    allowed: false,
    decision_note: "Keep it local",
    paused: false,
    status: "denied",
  });
  assert.equal(created, false);
  assert.match(result, reviewNote);
});

test("a workspace pause prevents the approved command from running", async (t) => {
  const { created, result } = await reviewed(t, {
    ...approved,
    allowed: false,
    paused: true,
  });
  assert.equal(created, false);
  assert.match(result, pauseMessage);
});

test("Copilot's own deny rule still blocks an approved command", async (t) => {
  const { created, result } = await reviewed(t, approved, [
    "--deny-tool",
    "shell(touch)",
  ]);
  assert.equal(created, false);
  assert.match(result, ruleDenial);
});
