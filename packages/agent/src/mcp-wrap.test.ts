import { expect, describe as group, it } from "vitest";
import {
  isProxied,
  proxyName,
  unwrapServers,
  wrapServers,
} from "./mcp-wrap.js";
import { describeLine } from "./setup-mcp.js";

const PROXY = { command: "/usr/local/bin/variantgate", prefix: [] };
const NOBODY = () => undefined;
const SERVER = { args: ["-y", "pkg"], command: "npx" };

group("putting MCP servers behind the proxy", () => {
  it.each([
    ["a remote server", { url: "https://mcp.example.com" }, "remote"],
    ["an http server", { command: "x", type: "http" }, "remote"],
    ["an entry with no command", { args: ["x"] }, "invalid"],
    ["args that are not words", { args: [1], command: "x" }, "invalid"],
    ["a server that is not an object", "npx pkg", "invalid"],
  ])("leaves %s alone", (_, entry, state) => {
    const { changed, lines, servers } = wrapServers(
      { s: entry },
      PROXY,
      NOBODY
    );

    expect(changed).toBe(0);
    expect(servers.s).toEqual(entry);
    expect(lines[0]?.state).toBe(state);
  });

  it("gives the proxy a name it accepts for any key", () => {
    const { servers } = wrapServers({ "My Files!": SERVER }, PROXY, NOBODY);

    expect((servers["My Files!"] as { args: string[] }).args).toContain(
      "My-Files-"
    );
  });

  it("never gives two servers the same name", () => {
    const taken = new Set(["files"]);

    expect(proxyName("files", taken)).toBe("files-2");
    expect(proxyName("files", taken)).toBe("files-3");
  });

  it("keeps a name a proxied server already uses", () => {
    const wrapped = {
      args: ["mcp-proxy", "--name", "files", "--", "x"],
      command: PROXY.command,
    };

    const { lines } = wrapServers(
      { files: SERVER, old: wrapped },
      PROXY,
      NOBODY
    );

    expect(lines.map((line) => line.state)).toEqual(["wrapped", "present"]);
    expect(lines[0]?.as).toBe("files-2");
  });

  it("names a server with no usable letters server", () => {
    expect(proxyName("!!", new Set())).toBe("server");
  });

  it("makes every tool ask when the known server lists no reads", () => {
    const lookup = () => ({ lookOnly: [], page: "https://variantgate.com/x" });

    const { servers } = wrapServers({ s: SERVER }, PROXY, lookup);

    expect((servers.s as { args: string[] }).args).not.toContain("--look-only");
  });
});

group("knowing the proxy and taking it out", () => {
  it.each([
    [
      "the installed command",
      "/usr/local/bin/variantgate",
      ["mcp-proxy", "--", "x"],
      true,
    ],
    [
      "npx with the package",
      "npx",
      [
        "-y",
        "https://variantgate.com/sdk/variantgate-agent-0.14.0.tgz",
        "mcp-proxy",
        "--",
        "x",
      ],
      true,
    ],
    ["another program's mcp-proxy", "other", ["mcp-proxy", "--", "x"], false],
    ["the command without mcp-proxy", "variantgate", ["login"], false],
  ])("tells %s", (_, command, args, expected) => {
    expect(isProxied(command, args)).toBe(expected);
  });

  it("leaves a proxy entry with nothing after -- alone", () => {
    const broken = { args: ["mcp-proxy", "--"], command: PROXY.command };

    const { changed, servers } = unwrapServers({ s: broken, t: "x" });

    expect(changed).toBe(0);
    expect(servers).toEqual({ s: broken, t: "x" });
  });
});

group("what setup says about each server", () => {
  it.each([
    [
      { as: "a-b", name: "a b", state: "wrapped" },
      'a b: asks before every tool call (as "a-b").',
    ],
    [{ name: "s", state: "unwrapped" }, "s: back on its own command."],
    [{ name: "s", state: "present" }, "s: already behind the proxy."],
    [
      { name: "s", state: "remote" },
      "s: left alone, a remote server the proxy cannot stand in front of.",
    ],
    [{ name: "s", state: "plain" }, "s: not behind the proxy, left alone."],
    [
      { name: "s", state: "invalid" },
      "s: left alone, it has no command to start.",
    ],
  ] as const)("describes %j", (line, expected) => {
    expect(describeLine(line)).toContain(expected);
  });
});
