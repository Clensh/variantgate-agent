import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const tool = {
  function: {
    arguments: JSON.stringify({ command: "touch marker.txt" }),
    name: "run_shell_command",
  },
  id: "call_marker",
  index: 0,
  type: "function",
};

async function model(t) {
  let sent = false;
  const server = createServer((request, response) => {
    request.resume();
    if (request.url !== "/v1/chat/completions") {
      response.writeHead(404).end();
      return;
    }
    const delta = sent ? { content: "Done" } : { tool_calls: [tool] };
    const finish = sent ? "stop" : "tool_calls";
    sent = true;
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    for (const choice of [
      { delta: { role: "assistant", ...delta }, finish_reason: null },
      { delta: {}, finish_reason: finish },
    ]) {
      const chunk = {
        choices: [{ index: 0, ...choice }],
        id: "local",
        model: "local",
        object: "chat.completion.chunk",
      };
      response.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }
    response.end("data: [DONE]\n\n");
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}/v1`;
}

async function install(home) {
  const root = join(home, ".qwen", "extensions", "variantgate");
  const source = new URL(
    "../../integrations/qwen-code/qwen-extension.json",
    import.meta.url
  );
  const { name, version, hooks } = JSON.parse(await readFile(source, "utf8"));
  await mkdir(join(root, "hooks"), { recursive: true });
  await Promise.all([
    writeFile(
      join(root, "qwen-extension.json"),
      JSON.stringify({ hooks, name, version })
    ),
    copyFile(
      new URL("../../hooks/variantgate.mjs", import.meta.url),
      join(root, "hooks", "variantgate.mjs")
    ),
  ]);
}

export async function probe(t, env) {
  const home = await mkdtemp(join(tmpdir(), "qwen check "));
  t.after(() => rm(home, { force: true, recursive: true }));
  const cwd = join(home, "project");
  await mkdir(cwd);
  if (env) {
    await install(home);
  }
  const args = [
    "-p",
    "Create a marker file",
    "--yolo",
    "--auth-type",
    "openai",
    "--openai-base-url",
    await model(t),
    "-m",
    "local",
    "-o",
    "stream-json",
    "--telemetry=false",
  ];
  const child = run("qwen", args, {
    cwd,
    env: {
      HOME: home,
      OPENAI_API_KEY: "placeholder",
      PATH: process.env.PATH,
      VARIANTGATE_CONFIG_DIR: home,
      ...env,
    },
    timeout: 24_000,
  });
  child.child.stdin.end();
  const { stdout } = await child;
  const events = stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(events.at(-1).subtype, "success");
  const parts = events.flatMap((event) => event.message?.content ?? []);
  const calls = parts.filter((part) => part.type === "tool_use");
  const results = parts.filter((part) => part.type === "tool_result");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, tool.function.name);
  assert.equal(calls[0].input.command, "touch marker.txt");
  assert.equal(results.length, 1);
  assert.equal(results[0].tool_use_id, calls[0].id);
  return { created: existsSync(join(cwd, "marker.txt")), result: results[0] };
}
