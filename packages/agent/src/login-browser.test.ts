import { describe, expect, it } from "vitest";
import { main } from "./cli.js";
import { APPROVED_EXIT, type Env, MISTAKE_EXIT } from "./command.js";
import { CONNECTED, LINK, login, started } from "./test-login.js";
import { fakeComputer, fakeFiles } from "./test-system.js";

/** Runs the login on `platform` with `env`, and returns what it started. */
async function launchedOn(
  platform: string,
  env: Env = {},
  args: string[] = []
) {
  const computer = fakeComputer(env, fakeFiles(), CONNECTED);
  computer.io.platform = platform;

  await main(["login", ...args], computer.io);

  return computer.system.launched;
}

describe("opening the browser", () => {
  const opens: [string, Env, string[]][] = [
    ["darwin", {}, ["open", LINK]],
    ["win32", {}, ["cmd", "/c", "start", '""', LINK]],
    ["linux", { DISPLAY: ":0" }, ["xdg-open", LINK]],
    ["linux", { WAYLAND_DISPLAY: "wayland-0" }, ["xdg-open", LINK]],
  ];

  it.each(opens)("opens the link on %s", async (platform, env, command) => {
    expect(await launchedOn(platform, env)).toEqual([command]);
  });

  it("does not try on Linux without a display", async () => {
    expect(await launchedOn("linux", {})).toEqual([]);
  });

  it("does not try on a system it does not know", async () => {
    expect(await launchedOn("aix", { DISPLAY: ":0" })).toEqual([]);
  });

  it("does not try with --no-browser", async () => {
    expect(await launchedOn("darwin", {}, ["--no-browser"])).toEqual([]);
  });

  it("goes on when the browser cannot be opened", async () => {
    const computer = fakeComputer({ DISPLAY: ":0" }, fakeFiles(), CONNECTED);
    computer.io.launch = () => {
      throw new Error("spawn xdg-open ENOENT");
    };

    expect(await main(["login"], computer.io)).toBe(APPROVED_EXIT);
  });

  it("never hands a link with shell characters to a program", async () => {
    const odd = started({ verification_url: "https://x.example/&calc" });

    const { system } = await login([odd, ...CONNECTED.slice(1)]);

    expect(system.launched).toEqual([]);
  });

  it("without a link, says to type the code on the connect page", async () => {
    const bare = started({ verification_url: null as unknown as string });

    const { err, system } = await login([bare, ...CONNECTED.slice(1)]);

    expect(err[1]).toContain("/connect page");
    expect(system.launched).toEqual([]);
  });
});

describe("the name the key gets", () => {
  it("is --name when given", async () => {
    const { calls } = await login(CONNECTED, ["--name", "  build-box "]);

    expect(calls[0]?.body).toEqual({ name: "build-box" });
  });

  it("is the computer's name by default", async () => {
    const { calls } = await login();

    expect(calls[0]?.body).toEqual({ name: "ada-laptop" });
  });

  it("is cut to 100 characters", async () => {
    const computer = fakeComputer({}, fakeFiles(), CONNECTED);
    computer.io.hostname = () => "h".repeat(140);

    await main(["login"], computer.io);

    expect(computer.calls[0]?.body).toEqual({ name: "h".repeat(100) });
  });

  it("is 'computer' when the computer has no name", async () => {
    const computer = fakeComputer({}, fakeFiles(), CONNECTED);
    computer.io.hostname = () => " ";

    await main(["login"], computer.io);

    expect(computer.calls[0]?.body).toEqual({ name: "computer" });
  });

  it.each(["", "n".repeat(101)])("refuses --name %j", async (name) => {
    const { calls, code } = await login(CONNECTED, ["--name", name]);

    expect(code).toBe(MISTAKE_EXIT);
    expect(calls).toEqual([]);
  });
});
