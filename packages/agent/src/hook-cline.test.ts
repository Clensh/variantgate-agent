import { describe, expect, it } from "vitest";
import { callTo, cline, SHELL } from "./test-cline.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  OUT_OF_SCOPE,
  refusal,
} from "./test-support.js";

describe("the Cline hook", () => {
  it("lets a command a person approved go ahead", async () => {
    const { answer, code } = await cline([APPROVED]);

    expect(code).toBe(0);
    expect(answer).toEqual({ cancel: false });
  });

  it("stops the task when a person denies, with the reason", async () => {
    const { answer } = await cline([
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(answer.cancel).toBe(true);
    expect(answer.errorMessage).toContain("denied (Not on main)");
  });

  it("stops the task on an approval with changes", async () => {
    const { answer } = await cline([APPROVED_WITH_CHANGES]);

    expect(answer.cancel).toBe(true);
  });

  it("stops the task when the service cannot be reached", async () => {
    const { answer } = await cline([refusal("internal")], [500]);

    expect(answer.cancel).toBe(true);
    expect(answer.errorMessage).toContain("Could not reach");
  });

  it("stops the task when the agent key may not ask about the call", async () => {
    const { answer } = await cline([OUT_OF_SCOPE], [403]);

    expect(answer.cancel).toBe(true);
  });

  it("stops the task when nobody answered in time", async () => {
    const { answer } = await cline([decision({ status: "expired" })]);

    expect(answer.cancel).toBe(true);
  });

  it("stops the task when it cannot read the call", async () => {
    const { answer, api } = await cline([APPROVED], [], { hookName: "x" });

    expect(answer.cancel).toBe(true);
    expect(api.calls).toEqual([]);
  });

  it.each(["read_files", "search_codebase", "ask_question", "submit_and_exit"])(
    "lets %s, which only looks, go ahead without asking",
    async (name) => {
      const { answer, api } = await cline([], [], callTo(name, { files: [] }));

      expect(answer).toEqual({ cancel: false });
      expect(api.calls).toEqual([]);
    }
  );

  it("waits 75 seconds by default, ignoring a wait set for other clients", async () => {
    const { api } = await cline([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_HOOK_WAIT: "600",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 105 });
  });

  it("never waits past Cline's 120 seconds, whatever the setting", async () => {
    const { api } = await cline([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_CLINE_HOOK_WAIT: "300",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 120 });
  });

  it("follows its own wait setting", async () => {
    const { api } = await cline([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_CLINE_HOOK_WAIT: "50",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 80 });
  });
});

describe("the Cline hook without a key", () => {
  it("stops the task, since Cline runs a call whose hook fails", async () => {
    const { answer, code } = await cline([], [], SHELL, {
      VARIANTGATE_CONFIG_DIR: "/nowhere",
      VARIANTGATE_KEY: undefined,
    });

    expect(code).toBe(0);
    expect(answer.cancel).toBe(true);
  });
});
