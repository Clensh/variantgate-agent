import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { clineEntry } from "./setup-cline.js";

function invoke(command: string) {
  const script = clineEntry({
    command,
    npx: false,
    timeout: 120,
    windows: false,
  });
  // A fast stub can exit before Node writes to its pipe. Let Bash supply stdin.
  const input = '{"tool_call":{"name":"run_commands"}}';
  const output = execFileSync(
    "/bin/bash",
    ["-c", `{\n${script}\n} <<< "$1"`, "hook", input],
    {
      encoding: "utf8",
      env: { PATH: "/bin" },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  return JSON.parse(output);
}

it("cancels when the Cline runner is missing", () => {
  expect(invoke("variantgate hook cline").cancel).toBe(true);
});

it("cancels on a runner that exits successfully without an answer", () => {
  expect(invoke("true").cancel).toBe(true);
});

it("rejects extra output before an allow", () => {
  expect(invoke(`printf 'noise\\n{"cancel":false}'`).cancel).toBe(true);
});

it("ignores an allow from a failing runner", () => {
  expect(invoke(`bash -c 'echo "{\\"cancel\\":false}"; exit 1'`).cancel).toBe(
    true
  );
});

it("cancels a refused call", () => {
  expect(invoke(`echo '{"cancel":true,"errorMessage":"No"}'`).cancel).toBe(
    true
  );
});

it("passes through a successful allow", () => {
  expect(invoke(`echo '{"cancel":false}'`)).toEqual({ cancel: false });
});
