import { describe, expect, it } from "vitest";
import { MISTAKE_EXIT } from "./command.js";
import { clineWarning } from "./setup-cline.js";
import {
  connectedFiles,
  localHook,
  NPX_SCRIPT,
  setupRun,
} from "./test-setup.js";
import { fakeFiles, fakeSystem } from "./test-system.js";
import { NPX_COMMAND } from "./version.js";

const CLINE_PATH = "/home/ada/.cline/hooks/PreToolUse";
const DOCUMENTS_HOOK = "/home/ada/Documents/Cline/Hooks/PreToolUse";
const WAIT_LINE =
  /^export VARIANTGATE_CLINE_HOOK_WAIT="\$\{[A-Z_]+:-(?<seconds>\d+)\}"$/mu;

/** Runs setup cline with Cline's files already holding `stored`. */
function setupWith(stored: Record<string, string>) {
  return setupRun(["cline"], connectedFiles(stored));
}

function waitIn(script: string | undefined): string | undefined {
  return script?.match(WAIT_LINE)?.groups?.seconds;
}

describe("variantgate setup cline", () => {
  it("writes a bash hook file that runs the installed hook", async () => {
    const { files } = await setupRun(["cline"]);

    const script = files.stored.get(CLINE_PATH) ?? "";
    expect(script.startsWith("#!/bin/bash\n")).toBe(true);
    expect(script).toContain(`if answer=$(${localHook("cline")})`);
  });

  it("waits 90 seconds, inside the 120 Cline gives a hook", async () => {
    const { files } = await setupRun(["cline"]);

    expect(waitIn(files.stored.get(CLINE_PATH))).toBe("90");
  });

  it("waits less when npx has to start the hook first", async () => {
    const { files } = await setupRun(["cline"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    const script = files.stored.get(CLINE_PATH);
    expect(script).toContain(`if answer=$(${NPX_COMMAND} hook cline`);
    expect(waitIn(script)).toBe("75");
  });

  it("explains the cancellation if npx fails", async () => {
    const { err } = await setupRun(["cline"], connectedFiles(), {
      script: NPX_SCRIPT,
    });
    expect(err.join("\n")).toContain("Cline blocks the call");
  });

  it("puts the file under CLINE_DIR when it is set", async () => {
    const { files } = await setupRun(["cline"], connectedFiles(), {
      env: { CLINE_DIR: "/work/cline" },
    });

    expect(files.stored.has("/work/cline/hooks/PreToolUse")).toBe(true);
  });

  it("changes nothing when the hook file is there already", async () => {
    const { files: first } = await setupRun(["cline"]);
    const before = first.stored.get(CLINE_PATH) ?? "";

    const { code, files } = await setupWith({ [CLINE_PATH]: before });

    expect(code).toBe(0);
    expect(files.stored.get(CLINE_PATH)).toBe(before);
  });

  it("warns about a legacy hook without overwriting it", async () => {
    const old = "#!/bin/bash\nexec variantgate hook cline\n";
    const { files, err } = await setupWith({ [CLINE_PATH]: old });
    expect(files.stored.get(CLINE_PATH)).toBe(old);
    expect(err.join("\n")).toContain("variantgate setup cline --print");
  });

  it("refuses to replace someone else's PreToolUse hook", async () => {
    const theirs = "#!/bin/bash\necho '{}'\n";

    const { code, files, err } = await setupWith({ [CLINE_PATH]: theirs });

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(CLINE_PATH)).toBe(theirs);
    expect(err.join("\n")).toContain("PreToolUse.sh");
  });

  it("does not take a hook that only mentions VariantGate for its own", async () => {
    const theirs =
      "#!/bin/bash\n# TODO: try variantgate hook cline\necho '{}'\n";

    const { code } = await setupWith({ [CLINE_PATH]: theirs });

    expect(code).toBe(MISTAKE_EXIT);
  });

  it("refuses on Windows, where Cline would need bash", async () => {
    const { code, files } = await setupRun(["cline"], connectedFiles(), {
      platform: "win32",
    });

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.has(CLINE_PATH)).toBe(false);
  });

  it("warns when Cline's Documents folder runs the hook too", async () => {
    const twin = "#!/bin/bash\nexec npx -y x hook cline\n";

    const { err } = await setupWith({ [DOCUMENTS_HOOK]: twin });

    expect(err.join("\n")).toContain("asked about twice");
  });

  it("warns about a second VariantGate hook beside its own", async () => {
    const twin = "#!/bin/bash\nexec variantgate hook cline\n";

    const { err } = await setupWith({ [`${CLINE_PATH}.sh`]: twin });

    expect(err.join("\n")).toContain("asked about twice");
  });

  it("says a no stops the task", async () => {
    const { err } = await setupRun(["cline"]);

    expect(err.join("\n")).toContain("a no stops the task");
  });

  it("prints the hook file and writes nothing with --print", async () => {
    const { files, out } = await setupRun(["cline", "--print"]);

    expect(out.join("\n")).toContain("hook cline");
    expect(files.stored.has(CLINE_PATH)).toBe(false);
  });

  it("says that undoing it means deleting the file", async () => {
    const { err } = await setupRun(["cline"]);

    expect(err).toContain(`To undo, delete ${CLINE_PATH}.`);
  });

  it("gives no warning when Cline's Documents folder cannot be read", async () => {
    const system = { ...fakeSystem(), files: fakeFiles({}, true) };

    expect(await clineWarning(system)).toBeUndefined();
  });
});
