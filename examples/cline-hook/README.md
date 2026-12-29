# Which Cline calls reach the inbox?

Reading a README can take two routes. Cline can use `read_files` directly or ask a shell to run `cat README.md`. The VariantGate hook asks about the shell command. It lets the direct read through without review.

## Try six cases locally

Use Git, Node.js 20.19+ and Bash at `/bin/bash` on macOS or Linux.

```sh
git clone --depth 1 https://github.com/Clensh/variantgate-agent.git
cd variantgate-agent
node examples/cline-hook/run.mjs
```

The example generates the Bash hook with the bundled CLI in a temporary directory. It feeds the hook synthetic events and answers requests on loopback. It ignores your credentials and leaves your Cline settings alone. No model, account or package install is needed. No file read, shell command or refund proposed in the events runs.

| Event | Request | Hook response |
| --- | --- | --- |
| Read README directly | None | Continue |
| Shell, denied | `shell.run` | Cancel |
| Shell, approved | `shell.run` | Continue |
| Refund, workspace paused | `mcp.shop.refund_order` | Cancel |
| Refund, reviewer approved a different order | `mcp.shop.refund_order` | Cancel |
| Refund, approved unchanged | `mcp.shop.refund_order` | Continue |

This checks the generated hook. It cannot confirm that Cline loads it or that a file is protected. Keep sensitive files outside the agent's reach.

## Answer one request yourself

Run these in the same clone. Login saves an agent key on this computer. Use a test workspace without automatic rules. Each inbox run submits one synthetic shell request once connected.

```sh
node hooks/variantgate.mjs login
node examples/cline-hook/run.mjs --inbox
```

Deny `cat README.md` in `/demo/cline-trial`. Expect `cancel=true` and exit 1. Run the second command again and approve within 90 seconds to see `cancel=false` and exit 0. Neither choice executes the command. If the hook cancels without a request, check the selected workspace, credentials and connection.

[Install the hook and verify a denial in Cline](https://variantgate.com/docs/integrations/cline?utm_source=github&utm_medium=example&utm_campaign=cline_trial#check-hook). To remove the saved login, run `node hooks/variantgate.mjs logout`.
