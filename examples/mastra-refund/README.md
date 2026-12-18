# Test a Mastra refund tool without a model

Run the real Mastra tool and VariantGate client against scripted API responses.
The only effect is an entry in an in-memory array. There is no shop, payment
provider or model. The tests ignore any existing agent key.

From this directory with Node.js 22.13 or newer, install the dependencies once.
The tests then run offline.

```sh
npm install --ignore-scripts --no-audit --no-fund
npm test
```

Open [the tool](refund.mjs) and [the tests](refund.test.mjs) side by side.
The first test checks the order and amount sent for review against the entry
written by the callback. Try changing the approved amount in the edited case.
Even a smaller amount must leave the ledger empty because this tool only
implements the original proposal.

| Scripted decision | Entries | Expected result |
| --- | --- | --- |
| Deny or let the request expire | 0 | Blocked |
| Approve and pause the workspace | 0 | Blocked |
| Approve with a different amount | 0 | Blocked, failed outcome |
| Approve unchanged | 1 | Recorded, successful outcome |
| Approve unchanged, then reject the outcome report | 1 | Recorded, do not retry |

## Decide from your inbox

This optional step sends a real request for a simulated €25 refund to VariantGate.
Use a test workspace without matching automatic rules. [Sign in](https://variantgate.com/login?utm_source=github&utm_medium=example&utm_campaign=mastra_refund)
and create an agent key under Agents. In Bash, read it without echoing it or
saving it in command history.

```bash
read -rs -p 'Test agent key: ' VARIANTGATE_KEY
echo
VARIANTGATE_KEY="$VARIANTGATE_KEY" node inbox.mjs
unset VARIANTGATE_KEY
```

Deny DEMO-42 within two minutes. Expect `Blocked · simulated refunds: 0`.
Repeat with a new request and approve unchanged for `Recorded · simulated refunds: 1`.
Each process starts with an empty ledger. Revoke the test key when finished.

For a real shop, look up the order and refundable balance on the server and
use a persistent idempotency key at the payment provider. A local array cannot
prevent duplicates across restarts. See [the Mastra integration guide](https://variantgate.com/docs/integrations/mastra?utm_source=github&utm_medium=example&utm_campaign=mastra_refund#tool)
for the tool boundary and longer waits.
