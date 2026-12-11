import { describe, expect, it } from "vitest";
import { type Io, main } from "./cli.js";
import {
  type FakeFiles,
  fakeFiles,
  fakeSystem,
  SAVED_PATH,
} from "./test-system.js";
import { NPX_COMMAND } from "./version.js";

const NPX_SCRIPT = "/home/ada/.npm/_npx/4f2a/node_modules/.bin/variantgate";
const PLUGIN_RUNNER =
  "/home/ada/.claude/plugins/cache/vg/hooks/variantgate.mjs";
const LEADS_WITH_SAVED_KEY =
  /^This call was not run: The saved key is for https:\/\/staging/u;
const STAGING_KEY = JSON.stringify({
  api_url: "https://staging.example.com",
  key: "gl_staging",
  key_id: "k1",
});

/** Runs the Copilot hook started from `script` with no usable key; its reason. */
async function reason(
  env: Record<string, string> = {},
  files?: FakeFiles,
  script = NPX_SCRIPT
) {
  const out: string[] = [];
  const io: Io = {
    ...fakeSystem({ VARIANTGATE_CONFIG_DIR: "/nowhere", ...env }, files),
    run: () => Promise.resolve(0),
    script,
    stderr: () => undefined,
    stdin: () => Promise.resolve('{"toolName":"bash","toolArgs":"{}"}'),
    stdout: (line) => out.push(line),
  };
  await main(["hook", "copilot"], io);
  return String(JSON.parse(out[0] ?? "{}").permissionDecisionReason);
}

describe("a hook with no key", () => {
  it("names the npx login when it came through npx, where variantgate is not on the PATH", async () => {
    expect(await reason()).toContain(`\`${NPX_COMMAND} login\``);
  });

  it("names the plugin's own runner from a plugin, so the login downloads nothing", async () => {
    const said = await reason({}, undefined, PLUGIN_RUNNER);

    expect(said).toContain(`\`node "${PLUGIN_RUNNER}" login\``);
  });

  it("names the plugin's own runner for a self-hosted API too, where variantgate is not on the PATH either", async () => {
    const said = await reason(
      { VARIANTGATE_API_URL: "https://approvals.example.com" },
      undefined,
      PLUGIN_RUNNER
    );

    expect(said).toContain(`node "${PLUGIN_RUNNER}" login`);
  });

  it("links to a free sign-up counted for its agent", async () => {
    expect(await reason()).toContain(
      "https://variantgate.com/login?from=hook-copilot"
    );
  });

  it("says to make the key on the Agents page, since the sign-in page hands out none", async () => {
    expect(await reason()).toContain("make a key on the Agents page");
  });

  it("keeps the general reason for a self-hosted API, which has its own site", async () => {
    const said = await reason({
      VARIANTGATE_API_URL: "https://approvals.example.com",
    });

    expect(said).not.toContain("variantgate.com/login");
  });

  it("leads with a key saved for another API instead of saying there is none", async () => {
    const files = fakeFiles({ [SAVED_PATH]: STAGING_KEY });

    const said = await reason(
      {
        VARIANTGATE_API_URL: "https://api.variantgate.com",
        VARIANTGATE_CONFIG_DIR: "",
      },
      files
    );

    expect(said).toMatch(LEADS_WITH_SAVED_KEY);
  });
});
