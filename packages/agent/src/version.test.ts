import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { NPX_COMMAND, VERSION } from "./version.js";

describe("the package version", () => {
  it("is the one package.json gives", async () => {
    const manifest = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8")
    );

    expect(VERSION).toBe(manifest.version);
  });

  it("is part of the npx command, so npx never reuses an older copy", () => {
    expect(NPX_COMMAND).toBe(
      `npx -y https://variantgate.com/sdk/variantgate-agent-${VERSION}.tgz`
    );
  });
});
