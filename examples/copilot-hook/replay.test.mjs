// Feed a synthetic preToolUse event to the same executable the plugin ships.
// Only the decision service is simulated. Never execute the proposed command.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const runner = fileURLToPath(
  new URL("../../hooks/variantgate.mjs", import.meta.url)
);
const run = promisify(execFile);
const event = {
  toolArgs: { command: "git push", description: "Publish the branch" },
  toolName: "bash",
};

async function replay(decision) {
  const calls = [];
  const server = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (part) => {
      body += part;
    });
    request.on("end", () => {
      calls.push({ body, method: request.method, path: request.url });
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ changed: false, id: "demo", ...decision }));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const child = run(process.execPath, [runner, "hook", "copilot"], {
      env: {
        VARIANTGATE_API_URL: `http://127.0.0.1:${server.address().port}`,
        VARIANTGATE_KEY: "offline-demo",
      },
      timeout: 5000,
    });
    child.child.stdin.end(JSON.stringify(event));
    const { stdout } = await child;
    assert.equal(calls.length, 1);
    const [call] = calls;
    assert.equal(call.method, "POST");
    assert.equal(call.path, "/v1/requests");
    const request = JSON.parse(call.body);
    assert.equal(request.action, "shell.run");
    assert.ok(request.summary.includes(event.toolArgs.command));
    return stdout;
  } finally {
    server.close();
    server.closeAllConnections();
  }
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
  const home = await mkdtemp(join(tmpdir(), "copilot home "));
  try {
    const child = run(process.execPath, [runner, "hook", "copilot"], {
      env: { HOME: home, VARIANTGATE_CONFIG_DIR: home },
      timeout: 5000,
    });
    child.child.stdin.end(JSON.stringify(event));
    const { stdout } = await child;

    const answer = JSON.parse(stdout);
    assert.equal(answer.permissionDecision, "deny");
    assert.ok(
      answer.permissionDecisionReason.includes(`node "${runner}" login`)
    );
    assert.ok(!answer.permissionDecisionReason.includes("npx"));
  } finally {
    await rm(home, { force: true, recursive: true });
  }
});
