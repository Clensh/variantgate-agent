/** Try the actual approval step without a runner or repository secret. */
import { randomUUID } from "node:crypto";
import { run } from "./index.mjs";

const START =
  "https://variantgate.com/login?from=actions-inbox&utm_source=github&utm_medium=cli&utm_campaign=actions_inbox";
const GREETING = "Hello from VariantGate!";

export async function trial(args, key, io) {
  if (args.length === 0) {
    io.note("Offline preview • demo.print • print a greeting • 120 seconds");
    io.note("Run node --test trial.test.mjs for six simulated decisions.");
    io.note(`Create a dedicated test key under Agents at ${START}`);
    io.note("Set VARIANTGATE_KEY and run node local.mjs --inbox.");
    return 0;
  }
  if (args.length !== 1 || args[0] !== "--inbox" || !key?.trim()) {
    io.note("Use node local.mjs --inbox with VARIANTGATE_KEY set.");
    return 2;
  }
  const label = randomUUID().slice(0, 8);
  const env = {
    INPUT_ACTION: "demo.print",
    INPUT_AGENT: "actions-inbox",
    INPUT_KEY: key.trim(),
    INPUT_SUMMARY: `Print a local greeting for trial ${label}`,
    "INPUT_TTL-SECONDS": "120",
  };
  const code = await run(env, {
    fetch: io.fetch,
    // GitHub interprets add-mask. A terminal would print the key verbatim.
    log: () => undefined,
    onAsked: () =>
      io.note(`Find trial ${label} at https://variantgate.com/inbox`),
  });
  if (code === 0) {
    io.print(GREETING);
  } else {
    io.note("Greeting skipped. Check the decision, key and connection.");
  }
  return code;
}

if (import.meta.main) {
  process.exitCode = await trial(
    process.argv.slice(2),
    process.env.VARIANTGATE_KEY,
    {
      note: (line) => process.stderr.write(`${line}\n`),
      print: (line) => process.stdout.write(`${line}\n`),
    }
  );
}
