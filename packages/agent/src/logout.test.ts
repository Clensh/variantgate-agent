import { describe, expect, it } from "vitest";
import { main } from "./cli.js";
import { APPROVED_EXIT } from "./command.js";
import { fakeComputer, fakeFiles, SAVED_PATH } from "./test-system.js";

/** Runs `variantgate logout` with the saved file holding `text`, if any. */
async function logout(text?: string) {
  const files = fakeFiles(text === undefined ? {} : { [SAVED_PATH]: text });
  const computer = fakeComputer({}, files);
  const code = await main(["logout"], computer.io);
  return { ...computer, code, files };
}

const SAVED = JSON.stringify({
  api_url: "https://a.example",
  key: "gl_s",
  key_id: "k1",
});

describe("variantgate logout", () => {
  it("deletes the saved key", async () => {
    const { code, files } = await logout(SAVED);

    expect(code).toBe(APPROVED_EXIT);
    expect(files.stored.size).toBe(0);
  });

  it("says which key to revoke, and where", async () => {
    const { err } = await logout(SAVED);

    expect(err.at(-1)).toContain(
      "revoke key k1 on the Agents page of your workspace"
    );
  });

  it("deletes a saved file it cannot read, without naming a key", async () => {
    const { err, files } = await logout("{");

    expect(files.stored.size).toBe(0);
    expect(err.at(-1)).toContain("revoke the key on the Agents page");
  });

  it("says so when no key is saved", async () => {
    const { code, err } = await logout();

    expect(code).toBe(APPROVED_EXIT);
    expect(err).toEqual([
      `No agent key is saved in ${SAVED_PATH}. Nothing to do.`,
    ]);
  });

  it("does not call the API", async () => {
    const { calls } = await logout(SAVED);

    expect(calls).toEqual([]);
  });
});
