import { ApprovalClient } from "@variantgate/agent";
import { refundTool, sample } from "./refund.mjs";

const key = process.env.VARIANTGATE_KEY;
if (!key) {
  throw new Error(
    "Set VARIANTGATE_KEY first or use npm test for local decisions."
  );
}
const client = new ApprovalClient({
  agent: "mastra-demo",
  apiUrl: "https://api.variantgate.com",
  key,
});
const ledger = [];
process.stdout.write(
  "Check your VariantGate inbox for DEMO-42. Waiting up to two minutes.\n"
);
try {
  const result = await refundTool(client, ledger).execute(sample);
  process.stdout.write(`${result} · simulated refunds: ${ledger.length}\n`);
} catch {
  process.stderr.write(
    "Could not confirm a decision. Check your key and inbox.\n"
  );
  process.exitCode = 1;
}
