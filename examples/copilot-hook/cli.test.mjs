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
import { localModel } from "./local-model.mjs";

const refusal = /Denied by preToolUse hook: No VariantGate agent key/u;
const plugin = fileURLToPath(new URL("../../", import.meta.url));
const run = promisify(execFile);

async function probe(t, extraArgs) {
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
