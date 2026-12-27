# Try a VariantGate MCP approval from a terminal

Does a successful tool listing mean an agent can ask for approval? Check both steps separately with [inbox.py](inbox.py). It uses the Python 3.10+ standard library. No model, MCP client installation or package download is needed.

## Check the live server

Save and review the file, then run this in the same folder.

```sh
python3 -IS inbox.py
```

You should see `check_approval`, `report_outcome`, `request_approval` and `withdraw_request`. This calls only `tools/list` at `https://api.variantgate.com/mcp`. It ignores any saved key. A successful response proves the server is reachable and advertises the tools. It says nothing about your credentials.

## Ask to print one line

```sh
python3 -IS inbox.py --inbox
```

1. Follow the printed link to a free guest workspace without automatic rules. Under **Agents**, make a short-lived key scoped to `demo.greet`. Leave the inbox open.
2. Paste the key at **Agent key (hidden)**. The script keeps it in memory and sends it only to the API above. Deny the request from `mcp-demo`. The greeting should be skipped (exit 1).
3. Run the command again with the same key. Approve within two minutes. You should see `Hello from MCP!` once (exit 0) and a successful outcome on that request. Revoke the test key when finished.

Each run with a valid key asks once. While the answer is pending, the script calls `check_approval` on the same ID up to three times. Each call, including the first ask, waits up to 30 seconds. Only an unchanged, unpaused approval with boolean `allowed: true` for the expected greeting can print it. A changed answer or a decision still in a cancel window skips the greeting.

A connection or tool error exits 2. Check the inbox before retrying a lost response. If reporting fails after the greeting printed, the script warns you and does not repeat the action. Closing the terminal leaves an unanswered request to expire.

[Connect your MCP client](https://variantgate.com/docs/mcp?utm_source=github&utm_medium=example&utm_campaign=mcp_inbox#connect) when you are ready. The example uses VariantGate's stateless HTTP endpoint directly. A model that can skip asking needs a separate gate in the code that acts.

## Run the offline tests

From this directory run `python3 -B -m unittest discover`. The tests use scripted responses and never contact a workspace.
