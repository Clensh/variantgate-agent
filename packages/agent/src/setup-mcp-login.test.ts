import { describe, expect, it } from "vitest";
import { APPROVED_EXIT, MISTAKE_EXIT } from "./command.js";
import { CONNECTED, START, UNKNOWN_CODE } from "./test-login.js";
import {
  DESKTOP_PATH,
  FILES_SERVER,
  mcpSetup,
  settings,
} from "./test-mcp-setup.js";
import { bareFiles, connectedFiles, jsonAt, NPX_SCRIPT } from "./test-setup.js";
import { VERSION } from "./version.js";

const ONE_SERVER = settings({ files: FILES_SERVER });

describe("variantgate setup for MCP clients, signing in", () => {
  it("keeps a server added to the file while signing in", async () => {
    const files = bareFiles({ [DESKTOP_PATH]: ONE_SERVER });
    const both = settings({ added: FILES_SERVER, files: FILES_SERVER });

    const { code } = await mcpSetup(["claude-desktop", "--no-browser"], files, {
      duringLogin: () => files.stored.set(DESKTOP_PATH, both),
      replies: CONNECTED,
    });

    expect(code).toBe(APPROVED_EXIT);
    expect(Object.keys(jsonAt(files, DESKTOP_PATH).mcpServers)).toEqual([
      "added",
      "files",
    ]);
  });

  it("says the proxy will not see a key that is only in this shell", async () => {
    const files = bareFiles({ [DESKTOP_PATH]: ONE_SERVER });

    const { err } = await mcpSetup(["claude-desktop"], files, {
      env: { VARIANTGATE_KEY: "gl_shell" },
    });

    expect(err.join("\n")).toContain(
      "Claude Desktop starts the proxy without this shell's VARIANTGATE_KEY"
    );
  });

  it("names the same file when it asks to run setup again", async () => {
    const path = "/home/ada/.cursor/mcp.json";
    const files = bareFiles({ [path]: ONE_SERVER });

    const { code, err } = await mcpSetup(
      ["mcp", "--file", path, "--no-browser"],
      files,
      {
        replies: [START, UNKNOWN_CODE],
      }
    );

    expect(code).toBe(MISTAKE_EXIT);
    expect(err.join("\n")).toContain(`setup mcp --file "${path}"\` again`);
  });

  it("keeps a server called __proto__", async () => {
    const text = `{"mcpServers":{"__proto__":${JSON.stringify(FILES_SERVER)}}}`;
    const files = connectedFiles({ [DESKTOP_PATH]: text });

    await mcpSetup(["claude-desktop"], files);

    const after = JSON.parse(files.stored.get(DESKTOP_PATH) ?? "");
    expect(Object.keys(after.mcpServers)).toEqual(["__proto__"]);
  });

  it("changes nothing when the file is gone after signing in", async () => {
    const files = bareFiles({ [DESKTOP_PATH]: ONE_SERVER });

    const { code, err } = await mcpSetup(
      ["claude-desktop", "--no-browser"],
      files,
      {
        duringLogin: () => files.stored.delete(DESKTOP_PATH),
        replies: CONNECTED,
      }
    );

    expect(code).toBe(MISTAKE_EXIT);
    expect(err.at(-1)).toContain("was not changed: there is no such file");
  });

  it("starts the proxy through npx when setup ran through npx", async () => {
    const files = connectedFiles({ [DESKTOP_PATH]: ONE_SERVER });

    await mcpSetup(["claude-desktop"], files, { script: NPX_SCRIPT });

    const entry = jsonAt(files, DESKTOP_PATH).mcpServers.files;
    expect(entry.command).toBe("npx");
    expect(entry.args[1]).toContain(`variantgate-agent-${VERSION}.tgz`);
  });
});
