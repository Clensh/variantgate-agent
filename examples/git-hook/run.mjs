import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";
import { withReviewer } from "../hook-replay.mjs";
import { trial } from "./trial.mjs";

function report({ head, pushed, received }) {
  assert.equal(received, pushed ? `${head} refs/heads/trial` : "");
  process.stdout.write(
    `Proposed ${head}\nLocal remote: ${received || "empty"}\n`
  );
}

const args = process.argv.slice(2);
if (!args.length) {
  const decisions = [
    { allowed: false, status: "denied" },
    { allowed: true, status: "approved" },
  ];
  const results = await Promise.all(
    decisions.map((decision) => withReviewer(decision, trial))
  );
  for (const [index, result] of results.entries()) {
    const { allowed, status } = decisions[index];
    process.stdout.write(`Simulated decision: ${status}\n`);
    assert.equal(result.pushed, allowed);
    report(result);
  }
} else if (args.length === 1 && args[0] === "--inbox") {
  process.stdout.write(
    "Check your inbox for example/approval-trial. Only a temporary local repository can receive the commit.\n"
  );
  const { env } = process;
  const result = await trial({
    VARIANTGATE_API_URL: env.VARIANTGATE_API_URL,
    VARIANTGATE_CONFIG_DIR:
      env.VARIANTGATE_CONFIG_DIR ||
      join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "variantgate"),
    VARIANTGATE_KEY: env.VARIANTGATE_KEY,
  });
  report(result);
  if (!result.pushed) {
    process.stderr.write(
      "Stopped. If no request arrived, check your connection and run node hooks/variantgate.mjs login.\n"
    );
    process.exitCode = 1;
  }
} else {
  process.stderr.write("Usage: node examples/git-hook/run.mjs [--inbox]\n");
  process.exitCode = 2;
}
