import { describe, expect, it } from "vitest";
import { type Io, main } from "./cli.js";
import { APPROVED, fakeApi, HELD, WITHDRAWN } from "./test-support.js";
import { fakeSystem } from "./test-system.js";

const RUN = [
  "run",
  "--action",
  "deploy.production",
  "--summary",
  "Deploy v2.14",
];

/** Runs `variantgate run … -- ./deploy.sh` against `answers`. */
async function run(answers: Parameters<typeof fakeApi>[0]) {
  const api = fakeApi(answers);
  const seen = { err: [] as string[], ran: 0 };
  const fake: Io = {
    ...fakeSystem({
      VARIANTGATE_API_URL: "https://api.example.com",
      VARIANTGATE_KEY: "gl_test",
    }),
    client: () => api.client,
    run: () => {
      seen.ran += 1;
      return Promise.resolve(0);
    },
    stderr: (line) => seen.err.push(line),
    stdin: () => Promise.resolve(""),
    stdout: () => undefined,
  };
  const code = await main(
    [...RUN, "--timeout", "60", "--", "./deploy.sh"],
    fake
  );
  return { code, seen };
}

describe("variantgate run and a cancel window", () => {
  it("runs the command once the cancel window is over", async () => {
    const { code, seen } = await run([HELD, APPROVED]);

    expect(code).toBe(0);
    expect(seen.ran).toBe(1);
  });

  it("does not run a command still in its window when the wait ends, and withdraws it", async () => {
    const { code, seen } = await run([HELD, HELD, HELD, WITHDRAWN]);

    expect(code).toBe(1);
    expect(seen.ran).toBe(0);
    expect(seen.err.at(-1)).toContain(
      "Not approved: withdrawn: it would have gone ahead only at 10:10 UTC"
    );
  });

  it("says it is not allowed yet when the approval could not be taken back", async () => {
    const { seen } = await run([HELD]);

    expect(seen.err.at(-1)).toContain(
      "Not allowed yet: approved, but it goes ahead only at 10:10 UTC"
    );
  });
});
