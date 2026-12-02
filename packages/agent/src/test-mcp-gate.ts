/** A gate for the github server over a scripted API, for the gate's tests. */

import { Gate, type GateOptions } from "./mcp-gate.js";
import { decision, fakeApi } from "./test-support.js";

export const PENDING = decision();
export const ARGS = { owner: "acme", repo: "shop" };
/** The fake API's clock starts here. */
export const START = Date.parse("2026-11-13T10:00:00Z");

export const OPTIONS: GateOptions = {
  lookOnly: new Set(["get_me"]),
  now: () => START,
  server: "github",
  ttlSeconds: 900,
  waitSeconds: 45,
};

export function gateWith(
  answers: Parameters<typeof fakeApi>[0],
  statuses: number[] = [],
  options: Partial<GateOptions> = {}
) {
  const api = fakeApi(answers, statuses);
  const gate = new Gate({ ...OPTIONS, ...options }, () =>
    Promise.resolve(api.client)
  );
  return { api, gate };
}

export function textOf(ruling: Awaited<ReturnType<Gate["rule"]>>): string {
  return ruling.pass ? "" : ruling.text;
}
