import { describe, expect, it } from "vitest";
import { APPROVED_EXIT } from "./command.js";
import {
  DESKTOP_PATH,
  FILES_PAGE,
  FILES_SERVER,
  mcpSetup,
  proxied,
  settings,
} from "./test-mcp-setup.js";
import { bareFiles, connectedFiles, jsonAt } from "./test-setup.js";

const READS = "read_text_file,list_directory";
const NOW = Date.parse("2026-11-21T10:00:00Z");

describe("variantgate setup claude-desktop", () => {
  it("puts each server behind the proxy, letting the known reads through", async () => {
    const files = connectedFiles({
      [DESKTOP_PATH]: settings({ files: FILES_SERVER }),
    });

    const { code, err } = await mcpSetup(["claude-desktop"], files);

    expect(code).toBe(APPROVED_EXIT);
    expect(jsonAt(files, DESKTOP_PATH).mcpServers.files).toEqual(
      proxied("files", FILES_SERVER, READS)
    );
    expect(err).toContain(
      `files: asks before each tool call, except 2 that only read (${FILES_PAGE}).`
    );
  });

  it("makes every tool of a server it does not know ask", async () => {
    const own = { args: ["serve"], command: "/opt/crm/mcp" };
    const files = connectedFiles({ [DESKTOP_PATH]: settings({ crm: own }) });

    await mcpSetup(["claude-desktop"], files);

    expect(jsonAt(files, DESKTOP_PATH).mcpServers.crm).toEqual(
      proxied("crm", own)
    );
  });

  it("keeps the file as it was beside it", async () => {
    const before = settings({ files: FILES_SERVER });
    const files = connectedFiles({ [DESKTOP_PATH]: before });

    await mcpSetup(["claude-desktop"], files);

    expect(files.stored.get(`${DESKTOP_PATH}.${NOW}.bak`)).toBe(before);
  });

  it("keeps the server's other settings and the rest of the file", async () => {
    const server = { ...FILES_SERVER, env: { TOKEN: "t" } };
    const before = JSON.stringify({
      globalShortcut: "x",
      mcpServers: { f: server },
    });
    const files = connectedFiles({ [DESKTOP_PATH]: before });

    await mcpSetup(["claude-desktop"], files);

    const after = jsonAt(files, DESKTOP_PATH);
    expect(after.globalShortcut).toBe("x");
    expect(after.mcpServers.f.env).toEqual({ TOKEN: "t" });
  });

  it("asks about every tool when the website cannot be reached", async () => {
    const files = connectedFiles({
      [DESKTOP_PATH]: settings({ files: FILES_SERVER }),
    });

    const { err } = await mcpSetup(["claude-desktop"], files, {
      catalog: new Error("offline"),
    });

    expect(jsonAt(files, DESKTOP_PATH).mcpServers.files).toEqual(
      proxied("files", FILES_SERVER)
    );
    expect(err[0]).toContain("so every tool will ask");
  });

  it("changes nothing a second time", async () => {
    const wrapped = proxied("files", FILES_SERVER, READS);
    const before = settings({ files: wrapped });
    const files = connectedFiles({ [DESKTOP_PATH]: before });

    const { code, err } = await mcpSetup(["claude-desktop"], files);

    expect(code).toBe(APPROVED_EXIT);
    expect(files.stored.get(DESKTOP_PATH)).toBe(before);
    expect(err).toContain(`Nothing to change in ${DESKTOP_PATH}.`);
  });

  it("puts the servers back with --undo", async () => {
    const before = settings({ files: proxied("files", FILES_SERVER, READS) });
    const files = connectedFiles({ [DESKTOP_PATH]: before });

    const { code } = await mcpSetup(["claude-desktop", "--undo"], files);

    expect(code).toBe(APPROVED_EXIT);
    expect(jsonAt(files, DESKTOP_PATH).mcpServers.files).toEqual(FILES_SERVER);
  });

  it("only prints the new file with --print", async () => {
    const before = settings({ files: FILES_SERVER });
    const files = bareFiles({ [DESKTOP_PATH]: before });

    const { out } = await mcpSetup(["claude-desktop", "--print"], files);

    expect(files.stored.get(DESKTOP_PATH)).toBe(before);
    expect(JSON.parse(out[0] ?? "").mcpServers.files).toEqual(
      proxied("files", FILES_SERVER, READS)
    );
  });
});
