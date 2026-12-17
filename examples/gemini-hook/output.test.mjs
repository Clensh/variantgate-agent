import assert from "node:assert/strict";
import { test } from "node:test";
import { probe } from "./probe.mjs";

const deny = `echo '{"decision":"deny","reason":"marker check"}'`;

function check(t, script, matcher = "^run_shell_command$") {
  const command = `touch started; ${script}`;
  const hooks = [{ command, name: "marker-check", type: "command" }];
  return probe(t, { hooks: { BeforeTool: [{ hooks, matcher }] } });
}

test("A Bash matcher misses the Gemini shell tool", async (t) => {
  const run = await check(t, deny, "^Bash$");
  assert.equal(run.started, false);
  assert.equal(run.created, true);
});

for (const script of [
  deny,
  `echo debug >&2; ${deny}`,
  "echo 'marker check' >&2; exit 2",
]) {
  test(`Gemini blocks the command for: ${script}`, async (t) => {
    const run = await check(t, script);
    assert.equal(run.started, true);
    assert.equal(run.result.status, "error");
    assert.equal(
      run.result.output.trim(),
      "Tool execution blocked: marker check"
    );
    assert.equal(run.created, false);
  });
}

// Characterization of 0.74.0. A stricter CLI may safely fail these assertions.
for (const script of [
  `echo debug; ${deny}`,
  "echo '{broken'",
  "exit 2",
  "echo stop >&2; exit 1",
]) {
  test(`Gemini runs the command despite: ${script}`, async (t) => {
    const run = await check(t, script);
    assert.equal(run.started, true);
    assert.equal(run.result.status, "success");
    assert.equal(run.created, true);
  });
}
