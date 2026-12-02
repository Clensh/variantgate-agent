import { describe, expect, it } from "vitest";
import { CATALOG_URL, fetchCatalog, packageOf } from "./mcp-catalog.js";
import { CATALOG, FILES_PAGE } from "./test-mcp-setup.js";
import { fakeSystem } from "./test-system.js";

describe("which server a command starts", () => {
  it.each([
    ["npx", ["-y", "@playwright/mcp@latest"], "@playwright/mcp"],
    ["npx", ["chrome-devtools-mcp@1.13.0"], "chrome-devtools-mcp"],
    ["npx", ["-y", "--package=@a/b@2", "b-cli"], "@a/b"],
    ["C:\\Program Files\\nodejs\\npx.cmd", ["-y", "pkg"], "pkg"],
    [
      "uvx",
      ["mcp-server-git==2026.11.18", "--repository", "x"],
      "mcp-server-git",
    ],
    [
      "uvx",
      ["--from", "redis-mcp-server@0.5.1", "redis-mcp-server"],
      "redis-mcp-server",
    ],
    [
      "docker",
      [
        "run",
        "-i",
        "--rm",
        "-e",
        "TOKEN",
        "ghcr.io/github/github-mcp-server:v1",
      ],
      "ghcr.io/github/github-mcp-server",
    ],
    [
      "docker",
      ["run", "grafana/mcp-grafana@sha256:ab", "-t", "stdio"],
      "grafana/mcp-grafana",
    ],
    ["docker", ["run", "-i"], undefined],
    ["docker", ["run", "--cpus", "2", "img"], undefined],
    ["npx", [], undefined],
    ["npx", ["-p", "a", "-p", "b", "cli"], undefined],
    ["uvx", ["--with", "redis-mcp-server", "my-server"], undefined],
    [
      "uvx",
      ["--from=redis-mcp-server==0.5.1", "redis-mcp-server"],
      "redis-mcp-server",
    ],
    ["/opt/bin/mcp-server-git", ["--repository", "x"], "mcp-server-git"],
  ])("reads %s %j as %s", (command, args, expected) => {
    expect(packageOf(command, args)).toBe(expected);
  });
});

function answering(body: unknown, status = 200) {
  const system = fakeSystem();
  system.fetch = (url) =>
    String(url) === CATALOG_URL
      ? Promise.resolve(Response.json(body, { status }))
      : Promise.reject(new Error("wrong url"));
  return system;
}

describe("the list of known servers", () => {
  it("finds a server by its package, whatever its version", async () => {
    const lookup = await fetchCatalog(answering(CATALOG));

    expect(
      lookup?.("npx", ["@modelcontextprotocol/server-filesystem@2.4.0", "/x"])
    ).toEqual({
      lookOnly: ["read_text_file", "list_directory"],
      page: FILES_PAGE,
    });
  });

  it.each([
    ["a failed answer", CATALOG, 500],
    ["no server list", {}, 200],
  ])("is not used after %s", async (_, body, status) => {
    expect(await fetchCatalog(answering(body, status))).toBeUndefined();
  });

  it.each([
    [
      "a page on another site",
      { command: ["npx", "x"], lookOnly: [], page: "https://evil.example/x" },
    ],
    [
      "a tool name that starts with -",
      { command: ["npx", "x"], lookOnly: ["-x"], page: FILES_PAGE },
    ],
    ["no command", { command: [], lookOnly: [], page: FILES_PAGE }],
    [
      "a program that starts any server",
      { command: ["python", "-m", "x"], lookOnly: [], page: FILES_PAGE },
    ],
    [
      "a command it cannot read",
      { command: ["npx", "--with", "x"], lookOnly: [], page: FILES_PAGE },
    ],
    ["an entry that is not an object", null],
  ])("skips %s and keeps the others", async (_, bad) => {
    const lookup = await fetchCatalog(
      answering({ servers: [bad, ...CATALOG.servers] })
    );

    expect(lookup?.("npx", ["x"])).toBeUndefined();
    expect(
      lookup?.("npx", ["@modelcontextprotocol/server-filesystem"])?.page
    ).toBe(FILES_PAGE);
  });

  it("knows no server listed twice", async () => {
    const twice = { servers: [...CATALOG.servers, ...CATALOG.servers] };
    const lookup = await fetchCatalog(answering(twice));

    expect(
      lookup?.("npx", ["@modelcontextprotocol/server-filesystem"])
    ).toBeUndefined();
  });

  it("knows no server from a command it cannot read", async () => {
    const lookup = await fetchCatalog(answering(CATALOG));

    expect(
      lookup?.("npx", [
        "--registry",
        "x",
        "@modelcontextprotocol/server-filesystem",
      ])
    ).toBeUndefined();
  });
});
