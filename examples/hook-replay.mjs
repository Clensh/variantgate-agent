// Feed a synthetic tool event to the same executable the plugin ships.
// Only the decision service is simulated. Never execute the proposed command.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export async function invoke({ runner, kind, event }, env, timeout = 5000) {
  const child = run(process.execPath, [runner, "hook", kind], {
    env,
    timeout,
  });
  child.child.stdin.end(JSON.stringify(event));
  try {
    const { stdout, stderr } = await child;
    return { code: 0, stderr, stdout };
  } catch (error) {
    if (error.code !== 2) {
      throw error;
    }
    return { code: error.code, stderr: error.stderr, stdout: error.stdout };
  }
}

export async function withoutKey(plugin) {
  const home = await mkdtemp(join(tmpdir(), "plugin home "));
  try {
    return await invoke(plugin, { HOME: home, VARIANTGATE_CONFIG_DIR: home });
  } finally {
    await rm(home, { force: true, recursive: true });
  }
}

export function simulate(plugin, decision) {
  return withReviewer(decision, (env) => invoke(plugin, env));
}

export async function withReviewer(
  decision,
  runClient,
  { acceptOutcome = false, expectRequest = true } = {}
) {
  const calls = [];
  const server = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (part) => {
      body += part;
    });
    request.on("end", () => {
      if (
        !(
          acceptOutcome &&
          request.method === "POST" &&
          request.url === "/v1/requests/demo/outcome"
        )
      ) {
        calls.push({ body, method: request.method, path: request.url });
      }
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ changed: false, id: "demo", ...decision }));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const result = await runClient({
      VARIANTGATE_API_URL: `http://127.0.0.1:${server.address().port}`,
      VARIANTGATE_KEY: "offline-demo",
    });
    if (!expectRequest) {
      assert.equal(calls.length, 0, "Unexpected approval request");
      return result;
    }
    assert.equal(calls.length, 1, "Expected exactly one approval request");
    const [call] = calls;
    assert.equal(call.method, "POST");
    assert.equal(call.path, "/v1/requests");
    const request = JSON.parse(call.body);
    return { ...result, request };
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
