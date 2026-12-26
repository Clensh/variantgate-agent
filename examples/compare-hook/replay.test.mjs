import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, replay } from "./cases.mjs";

const NO_KEY = /No VariantGate agent key/u;
const HEADER = /client +unconfigured +denied +paused +edited +approved/u;
const CODEX = /codex +exit 2 +deny +deny +deny +context/u;
const APPROVAL = /Approved by/u;
const USAGE = /Usage/u;
const script = fileURLToPath(new URL("./run.mjs", import.meta.url));
const run = promisify(execFile);

for (const [kind, yes, no, missing] of [
  ["claude-code", "allow", "deny", "exit 2"],
  ["codex", "context", "deny", "exit 2"],
  ["gemini", "allow", "deny", "exit 2"],
  ["cursor", "allow", "deny", "exit 2"],
  ["copilot", "silent", "deny", "deny"],
  ["cline", "cancel=false", "cancel=true", "cancel=true"],
  ["qwen-code", "allow", "deny", "exit 2"],
]) {
  for (const [scenario, expected] of [
    ["denied", no],
    ["paused", no],
    ["edited", no],
    ["approved", yes],
  ]) {
    test(`${kind} reports ${expected} when the request is ${scenario}`, async () => {
      const result = await replay(kind, scenario);
      assert.equal(result.request.action, "shell.run");
      assert.ok(result.request.summary.includes("git push origin main"));
      assert.equal(result.code, 0);
      assert.equal(describe(result), expected);
    });
  }
  test(`${kind} refuses without credentials`, async () => {
    const result = await replay(kind, "unconfigured");
    assert.equal(describe(result), missing);
    assert.match(result.stderr + result.stdout, NO_KEY);
  });
}

test("the summary compares all seven clients in the same column order", async () => {
  const { stdout } = await run(process.execPath, [script]);
  assert.match(stdout, HEADER);
  assert.match(stdout, CODEX);
  assert.equal(stdout.trim().split("\n").length, 10);
});

test("the detailed view preserves the actual Codex approval output", async () => {
  const { stdout } = await run(process.execPath, [script, "codex", "approved"]);
  const { hookSpecificOutput } = JSON.parse(JSON.parse(stdout).stdout);
  assert.match(hookSpecificOutput.additionalContext, APPROVAL);
  assert.equal(hookSpecificOutput.permissionDecision, undefined);
});

test("a custom command cannot replace a scenario", async () => {
  await assert.rejects(
    run(process.execPath, [script, "cursor", "echo test"]),
    USAGE
  );
});
