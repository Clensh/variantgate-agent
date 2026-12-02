import { describe, expect, it } from "vitest";
import { ApprovalApiError } from "./errors.js";
import { decision, fakeApi } from "./test-support.js";
import type { Preview } from "./types.js";

const SEND = { action: "database.delete", summary: "Delete 3 test users" };
const SQL: Preview = {
  kind: "sql",
  rows_affected: 3,
  statement: "DELETE FROM users WHERE email LIKE '%@test.example'",
};

describe("asking with a preview", () => {
  it("sends the preview as it was given", async () => {
    const api = fakeApi([decision()]);

    await api.client.ask({ ...SEND, preview: SQL });

    expect(api.calls[0]?.body).toMatchObject({ preview: SQL });
  });

  it("leaves the field out when there is no preview", async () => {
    const api = fakeApi([decision()]);

    await api.client.ask(SEND);

    expect(api.calls[0]?.body).not.toHaveProperty("preview");
  });

  it("refuses a preview over the limits without calling the API", async () => {
    const api = fakeApi([decision()]);
    const preview: Preview = { kind: "diff", patch: "" };

    const asked = api.client.ask({ ...SEND, preview });

    await expect(asked).rejects.toBeInstanceOf(ApprovalApiError);
    await expect(asked).rejects.toMatchObject({ code: "invalid_request" });
    expect(api.calls).toHaveLength(0);
  });
});
