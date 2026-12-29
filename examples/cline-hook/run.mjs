import assert from "node:assert/strict";
import { cases, inbox, simulate, withHook } from "./trial.mjs";

const args = process.argv.slice(2);
if (args.length === 0) {
  process.stdout.write("Simulated Cline calls and reviewer. No tool runs.\n");
  await withHook(async (invoke) => {
    const rows = await Promise.all(
      cases.map(async ([label, tool, decision, expected]) => {
        const { cancel, request } = await simulate(invoke, tool, decision);
        assert.equal(cancel, expected, label);
        return `${label} | ${request?.action ?? "no request"} | cancel=${cancel}\n`;
      })
    );
    process.stdout.write(rows.join(""));
  });
} else if (args.length === 1 && args[0] === "--inbox") {
  process.stdout.write(
    "Check your inbox for cat README.md in /demo/cline-trial. No command runs.\n"
  );
  const { cancel } = await withHook(inbox);
  process.stdout.write(`cancel=${cancel}\n`);
  if (cancel) {
    process.stderr.write(
      "Stopped. If no request arrived, check login and connectivity.\n"
    );
    process.exitCode = 1;
  }
} else {
  process.stderr.write("Usage: node examples/cline-hook/run.mjs [--inbox]\n");
  process.exitCode = 2;
}
