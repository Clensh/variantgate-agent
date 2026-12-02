import { describe, expect, it } from "vitest";
import { main } from "./cli.js";
import type { Env } from "./command.js";
import { CONNECTED, type Reply, START } from "./test-login.js";
import {
  type FakeFiles,
  fakeComputer,
  fakeFiles,
  SAVED_PATH,
} from "./test-system.js";
import { NPX_COMMAND } from "./version.js";

const NPX = NPX_COMMAND;
const NPX_SCRIPT = "/home/ada/.npm/_npx/4f2a/node_modules/.bin/variantgate";
const EXPIRED: Reply = [200, { status: "expired" }];

/** Logs in as started from `script`, and returns what it printed. */
async function printed(
  script: string,
  replies: Reply[] = CONNECTED,
  env: Env = {},
  files: FakeFiles = fakeFiles()
) {
  const computer = fakeComputer(env, files, replies);
  computer.io.script = script;
  await main(["login"], computer.io);
  return computer.err;
}

function saved(fields: Record<string, string>): FakeFiles {
  const before = {
    api_url: "https://api.variantgate.com",
    key: "gl_old",
    key_id: "k0",
  };
  return fakeFiles({ [SAVED_PATH]: JSON.stringify({ ...before, ...fields }) });
}

describe("what to type next", () => {
  it("is the npx form when the command came through npx", async () => {
    const err = await printed(NPX_SCRIPT);

    expect(err).toContain(
      `Try it: ${NPX} ask --action test.hello --summary "First request"`
    );
  });

  it("is the npx form on Windows too", async () => {
    const err = await printed(
      "C:\\Users\\ada\\AppData\\npm-cache\\_npx\\4f2a\\bin.js"
    );

    expect(err.some((line) => line.startsWith(`Try it: ${NPX} ask`))).toBe(
      true
    );
  });

  it("is plain variantgate for an API other than the hosted one", async () => {
    const err = await printed(NPX_SCRIPT, CONNECTED, {
      VARIANTGATE_API_URL: "https://approvals.example.com",
    });

    expect(err.some((line) => line.startsWith("Try it: variantgate ask"))).toBe(
      true
    );
  });

  it("says to log in again the same way", async () => {
    const err = await printed(NPX_SCRIPT, [START, EXPIRED]);

    expect(err.at(-1)).toContain(`Run \`${NPX} login\` again.`);
  });
});

describe("a key saved before", () => {
  it("is named, since it still works", async () => {
    const err = await printed("/bin/variantgate", CONNECTED, {}, saved({}));

    expect(err).toContain(
      "The key saved before (k0) still works; revoke it on your workspace's Agents page if you no longer need it."
    );
  });

  it.each([
    ["for another API", { api_url: "https://approvals.example.com" }],
    ["that is the same key", { key_id: "k1" }],
  ])("is not mentioned when it is %s", async (_name, fields) => {
    const err = await printed("/bin/variantgate", CONNECTED, {}, saved(fields));

    expect(err.join("\n")).not.toContain("saved before");
  });

  it("is not mentioned when the file could not be read, and the key is saved", async () => {
    const files = fakeFiles({ [SAVED_PATH]: "{" });

    const err = await printed("/bin/variantgate", CONNECTED, {}, files);

    expect(err.join("\n")).not.toContain("saved before");
    expect(JSON.parse(files.stored.get(SAVED_PATH) ?? "{}").key).toBe(
      "gl_secret"
    );
  });
});
