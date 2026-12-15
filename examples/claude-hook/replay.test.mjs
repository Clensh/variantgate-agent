import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { simulate, withoutKey } from "../hook-replay.mjs";

const runner = fileURLToPath(
  new URL(
    "../../integrations/claude-code/hooks/variantgate.mjs",
    import.meta.url
  )
);
const plugin = {
  event: {
    hook_event_name: "PreToolUse",
    tool_input: { command: "git push" },
    tool_name: "Bash",
  },
  kind: "claude-code",
  runner,
};
const approved = { allowed: true, paused: false, status: "approved" };

function answer({ code, stdout }) {
  assert.equal(code, 0);
  const { hookSpecificOutput } = JSON.parse(stdout);
  assert.equal(hookSpecificOutput.hookEventName, "PreToolUse");
  return hookSpecificOutput;
}

test("an explicit approval allows the proposed shell command", async () => {
  const result = await simulate(plugin, approved);

  assert.equal(result.request.action, "shell.run");
  assert.ok(result.request.summary.includes(plugin.event.tool_input.command));
  assert.equal(answer(result).permissionDecision, "allow");
});

test("Claude receives the reason for a refusal", async () => {
  const result = await simulate(plugin, {
    allowed: false,
    decision_note: "Keep it local",
    paused: false,
    status: "denied",
  });

  const output = answer(result);
  assert.equal(output.permissionDecision, "deny");
  assert.ok(output.permissionDecisionReason.includes("Keep it local"));
});

test("a pause blocks a previously approved push", async () => {
  const result = await simulate(plugin, {
    ...approved,
    allowed: false,
    paused: true,
  });

  assert.equal(answer(result).permissionDecision, "deny");
});

test("a settings write also needs approval", async () => {
  const event = {
    hook_event_name: "PreToolUse",
    tool_input: { content: "{}", file_path: ".claude/settings.json" },
    tool_name: "Write",
  };
  const result = await simulate(
    { ...plugin, event },
    {
      allowed: false,
      paused: false,
      status: "denied",
    }
  );

  assert.equal(result.request.action, "file.write");
  assert.equal(answer(result).permissionDecision, "deny");
});

test("a missing key blocks with exit 2 and a local login command", async () => {
  const { code, stderr } = await withoutKey(plugin);

  assert.equal(code, 2);
  assert.ok(stderr.includes(`node "${runner}" login`));
  assert.ok(!stderr.includes("npx"));
});
