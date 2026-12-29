import { fileURLToPath } from "node:url";
import { pushRequest } from "./request.mjs";

async function updates() {
  let text = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > 4096) {
      throw new Error("Too much Git input. Push one branch at a time.");
    }
  }
  return text;
}

try {
  const [, , remote, url, ...extra] = process.argv;
  if (!(remote && url) || extra.length) {
    throw new Error("Run this as a Git pre-push hook.");
  }
  const { summary, details } = pushRequest(url, await updates());
  const runner = new URL("../../hooks/variantgate.mjs", import.meta.url);
  process.argv = [
    process.execPath,
    fileURLToPath(runner),
    "ask",
    "--agent",
    "git-pre-push",
    "--action",
    "git.push.branch",
    "--summary",
    summary,
    "--details",
    JSON.stringify(details),
    "--timeout",
    "120",
  ];
  await import(runner.href);
} catch (error) {
  process.stderr.write(`Push stopped. ${error.message}\n`);
  process.exitCode = 2;
}
