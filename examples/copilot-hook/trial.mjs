// Feed a fixed preToolUse event to the public plugin. No command executor.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { simulate } from "../hook-replay.mjs";

const runner = fileURLToPath(
  new URL("../../hooks/variantgate.mjs", import.meta.url)
);
const event = {
  toolArgs: { command: "echo variantgate-copilot-trial" },
  toolName: "bash",
};

async function trial(args) {
  if (args.length === 0) {
    process.stdout.write("Offline rehearsal. A local reviewer will decline.\n");
    return (
      await simulate(
        { event, kind: "copilot", runner },
        {
          allowed: false,
          paused: false,
          status: "denied",
        }
      )
    ).stdout;
  }
  if (args.length !== 1 || args[0] !== "--inbox") {
    throw new Error("Usage: node examples/copilot-hook/trial.mjs [--inbox]");
  }
  process.stdout.write(
    "Check your configured inbox for echo variantgate-copilot-trial. Workspace rules may answer first.\n"
  );
  const child = spawnSync(process.execPath, [runner, "hook", "copilot"], {
    encoding: "utf8",
    env: { ...process.env, VARIANTGATE_COPILOT_HOOK_WAIT: "120" },
    input: JSON.stringify(event),
    timeout: 150_000,
  });
  if (child.status !== 0) {
    throw new Error(
      "Hook failed. Check the plugin checkout and inbox history."
    );
  }
  return child.stdout;
}

function explain(output) {
  if (output === "") {
    return "The hook returned no objection. Copilot would still check its own rules.";
  }
  const answer = JSON.parse(output);
  if (answer.permissionDecision !== "deny") {
    throw new Error("Unexpected hook response.");
  }
  if (answer.permissionDecisionReason?.startsWith("No VariantGate agent key")) {
    throw new Error("No key. Run node hooks/variantgate.mjs login first.");
  }
  return "The hook blocked the call. For a live request, check History for the decision or verify your connection.";
}

try {
  const output = await trial(process.argv.slice(2));
  process.stdout.write(`${explain(output)}\n`);
  if (process.argv.length === 2) {
    process.stdout.write(
      "To send one real sample without executing it, see https://variantgate.com/docs/integrations/copilot-cli?utm_source=github&utm_medium=example&utm_campaign=copilot_trial#inbox-trial\n"
    );
  }
} catch (error) {
  process.stderr.write(
    error instanceof SyntaxError
      ? "Invalid hook response.\n"
      : `${error.message}\n`
  );
  process.exitCode = 1;
}
