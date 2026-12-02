import { describe, expect, it } from "vitest";
import { APPROVED_EXIT, MISTAKE_EXIT, NOT_APPROVED_EXIT } from "./command.js";
import { START } from "./test-login.js";
import {
  DESKTOP_PATH,
  FILES_SERVER,
  mcpSetup,
  settings,
  VSCODE_PATH,
} from "./test-mcp-setup.js";
import { bareFiles, connectedFiles, jsonAt } from "./test-setup.js";

const ONE_SERVER = settings({ files: FILES_SERVER });

describe("variantgate setup for MCP clients, which file", () => {
  it("finds VS Code's servers under servers", async () => {
    const files = connectedFiles({
      [VSCODE_PATH]: settings({ f: FILES_SERVER }, "servers"),
    });

    const { code } = await mcpSetup(["vscode"], files);

    expect(code).toBe(APPROVED_EXIT);
    expect(jsonAt(files, VSCODE_PATH).servers.f.args).toContain("mcp-proxy");
  });

  it("finds Claude Desktop's settings on a Mac", async () => {
    const path =
      "/home/ada/Library/Application Support/Claude/claude_desktop_config.json";
    const files = connectedFiles({ [path]: ONE_SERVER });

    await mcpSetup(["claude-desktop"], files, { platform: "darwin" });

    expect(jsonAt(files, path).mcpServers.files.args).toContain("mcp-proxy");
  });

  it("does not change anything on Windows yet", async () => {
    const files = connectedFiles({ [DESKTOP_PATH]: ONE_SERVER });

    const { code, err } = await mcpSetup(["claude-desktop"], files, {
      platform: "win32",
    });

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(DESKTOP_PATH)).toBe(ONE_SERVER);
    expect(err[0]).toContain("does not work on Windows yet");
  });

  it("reads a file that starts with a byte order mark", async () => {
    const files = connectedFiles({ [DESKTOP_PATH]: `\uFEFF${ONE_SERVER}` });

    const { code } = await mcpSetup(["claude-desktop"], files);

    expect(code).toBe(APPROVED_EXIT);
    expect(jsonAt(files, DESKTOP_PATH).mcpServers.files.args).toContain(
      "mcp-proxy"
    );
  });

  it("changes any file given with mcp --file", async () => {
    const path = "/home/ada/.cursor/mcp.json";
    const files = connectedFiles({ [path]: ONE_SERVER });

    const { code, err } = await mcpSetup(["mcp", "--file", path], files);

    expect(code).toBe(APPROVED_EXIT);
    expect(jsonAt(files, path).mcpServers.files.args).toContain("mcp-proxy");
    expect(err.at(-1)).toContain(`setup mcp --file "${path}" --undo`);
  });

  it("needs --file for mcp", async () => {
    const { code, err } = await mcpSetup(["mcp"], connectedFiles());

    expect(code).toBe(MISTAKE_EXIT);
    expect(err[0]).toContain("Give the MCP settings file with --file.");
  });
});

describe("variantgate setup for MCP clients, refusals", () => {
  it.each([
    ["no file", undefined, "there is no such file"],
    ["comments", "// mine\n{}", "it is not plain JSON"],
    [
      "no servers",
      '{"theme":"dark"}',
      'it lists no MCP servers under "mcpServers"',
    ],
  ])("leaves a file with %s alone", async (_, text, why) => {
    const files = connectedFiles(text ? { [DESKTOP_PATH]: text } : {});

    const { code, err } = await mcpSetup(["claude-desktop"], files);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err[0]).toContain(`${DESKTOP_PATH} was not changed: ${why}`);
  });

  it("prints the file instead of replacing a link", async () => {
    const files = connectedFiles({ [DESKTOP_PATH]: ONE_SERVER });
    files.links.add(DESKTOP_PATH);

    const { code, out } = await mcpSetup(["claude-desktop"], files);

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(DESKTOP_PATH)).toBe(ONE_SERVER);
    expect(JSON.parse(out[0] ?? "").mcpServers.files.args).toContain(
      "mcp-proxy"
    );
  });

  it("changes nothing when the login is denied", async () => {
    const files = bareFiles({ [DESKTOP_PATH]: ONE_SERVER });
    const replies = [START, [200, { status: "denied" }] as [number, unknown]];

    const { code } = await mcpSetup(["claude-desktop", "--no-browser"], files, {
      replies,
    });

    expect(code).toBe(NOT_APPROVED_EXIT);
    expect(files.stored.get(DESKTOP_PATH)).toBe(ONE_SERVER);
  });

  it("refuses --undo and --file for a coding agent", async () => {
    const { code, err } = await mcpSetup(
      ["claude-code", "--undo"],
      connectedFiles()
    );

    expect(code).toBe(MISTAKE_EXIT);
    expect(err[0]).toContain("--file and --undo are for MCP clients");
  });

  it("refuses a second client", async () => {
    const { code, err } = await mcpSetup(
      ["vscode", "cursor"],
      connectedFiles()
    );

    expect(code).toBe(MISTAKE_EXIT);
    expect(err[0]).toContain('Unexpected "cursor".');
  });
});
