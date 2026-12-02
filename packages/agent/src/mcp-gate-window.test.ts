import { describe, expect, it } from "vitest";
import { ARGS, gateWith, START, textOf } from "./test-mcp-gate.js";
import { APPROVED, decision, HELD, WITHDRAWN } from "./test-support.js";

const MINUTE = 60 * 1000;

describe("the MCP proxy's gate and a cancel window", () => {
  it("does not run a call still in its window when its wait is over", async () => {
    const { gate } = gateWith([HELD, WITHDRAWN], [], { waitSeconds: 0 });

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(textOf(ruling)).toContain(
      "was withdrawn: it would have gone ahead only at 10:10 UTC"
    );
  });

  it("withdraws the approval so it never goes ahead unattended", async () => {
    const { api, gate } = gateWith([HELD, WITHDRAWN], [], { waitSeconds: 0 });

    await gate.rule("delete_repository", ARGS);

    expect(api.calls.at(-1)?.url).toContain("/v1/requests/r1/withdraw");
  });

  it("asks anew when the same call comes back after a withdrawal", async () => {
    const { api, gate } = gateWith([HELD, WITHDRAWN, APPROVED], [], {
      waitSeconds: 0,
    });
    await gate.rule("delete_repository", ARGS);

    await gate.rule("delete_repository", ARGS);

    expect(
      api.calls.filter((call) => call.url.endsWith("/v1/requests"))
    ).toHaveLength(2);
  });

  it("refuses an approval the API kept in its window, without running it", async () => {
    const { gate } = gateWith([HELD], [], { waitSeconds: 0 });

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(textOf(ruling)).toContain(
      "Not approved: approved, but it goes ahead"
    );
  });

  it("keeps waiting inside the window, within its own wait", async () => {
    const { gate } = gateWith([HELD, APPROVED]);

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(ruling).toEqual({ pass: true, requestId: "r1" });
  });

  it("counts an approval's age from when its window ended", async () => {
    const late = decision({
      ...APPROVED,
      acts_at: "2026-11-13T10:20:00Z",
      decided_at: "2026-11-13T10:00:00Z",
    });
    const { gate } = gateWith([late], [], { now: () => START + 25 * MINUTE });

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(ruling).toEqual({ pass: true, requestId: "r1" });
  });
});
