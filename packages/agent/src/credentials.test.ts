import { describe, expect, it } from "vitest";
import { main } from "./cli.js";
import { type Env, MISTAKE_EXIT } from "./command.js";
import { credentialsPath } from "./credentials.js";
import { APPROVED, fakeApi } from "./test-support.js";
import {
  fakeComputer,
  fakeFiles,
  fakeSystem,
  SAVED_PATH,
} from "./test-system.js";

const SAVED = JSON.stringify({
  api_url: "https://approvals.example.com",
  key: "gl_saved",
  key_id: "k1",
});
const SHELL_CALL = JSON.stringify({ tool_input: {}, tool_name: "Bash" });

/** Runs `argv` with `env` and the saved file holding `text`; says which key and API it used. */
async function used(argv: string[], env: Env, text?: string, failing = false) {
  const stored: Record<string, string> =
    text === undefined ? {} : { [SAVED_PATH]: text };
  const computer = fakeComputer(env, fakeFiles(stored, failing));
  const clients: [string, string][] = [];
  computer.io.client = (apiUrl, key) => {
    clients.push([apiUrl, key]);
    return fakeApi([APPROVED]).client;
  };
  computer.io.stdin = () => Promise.resolve(SHELL_CALL);
  const code = await main(argv, computer.io);
  return { clients, code, err: computer.err };
}

const WITHDRAW = ["withdraw", "r1"];

describe("which agent key a command uses", () => {
  it("VARIANTGATE_KEY wins over the saved key", async () => {
    const { clients } = await used(
      WITHDRAW,
      { VARIANTGATE_KEY: "gl_env" },
      SAVED
    );

    expect(clients).toEqual([["https://api.variantgate.com", "gl_env"]]);
  });

  it("uses the saved key, for its API, when VARIANTGATE_KEY is not set", async () => {
    const { clients } = await used(WITHDRAW, {}, SAVED);

    expect(clients).toEqual([["https://approvals.example.com", "gl_saved"]]);
  });

  it("uses the saved key when VARIANTGATE_API_URL names the same API", async () => {
    const env = { VARIANTGATE_API_URL: "https://approvals.example.com/" };

    const { clients } = await used(WITHDRAW, env, SAVED);

    expect(clients).toEqual([["https://approvals.example.com", "gl_saved"]]);
  });

  it("ignores a saved key made by another API", async () => {
    const env = { VARIANTGATE_API_URL: "https://api.variantgate.com" };

    const { clients, code, err } = await used(WITHDRAW, env, SAVED);

    expect([clients, code]).toEqual([[], MISTAKE_EXIT]);
    expect(err[0]).toContain(
      "The saved key is for https://approvals.example.com"
    );
  });

  const unusable: [string, string | undefined, boolean][] = [
    ["is not JSON", "{", false],
    ["holds no key", '{"api_url":"https://a.example"}', false],
    ["is not an object", "null", false],
    ["cannot be read", SAVED, true],
  ];

  it.each(unusable)(
    "a saved file that %s is an error",
    async (_why, text, failing) => {
      const { code, err } = await used(WITHDRAW, {}, text, failing);

      expect(code).toBe(MISTAKE_EXIT);
      expect(err[0]).toContain(`The key saved in ${SAVED_PATH} cannot be used`);
    }
  );
});

describe("which agent key a hook uses", () => {
  it.each(["claude-code", "codex", "gemini"])(
    "the %s hook uses the saved key when VARIANTGATE_KEY is not set",
    async (kind) => {
      const { clients } = await used(["hook", kind], {}, SAVED);

      expect(clients).toEqual([["https://approvals.example.com", "gl_saved"]]);
    }
  );

  it.each(["{", "[]"])(
    "a hook treats a saved file holding %s as no key",
    async (text) => {
      const { code, err } = await used(["hook", "codex"], {}, text);

      expect(code).toBe(MISTAKE_EXIT);
      expect(err[0]).toContain("No VariantGate agent key on this computer");
    }
  );

  it("a hook treats a saved file it cannot read as no key", async () => {
    const { err } = await used(["hook", "gemini"], {}, SAVED, true);

    expect(err[0]).toContain("No VariantGate agent key on this computer");
  });
});

describe("where the key is saved", () => {
  const places: [string, string, Env, string][] = [
    [
      "VARIANTGATE_CONFIG_DIR",
      "linux",
      { VARIANTGATE_CONFIG_DIR: "/etc/vg", XDG_CONFIG_HOME: "/x" },
      "/etc/vg/credentials.json",
    ],
    [
      "XDG_CONFIG_HOME",
      "linux",
      { XDG_CONFIG_HOME: "/x" },
      "/x/variantgate/credentials.json",
    ],
    ["the home folder", "darwin", {}, SAVED_PATH],
    [
      "APPDATA on Windows",
      "win32",
      { APPDATA: "/C/Roaming" },
      "/C/Roaming/variantgate/credentials.json",
    ],
    [
      "the roaming folder on Windows",
      "win32",
      {},
      "/home/ada/AppData/Roaming/variantgate/credentials.json",
    ],
  ];

  it.each(places)("follows %s", (_name, platform, env, path) => {
    const system = { ...fakeSystem(env), platform };

    expect(credentialsPath(system)).toBe(path);
  });
});
