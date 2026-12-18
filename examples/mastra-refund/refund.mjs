import { createTool } from "@mastra/core/tools";
import { NotApprovedError } from "@variantgate/agent/errors";
import { z } from "zod";

export const sample = { euros: "25.00", order: "DEMO-42" };

export function refundTool(approvals, ledger) {
  return createTool({
    description: "Record one pretend refund in memory.",
    execute: async ({ order, euros }) => {
      let recorded = false;
      try {
        await approvals.guard(
          {
            action: "demo.refund",
            amount: euros,
            currency: "EUR",
            details: { order },
            summary: `Simulate a €${euros} refund for ${order} in memory`,
          },
          () => {
            ledger.push({ euros, order });
            recorded = true;
            return Promise.resolve("Recorded one simulated refund in memory");
          },
          { timeoutMs: 120_000 }
        );
        return "Recorded";
      } catch (error) {
        if (recorded) {
          return "Recorded but outcome unconfirmed. Do not retry.";
        }
        if (error instanceof NotApprovedError) {
          return "Blocked";
        }
        throw error;
      }
    },
    id: "demo-refund",
    inputSchema: z.object({
      euros: z.literal(sample.euros),
      order: z.literal(sample.order),
    }),
  });
}
