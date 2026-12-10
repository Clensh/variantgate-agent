import { afterEach, describe, expect, it, vi } from "vitest";
import { variantgateToolApproval } from "./ai-sdk.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  fakeApi,
  WITHDRAWN,
} from "./test-support.js";

const TOOLS = { lookUpOrder: {}, refundOrder: {} };

function callOf(toolName: string, input: unknown = { orderId: "1182" }) {
  return { toolCall: { input, toolCallId: "call_1", toolName }, tools: TOOLS };
}

describe("AI SDK tool approval", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("lets a gated call run after a person approves it", async () => {
    const api = fakeApi([decision(), APPROVED]);
    const approve = variantgateToolApproval({
      client: api.client,
      tools: ["refundOrder"],
    });

    const status = await approve(callOf("refundOrder"));

    expect(status).toEqual({ type: "approved" });
    expect(api.calls[0]?.body).toMatchObject({
      action: "refundOrder",
      summary: 'refundOrder {"orderId":"1182"}',
    });
  });

  it("leaves tools that are not named to run as usual", async () => {
    const api = fakeApi([APPROVED]);
    const approve = variantgateToolApproval({
      client: api.client,
      tools: ["refundOrder"],
    });

    const status = await approve(callOf("lookUpOrder"));

    expect(status).toBeUndefined();
    expect(api.calls).toHaveLength(0);
  });

  it("denies a call that nobody approved in time, and says why", async () => {
    const api = fakeApi([decision(), WITHDRAWN]);
    const approve = variantgateToolApproval({
      client: api.client,
      timeoutSeconds: 5,
      tools: ["refundOrder"],
    });

    const status = await approve(callOf("refundOrder"));

    expect(status).toMatchObject({ type: "denied" });
    expect(status && "reason" in status && status.reason).toContain(
      "Not approved"
    );
  });

  it("denies a call a person approved only with changes", async () => {
    const api = fakeApi([decision(), APPROVED_WITH_CHANGES]);
    const approve = variantgateToolApproval({
      client: api.client,
      tools: ["refundOrder"],
    });

    const status = await approve(callOf("refundOrder"));

    expect(status).toMatchObject({ type: "denied" });
  });

  it("denies every call while a listed name matches no tool", async () => {
    const api = fakeApi([APPROVED]);
    const approve = variantgateToolApproval({
      client: api.client,
      tools: ["refundOrdr"],
    });

    const status = await approve(callOf("refundOrder"));

    expect(status).toMatchObject({ type: "denied" });
    expect(api.calls).toHaveLength(0);
  });

  it("denies a gated call when VariantGate cannot be reached", async () => {
    const api = fakeApi([decision()], [503]);
    const approve = variantgateToolApproval({
      client: api.client,
      tools: ["refundOrder"],
    });

    const status = await approve(callOf("refundOrder"));

    expect(status).toMatchObject({ type: "denied" });
  });

  it("denies a gated call when no key is set", async () => {
    vi.stubEnv("VARIANTGATE_KEY", "");
    const approve = variantgateToolApproval({ tools: ["refundOrder"] });

    const status = await approve(callOf("refundOrder"));

    expect(status).toMatchObject({ type: "denied" });
    expect(status && "reason" in status && status.reason).toContain(
      "VARIANTGATE_KEY"
    );
  });

  it("asks the API and key named in the environment when given no client", async () => {
    vi.stubEnv("VARIANTGATE_KEY", "gl_env");
    vi.stubEnv("VARIANTGATE_API_URL", "https://vg.example.com");
    const answers = [decision(), APPROVED];
    const urls: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      urls.push(String(url));
      return Promise.resolve(Response.json(answers[urls.length - 1]));
    });
    const approve = variantgateToolApproval({ tools: ["refundOrder"] });

    const status = await approve(callOf("refundOrder"));

    expect(status).toEqual({ type: "approved" });
    expect(urls[0]?.startsWith("https://vg.example.com/")).toBe(true);
  });

  it("still refuses a changed approval when reporting back fails", async () => {
    const api = fakeApi([decision(), APPROVED_WITH_CHANGES], [200, 200, 400]);
    const approve = variantgateToolApproval({
      client: api.client,
      tools: ["refundOrder"],
    });

    const status = await approve(callOf("refundOrder"));

    expect(status).toMatchObject({ type: "denied" });
    expect(api.calls).toHaveLength(3);
  });

  it("gates by name when the AI SDK passes no tool list", async () => {
    const api = fakeApi([decision(), APPROVED]);
    const approve = variantgateToolApproval({
      agent: "shop-bot",
      client: api.client,
      tools: ["refundOrder"],
    });

    const status = await approve({
      toolCall: { input: undefined, toolCallId: "c", toolName: "refundOrder" },
    });

    expect(status).toEqual({ type: "approved" });
    expect(api.calls[0]?.body).toMatchObject({ summary: "refundOrder " });
  });

  it("cuts a long input to a size the API accepts", async () => {
    const api = fakeApi([decision(), APPROVED]);
    const approve = variantgateToolApproval({
      client: api.client,
      tools: ["refundOrder"],
    });

    await approve(callOf("refundOrder", { note: "x".repeat(9000) }));

    const body = api.calls[0]?.body as { summary: string };
    expect(body.summary.length).toBeLessThanOrEqual(500);
  });
});
