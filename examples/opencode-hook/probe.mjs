// Stand in for OpenCode. Hand the generated plugin a tool call, never execute it.
const { VariantGate } = await import(
  new URL("./plugin.mjs", import.meta.url).href
);

const client = { config: { get: () => ({ data: { mcp: { shop: {} } } }) } };
const hooks = await VariantGate({ client, directory: "/demo" });
const { tool, args } = JSON.parse(process.argv[2]);
let result;
try {
  await hooks["tool.execute.before"]({ sessionID: "demo", tool }, { args });
  result = {
    edited: args.order ? Reflect.set(args.order, "id", 99) : undefined,
    frozen: Object.isFrozen(args),
    passed: true,
  };
} catch (error) {
  result = { passed: false, reason: error.message };
}
// The generated plugin keeps a config timeout alive after the call returns.
process.stdout.write(JSON.stringify(result), () => process.exit(0));
