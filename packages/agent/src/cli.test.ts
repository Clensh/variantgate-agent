import { describe, expect, it } from "vitest";
import { type Io, main } from "./cli.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  fakeApi,
  refusal,
} from "./test-support.js";
import { fakeSystem } from "./test-system.js";

const ENV = {
  VARIANTGATE_API_URL: "https://api.example.com",
  VARIANTGATE_KEY: "gl_test",
};
const ASK = [
  "ask",
  "--action",
  "deploy.production",
  "--summary",
  "Deploy v2.14",
];

interface Seen {
  err: string[];
  out: string[];
  ran: string[][];
}

/** An `Io` that answers from `answers` and runs commands that exit with `exit`. */
function io(answers: Parameters<typeof fakeApi>[0], exit = 0) {
  const api = fakeApi(answers);
  const seen: Seen = { err: [], out: [], ran: [] };
  const fake: Io = {
    ...fakeSystem(ENV),
    client: () => api.client,
    run: (command, args) => {
      seen.ran.push([command, ...args]);
      return Promise.resolve(exit);
    },
    stderr: (line) => seen.err.push(line),
    stdin: () => Promise.resolve(""),
    stdout: (line) => seen.out.push(line),
  };
  return { api, fake, seen };
}

describe("variantgate ask in a run", () => {
  it("sends the run --run names", async () => {
    const { api, fake } = io([APPROVED]);

    await main([...ASK, "--run", "deploy-7"], fake);

    expect(api.calls[0]?.body).toMatchObject({ run: "deploy-7" });
  });

  it("sends VARIANTGATE_RUN as the run without --run", async () => {
    const { api, fake } = io([APPROVED]);
    fake.env = { ...ENV, VARIANTGATE_RUN: "ci-123" };

    await main(ASK, fake);

    expect(api.calls[0]?.body).toMatchObject({ run: "ci-123" });
  });

  it("exits 1 and says not to retry when a person stopped the run", async () => {
    const { fake, seen } = io([refusal("run_stopped")]);

    expect(await main([...ASK, "--run", "deploy-7"], fake)).toBe(1);
    expect(seen.err.at(-1)).toBe(
      "Not approved: refused: run_stopped. Do not retry in this run."
    );
  });
});

describe("variantgate ask", () => {
  it("exits 0 on an approval", async () => {
    const { fake } = io([APPROVED]);

    expect(await main(ASK, fake)).toBe(0);
  });

  it("exits 1 on a denial and says why", async () => {
    const { fake, seen } = io([
      decision({ decision_note: "Freeze", status: "denied" }),
    ]);

    expect(await main(ASK, fake)).toBe(1);
    expect(seen.err.at(-1)).toBe("Not approved: denied (Freeze).");
  });

  it("exits 3 on an approval with changes and says what was approved", async () => {
    const { fake, seen } = io([APPROVED_WITH_CHANGES]);

    expect(await main(ASK, fake)).toBe(3);
    expect(seen.err.at(-1)).toBe(
      'Approved with changes by ada@example.com. Do only this, not what was asked: "Send the invoice to Ada only", for at most 60.00 EUR.'
    );
  });

  it("prints the request as JSON when asked", async () => {
    const { fake, seen } = io([APPROVED]);

    await main([...ASK, "--json"], fake);

    expect(JSON.parse(seen.out[0] ?? "")).toMatchObject({ status: "approved" });
  });

  it("waits no longer than --timeout", async () => {
    const { api, fake } = io([decision(), APPROVED]);

    await main([...ASK, "--timeout", "12"], fake);

    expect(api.calls[1]?.url).toContain("wait_seconds=12");
  });

  it("sends the amount and the details", async () => {
    const { api, fake } = io([APPROVED]);
    const extra = [
      "--amount",
      "129.00",
      "--currency",
      "EUR",
      "--details",
      '{"to":"acme"}',
    ];

    await main([...ASK, ...extra], fake);

    expect(api.calls[0]?.body).toMatchObject({
      amount: "129.00",
      currency: "EUR",
      details: { to: "acme" },
    });
  });
});

describe("interrupting", () => {
  it("withdraws the request it was waiting for", async () => {
    const { api, fake } = io([decision(), APPROVED]);
    let cleanUp: (() => Promise<unknown>) | undefined;
    fake.onInterrupt = (handler) => {
      cleanUp = handler;
    };
    await main(ASK, fake);

    await cleanUp?.();

    expect(api.calls.at(-1)?.url).toContain("/v1/requests/r1/withdraw");
  });
});

describe("interrupting when the API is gone", () => {
  it("still stops quietly", async () => {
    const { api, fake } = io([decision(), APPROVED]);
    let cleanUp: (() => Promise<unknown>) | undefined;
    fake.onInterrupt = (handler) => {
      cleanUp = handler;
    };
    await main(ASK, fake);
    api.client.withdraw = () => Promise.reject(new Error("offline"));

    await expect(cleanUp?.()).resolves.toBeUndefined();
  });
});

describe("variantgate run", () => {
  it("runs the command after an approval and reports success", async () => {
    const { api, fake, seen } = io([APPROVED, APPROVED]);

    const code = await main(
      ["run", ...ASK.slice(1), "--", "./deploy.sh", "v2.14"],
      fake
    );

    expect(code).toBe(0);
    expect(seen.ran).toEqual([["./deploy.sh", "v2.14"]]);
    expect(api.calls[1]?.body).toEqual({
      note: "exit code 0",
      outcome: "succeeded",
    });
  });

  it("never runs the command on an approval with changes", async () => {
    const { api, fake, seen } = io([
      APPROVED_WITH_CHANGES,
      APPROVED_WITH_CHANGES,
    ]);

    const code = await main(
      ["run", ...ASK.slice(1), "--", "./deploy.sh"],
      fake
    );

    expect(code).toBe(3);
    expect(seen.ran).toEqual([]);
    expect(api.calls[1]?.body).toMatchObject({ outcome: "failed" });
  });

  it("passes on a failing command's exit code and reports the failure", async () => {
    const { api, fake } = io([APPROVED, APPROVED], 3);

    const code = await main(
      ["run", ...ASK.slice(1), "--", "./deploy.sh"],
      fake
    );

    expect(code).toBe(3);
    expect(api.calls[1]?.body).toEqual({
      note: "exit code 3",
      outcome: "failed",
    });
  });

  it("never runs the command without an approval", async () => {
    const { fake, seen } = io([decision({ status: "denied" })]);

    await main(["run", ...ASK.slice(1), "--", "./deploy.sh"], fake);

    expect(seen.ran).toEqual([]);
  });

  it("needs a command after --", async () => {
    const { fake } = io([APPROVED]);

    expect(await main(["run", ...ASK.slice(1), "--"], fake)).toBe(2);
  });
});

describe("variantgate withdraw and outcome", () => {
  it("withdraws a request by id", async () => {
    const { api, fake } = io([decision({ status: "withdrawn" })]);

    expect(await main(["withdraw", "r1"], fake)).toBe(0);
    expect(api.calls[0]?.url).toContain("/v1/requests/r1/withdraw");
  });

  it("reports an outcome with a note", async () => {
    const { api, fake } = io([APPROVED]);

    await main(["outcome", "r1", "failed", "--note", "disk full"], fake);

    expect(api.calls[0]?.body).toEqual({
      note: "disk full",
      outcome: "failed",
    });
  });
});

describe("variantgate demo", () => {
  it("prints the greeting only after approval and records the outcome", async () => {
    const { api, fake, seen } = io([APPROVED, APPROVED]);
    expect(await main(["demo"], fake)).toBe(0);
    expect(api.calls[0]?.body).toMatchObject({
      action: "demo.node.greet",
      summary: "Print Hello from VariantGate! in this terminal",
    });
    expect(seen.out).toEqual(["Hello from VariantGate!"]);
    expect(seen.ran).toEqual([]);
    expect(api.calls[1]?.body).toMatchObject({ outcome: "succeeded" });
  });

  it.each([
    ["denied", decision({ status: "denied" }), 1],
    ["paused", decision({ paused: true, status: "approved" }), 1],
    ["expired", decision({ status: "expired" }), 1],
    ["changed", APPROVED_WITH_CHANGES, 3],
  ] as const)("keeps stdout empty when %s", async (_, answer, exit) => {
    const { fake, seen } = io([answer, answer]);
    expect(await main(["demo"], fake)).toBe(exit);
    expect(seen.out).toEqual([]);
    expect(seen.ran).toEqual([]);
  });

  it.each(["--action", "--", "unexpected"])(
    "rejects extra input starting with %s",
    async (arg) => {
      const { api, fake, seen } = io([]);
      expect(await main(["demo", arg, "deploy"], fake)).toBe(2);
      expect(api.calls).toEqual([]);
      expect(seen.ran).toEqual([]);
    }
  );
});

it.each(["-h", "--help", "help"])(
  "shows first-run instructions offline with %s",
  async (arg) => {
    const { fake, seen, api } = io([]);
    fake.env = {};
    expect(await main([arg], fake)).toBe(0);
    expect(seen.out[0]).toContain("variantgate demo");
    expect(api.calls).toEqual([]);
  }
);
