/** A login API that answers from a script, and the command run against it. */

import { main } from "./cli.js";
import type { Env } from "./command.js";
import {
  type FakeFiles,
  fakeComputer,
  fakeFiles,
  type Reply,
} from "./test-system.js";

export type { Reply } from "./test-system.js";

export const LINK = "https://variantgate.com/connect?code=WDJB-MJHT";
export const STARTED = {
  device_code: "dev_1",
  expires_at: "2026-11-21T10:10:00Z",
  expires_in_seconds: 600,
  interval_seconds: 3,
  user_code: "WDJB-MJHT",
  verification_url: LINK,
};
export const START: Reply = [201, STARTED];
export const CONNECTED: Reply[] = [
  START,
  [
    200,
    {
      key_id: "k1",
      secret: "gl_secret",
      status: "approved",
      workspace_id: "w1",
      workspace_name: "Acme",
    },
  ],
];
export const PENDING: Reply = [200, { status: "pending" }];

/** The answer to the login's first call, with `fields` changed. */
export function started(fields: Partial<typeof STARTED>): Reply {
  return [201, { ...STARTED, ...fields }];
}

/** The API's refusal, with HTTP `status`. */
export function refused(status: number, code = "refused"): Reply {
  return [status, { error: { code, message: `refused ${status}` } }];
}

/** The API's own 404 for a device code it does not know or has used. */
export const UNKNOWN_CODE: Reply = refused(404, "not_found");

/** Runs `variantgate login ARGS` against an API that answers `replies` in order. */
export async function login(
  replies: Reply[] = CONNECTED,
  args: string[] = [],
  env: Env = { DISPLAY: ":0" },
  files: FakeFiles = fakeFiles()
) {
  const computer = fakeComputer(env, files, replies);
  const code = await main(["login", ...args], computer.io);
  return { ...computer, code, files };
}
