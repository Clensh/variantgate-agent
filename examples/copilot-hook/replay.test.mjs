import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { simulate, withoutKey } from "../hook-replay.mjs";

const runner = fileURLToPath(
  new URL("../../hooks/variantgate.mjs", import.meta.url)
);

const event = {
  toolArgs: { command: "git push", description: "Publish the branch" },
  toolName: "bash",
};

const plugin = { event, kind: "copilot", runner };
async function replay(decision) {
  const { code, stdout, request } = await simulate(plugin, decision);
  assert.equal(code, 0);
  assert.equal(request.action, "shell.run");
  assert.ok(request.summary.includes(event.toolArgs.command));
  return stdout;
}
test("a refusal returns a deny with the reviewer's reason", async () => {
  const output = await replay({
    allowed: false,
    decision_note: "Keep it local",
    paused: false,
    status: "denied",
  });

  const answer = JSON.parse(output);
  assert.equal(answer.permissionDecision, "deny");
  assert.ok(answer.permissionDecisionReason.includes("Keep it local"));
});

test("explicit approval prints nothing so Copilot still checks its rules", async () => {
  const output = await replay({
    allowed: true,
    paused: false,
    status: "approved",
  });

  assert.equal(output, "");
});

test("a workspace pause blocks even a previously approved push", async () => {
  const output = await replay({
    allowed: false,
    paused: true,
    status: "approved",
  });

  assert.equal(JSON.parse(output).permissionDecision, "deny");
});

test("a missing key blocks the call and points to this runner for login", async () => {
  const { code, stdout } = await withoutKey(plugin);
  assert.equal(code, 0);
  const answer = JSON.parse(stdout);
  assert.equal(answer.permissionDecision, "deny");
  assert.ok(answer.permissionDecisionReason.includes(`node "${runner}" login`));
  assert.ok(!answer.permissionDecisionReason.includes("npx"));
});
