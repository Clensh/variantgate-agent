import { replay, scenarios, trial } from "./trial.mjs";

function show(label, { received }) {
  process.stdout.write(
    `${label.padEnd(10)} server received: ${received.map((call) => call.name).join(", ")}\n`
  );
}

const flags = process.argv.slice(2);
if (!flags.length) {
  process.stdout.write("Simulated reviews. No database or hosted inbox.\n");
  const results = await Promise.all(
    Array.from(scenarios.keys(), async (name) => [name, await replay(name)])
  );
  for (const [name, result] of results) {
    show(name, result);
  }
} else if (flags.length === 1 && flags[0] === "--inbox") {
  const { VARIANTGATE_KEY, VARIANTGATE_API_URL } = process.env;
  if (!VARIANTGATE_KEY || VARIANTGATE_API_URL) {
    process.stderr.write(
      "Set VARIANTGATE_KEY for https://variantgate.com/login?from=mcp-proxy-trial and unset VARIANTGATE_API_URL.\n"
    );
    process.exitCode = 2;
  } else {
    process.stdout.write(
      "Check your inbox for mcp.trial.execute_sql. No SQL will run.\n"
    );
    const result = await trial({ VARIANTGATE_KEY });
    show("inbox", result);
    if (result.refused) {
      process.stderr.write(
        "Query blocked. Check the decision and your key scope in VariantGate.\n"
      );
      process.exitCode = 1;
    }
  }
} else {
  process.stderr.write("Usage: node examples/mcp-proxy/run.mjs [--inbox]\n");
  process.exitCode = 2;
}
