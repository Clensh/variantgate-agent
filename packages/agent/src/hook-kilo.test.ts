import { describe, expect, it } from "vitest";
import { callTo, kilo, SHELL } from "./test-opencode.js";
import { APPROVED, decision, refusal } from "./test-support.js";

describe("the Kilo hook", () => {
  it("lets a command a person approved go ahead", async () => {
    const { answer, code } = await kilo([APPROVED]);

    expect(code).toBe(0);
    expect(answer).toEqual({ decision: "allow" });
  });

  it("blocks the call when a person denies", async () => {
    const { answer } = await kilo([decision({ status: "denied" })]);

    expect(answer.decision).toBe("deny");
  });

  it("blocks the call when the service cannot be reached", async () => {
    const { answer } = await kilo([refusal("internal")], [500]);

    expect(answer.decision).toBe("deny");
  });

  it("prints a no when it has no key, since the plugin reads only an answer", async () => {
    const { answer, code } = await kilo([APPROVED], [], SHELL, {
      VARIANTGATE_KEY: undefined,
    });

    expect(code).toBe(0);
    expect(answer.decision).toBe("deny");
  });

  it.each([
    "read",
    "grep",
    "task",
    "board_read",
    "cron_list",
    "kilo_local_recall",
  ])("lets %s, which only looks, go ahead without asking", async (tool) => {
    const { answer, api } = await kilo([], [], callTo(tool, {}));

    expect(answer).toEqual({ decision: "allow" });
    expect(api.calls).toEqual([]);
  });

  it("asks about cron_list when an MCP server called cron could make it", async () => {
    const call = callTo("cron_list", {}, ["cron"]);

    const { api } = await kilo([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({ action: "mcp.cron.list" });
  });

  it("blocks board_read without asking when the MCP servers are unknown", async () => {
    const { answer, api } = await kilo([], [], callTo("board_read", {}, null));

    expect(answer.decision).toBe("deny");
    expect(api.calls).toEqual([]);
  });

  it.each([
    "background_process",
    "cron_create",
    "schedule_wakeup",
    "board_post",
  ])("asks about %s, one of Kilo's tools that does something", async (tool) => {
    const { api } = await kilo([APPROVED], [], callTo(tool, {}));

    expect(api.calls[0]?.body).toMatchObject({ action: `tool.${tool}` });
  });

  it("names an MCP tool by the server Kilo is configured with", async () => {
    const call = callTo("my_shop_refund_order", { order: "A1" }, ["my.shop"]);

    const { api } = await kilo([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      action: "mcp.my%2Eshop.refund_order",
    });
  });

  it("names Kilo when its MCP servers could not be read", async () => {
    const call = callTo("github_delete_repo", {}, null);

    const { answer } = await kilo([APPROVED], [], call);

    expect(answer.reason).toContain("Kilo's MCP servers");
  });

  it("waits as long as VARIANTGATE_KILO_HOOK_WAIT says, not OpenCode's", async () => {
    const { api } = await kilo([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_KILO_HOOK_WAIT: "900",
      VARIANTGATE_OPENCODE_HOOK_WAIT: "60",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 930 });
  });

  it("never waits longer than a day, whatever the setting", async () => {
    const { api } = await kilo([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_KILO_HOOK_WAIT: "2592000",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 86_430 });
  });
});
