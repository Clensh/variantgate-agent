import { describe, expect, it } from "vitest";
import { main } from "./cli.js";
import { APPROVED_EXIT, MISTAKE_EXIT, NOT_APPROVED_EXIT } from "./command.js";
import {
  CONNECTED,
  LINK,
  login,
  PENDING,
  type Reply,
  refused,
  START,
  started,
  UNKNOWN_CODE,
} from "./test-login.js";
import { fakeComputer, fakeFiles, SAVED_PATH } from "./test-system.js";

const TEMPORARY = /^\/home\/ada\/\.config\/variantgate\/\..+\.tmp$/u;
const [, APPROVAL] = CONNECTED as [Reply, Reply];

function savedFile(files: { stored: Map<string, string> }) {
  return JSON.parse(files.stored.get(SAVED_PATH) ?? "{}");
}

describe("variantgate login", () => {
  it("saves the key in a file only its owner can read", async () => {
    const { files } = await login();

    expect(savedFile(files)).toMatchObject({ key: "gl_secret" });
    expect(files.writes.map(([, mode]) => mode)).toEqual([0o600]);
  });

  it("writes the key to a new file in the same folder, then moves it into place", async () => {
    const { files } = await login();

    expect(files.writes[0]?.[0]).toMatch(TEMPORARY);
    expect([...files.stored.keys()]).toEqual([SAVED_PATH]);
  });

  it("makes the folder private", async () => {
    const { files } = await login();

    expect(files.dirs).toEqual([["/home/ada/.config/variantgate", 0o700]]);
  });

  it("saves which API, workspace and key it is", async () => {
    const { files } = await login();

    expect(savedFile(files)).toEqual({
      api_url: "https://api.variantgate.com",
      key: "gl_secret",
      key_id: "k1",
      saved_at: "2026-11-21T10:00:03.000Z",
      workspace_id: "w1",
      workspace_name: "Acme",
    });
  });

  it("says where it connected and what to try next", async () => {
    const { code, err } = await login();

    expect(code).toBe(APPROVED_EXIT);
    expect(err.slice(-2)).toEqual([
      `Connected to Acme. Agent key saved to ${SAVED_PATH}.`,
      'Try it: variantgate ask --action test.hello --summary "First request"',
    ]);
  });

  it("never prints the key", async () => {
    const { err, out } = await login();

    expect([...err, ...out].join("\n")).not.toContain("gl_secret");
  });

  it("shows the code and the link to check it at", async () => {
    const { err } = await login();

    expect(err.slice(0, 2)).toEqual([
      "Your code: WDJB-MJHT",
      `Open ${LINK} and check the code matches.`,
    ]);
  });

  it("asks again every interval while the login is pending", async () => {
    const { calls, system } = await login([START, PENDING, APPROVAL]);

    expect(system.waits).toEqual([3000, 3000]);
    expect(calls.at(-1)).toEqual({
      body: { device_code: "dev_1" },
      url: "https://api.variantgate.com/v1/device-logins/token",
    });
  });

  it("never asks more than once a second", async () => {
    const quick = started({ interval_seconds: 0 });

    const { system } = await login([quick, PENDING, APPROVAL]);

    expect(system.waits).toEqual([1000, 1000]);
  });

  it("uses VARIANTGATE_API_URL and saves the key for it", async () => {
    const env = { VARIANTGATE_API_URL: "https://approvals.example.com/" };

    const { calls, files } = await login(CONNECTED, [], env);

    expect(calls[0]?.url).toBe(
      "https://approvals.example.com/v1/device-logins"
    );
    expect(savedFile(files).api_url).toBe("https://approvals.example.com");
  });

  it("warns that VARIANTGATE_KEY wins over the saved key", async () => {
    const { code, err } = await login(CONNECTED, [], {
      VARIANTGATE_KEY: "gl_old",
    });

    expect(code).toBe(APPROVED_EXIT);
    expect(err.at(-1)).toContain("VARIANTGATE_KEY is set, and it wins");
  });
});

describe("a login that ends without a key", () => {
  const endings: [string, Reply, number, string][] = [
    ["denied", [200, { status: "denied" }], NOT_APPROVED_EXIT, "denied"],
    ["expired", [200, { status: "expired" }], MISTAKE_EXIT, "expired"],
    ["already used (404)", UNKNOWN_CODE, MISTAKE_EXIT, "already used"],
    ["in an unknown state", [200, { status: "used" }], MISTAKE_EXIT, "used"],
    ["out of agent keys (402)", refused(402), MISTAKE_EXIT, "no agent keys"],
  ];

  it.each(endings)("%s exits %i", async (_name, reply, exit, words) => {
    const { code, err, files } = await login([START, reply]);

    expect(code).toBe(exit);
    expect(err.at(-1)).toContain(words);
    expect(files.stored.size).toBe(0);
  });

  it("a refusal to start exits 2 with the API's message", async () => {
    const { code, err } = await login([refused(429)]);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err.at(-1)).toBe("variantgate: refused 429");
  });

  it("an answer that is not JSON exits 2 with its status", async () => {
    const { code, err } = await login([[502, "Bad gateway"]]);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err.at(-1)).toBe("variantgate: the API answered 502");
  });

  it("a refusal while waiting exits 2 with the API's message", async () => {
    const { code, err } = await login([START, refused(400)]);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err.at(-1)).toBe("variantgate: refused 400");
  });

  it("an API it cannot reach exits 2 and says why", async () => {
    const computer = fakeComputer({}, fakeFiles());
    computer.io.fetch = () =>
      Promise.reject(new Error("getaddrinfo ENOTFOUND"));

    expect(await main(["login"], computer.io)).toBe(MISTAKE_EXIT);
    expect(computer.err).toEqual(["variantgate: getaddrinfo ENOTFOUND"]);
  });

  it("a temporary file that cannot be removed does not hide the failure", async () => {
    const files = fakeFiles();
    files.rename = () => Promise.reject(new Error("disk full"));
    files.remove = () => Promise.reject(new Error("read-only"));

    const { err } = await login(CONNECTED, [], {}, files);

    expect(err.at(-1)).toContain("(disk full). Revoke key k1");
  });

  it("a key that cannot be saved says which key to revoke", async () => {
    const files = fakeFiles();
    files.rename = () => Promise.reject(new Error("disk full"));

    const { code, err } = await login(CONNECTED, [], {}, files);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err.at(-1)).toContain("Revoke key k1");
    expect(files.stored.size).toBe(0);
  });
});
