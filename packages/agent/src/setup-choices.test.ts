import { describe, expect, it } from "vitest";
import { addTomlHook } from "./setup-toml.js";
import { START } from "./test-login.js";
import {
  BIN,
  bareFiles,
  CLAUDE_PATH,
  connectedFiles,
  setupRun,
} from "./test-setup.js";
import { fakeFiles, SAVED_PATH } from "./test-system.js";
import { NPX_COMMAND } from "./version.js";

const SPEC = {
  command: "x hook codex",
  npx: false,
  timeout: 180,
  windows: false,
};
const PYTHON = "/home/ada/.local/bin/variantgate";

describe("the program the hook runs", () => {
  it("is npx when the installed one is not the copy running setup", async () => {
    const { out } = await setupRun(["codex", "--print"], connectedFiles(), {
      script: "/work/node_modules/@variantgate/agent/dist/bin.js",
    });

    expect(out[0]).toContain(`${NPX_COMMAND} hook codex`);
  });

  it("quotes a path with a quote in it for the shell", async () => {
    const files = fakeFiles({ "/opt/ada's/variantgate": BIN });

    const { out } = await setupRun(["claude-code", "--print"], files, {
      env: { PATH: "/opt/ada's" },
      script: "/opt/ada's/variantgate",
    });

    expect(JSON.parse(out[0] ?? "").hooks.PreToolUse[0].hooks[0].command).toBe(
      "'/opt/ada'\\''s/variantgate' hook claude-code"
    );
  });

  it("is npx when the shell would run another variantgate first", async () => {
    const files = connectedFiles({ [PYTHON]: "#!/usr/bin/python3" });

    const { out } = await setupRun(["codex", "--print"], files, {
      env: { PATH: "/home/ada/.local/bin:/usr/local/bin" },
    });

    expect(out[0]).toContain(`${NPX_COMMAND} hook codex`);
  });

  it("is the installed one by its full path, whatever PATH the agent has later", async () => {
    const files = fakeFiles({ "/opt/my tools/variantgate": BIN });

    const { out } = await setupRun(["codex", "--print"], files, {
      env: { PATH: "relative:/opt/my tools" },
      script: "/opt/my tools/variantgate",
    });

    expect(out[0]).toContain(
      `command = "'/opt/my tools/variantgate' hook codex"`
    );
  });

  it("gets more time through npx, which may have to fetch the package", async () => {
    const { out } = await setupRun(["codex", "--print"], fakeFiles(), {
      env: { VARIANTGATE_HOOK_WAIT: "300" },
    });

    expect(out[0]).toContain("timeout = 345");
  });

  it("waits less in Gemini CLI through npx, inside the same 150 s", async () => {
    const { out } = await setupRun(["gemini", "--print"], fakeFiles());

    expect(out[0]).toContain(
      `VARIANTGATE_GEMINI_HOOK_WAIT=100 ${NPX_COMMAND} hook gemini`
    );
  });
});

describe("what setup says about a hook that is there", () => {
  it("says a PermissionRequest hook gates only Claude Code's own questions", async () => {
    const hook = {
      hooks: [{ command: "variantgate hook claude-code" }],
      matcher: "*",
    };
    const settings = JSON.stringify({ hooks: { PermissionRequest: [hook] } });

    const { err, files } = await setupRun(
      ["claude-code"],
      connectedFiles({ [CLAUDE_PATH]: settings })
    );

    expect(err.join("\n")).toContain(
      "commands your allow rules permit run without asking"
    );
    expect(files.writes).toEqual([]);
  });

  it("leaves a Claude Code file alone that already gates Bash", async () => {
    const hook = {
      hooks: [{ command: "variantgate hook claude-code" }],
      matcher: "Bash",
    };
    const settings = JSON.stringify({ hooks: { PreToolUse: [hook] } });

    const { err, files } = await setupRun(
      ["claude-code"],
      connectedFiles({ [CLAUDE_PATH]: settings })
    );

    expect(files.writes).toEqual([]);
    expect(err.join("\n")).toContain(
      "Every shell command it runs now waits for a yes."
    );
  });

  it("suggests a try that runs a shell command, which the hook gates", async () => {
    const { err } = await setupRun(["gemini"]);

    expect(err.join("\n")).toContain(
      "ask Gemini CLI to run `echo hello` in the shell"
    );
  });
});

describe("setup with a saved key it cannot use", () => {
  it("logs in again when the saved key cannot be read", async () => {
    const files = bareFiles({ [SAVED_PATH]: "{ broken" });

    const { code, files: after } = await setupRun(["codex"], files);

    expect(code).toBe(0);
    expect(JSON.parse(after.stored.get(SAVED_PATH) ?? "").key).toBe(
      "gl_secret"
    );
  });

  it("names the flags it was given in the command to run again", async () => {
    const { err } = await setupRun(
      ["codex", "--name", "my box", "--no-browser"],
      bareFiles(),
      {
        replies: [START, [200, { status: "expired" }]],
      }
    );

    expect(err.at(-1)).toContain(
      '`variantgate setup codex --name "my box" --no-browser`'
    );
  });
});

describe("reading Codex hooks written other ways", () => {
  it("reads a quoted table name as the same table", () => {
    const text =
      '[[hooks."PreToolUse"]]\n[[hooks."PreToolUse".hooks]]\ncommand = "variantgate hook codex"\n';

    expect(addTomlHook(text, SPEC)).toEqual({
      note: expect.stringContaining('onFailure = "block"'),
      present: true,
    });
  });

  it("does not take an item of a multi-line array for a table", () => {
    const text =
      '[[hooks.PreToolUse]]\nargs = [\n  ["x"],\n  "]",\n]\n[[hooks.PreToolUse.hooks]]\ncommand = "variantgate hook codex"\n';

    expect(addTomlHook(text, SPEC)).toEqual({
      note: expect.stringContaining('onFailure = "block"'),
      present: true,
    });
  });
});

describe("setup with the key saved in a chosen folder", () => {
  it("says the agent must start with the same folder setting", async () => {
    const { err } = await setupRun(["codex"], bareFiles(), {
      env: { VARIANTGATE_CONFIG_DIR: "/home/ada/vg" },
    });

    expect(err.join("\n")).toContain(
      "Codex must start with the same VARIANTGATE_CONFIG_DIR for the hook to find it."
    );
  });

  it("says the same for XDG_CONFIG_HOME", async () => {
    const { err } = await setupRun(["codex"], bareFiles(), {
      env: { XDG_CONFIG_HOME: "/home/ada/cfg" },
    });

    expect(err.join("\n")).toContain("the same XDG_CONFIG_HOME");
  });
});
