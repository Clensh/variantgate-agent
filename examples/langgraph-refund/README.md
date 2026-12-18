# LangGraph refund with human approval

A LangGraph graph that refunds an order only after a person approves it in
[VariantGate](https://variantgate.com). The graph asks once, pauses at an
`interrupt` while the person decides (no worker held), and refunds only the
amount that was approved. A person may approve less than was asked.

## Try a checkpoint edit without a VariantGate account

[Open the checkpoint notebook in Colab](https://colab.research.google.com/github/Clensh/variantgate-agent/blob/main/examples/langgraph-refund/checkpoint.ipynb)
or [download it for Jupyter](checkpoint.ipynb). Run all cells in a fresh runtime.
Try a different order number and watch the shop call count drop to zero.
The notebook uses a pinned version of the example, a simulated inbox and a
simulated shop. Keep real keys out of the notebook. Colab requires Google
sign-in to run cells.

### Run the tests locally

From this directory with Python 3.11+ on macOS or Linux:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m unittest -v test_scope
```

The tests pause a real graph, edit its checkpoint and resume with scripted
decisions. A note keeps the €20 approval for a €49 request. Changing the order
or proposed amount stops the refund, even if the new amount is lower.
No model or account is involved.

## Replay a lost receipt

The replay tests let the shop accept €20, then raise a timeout before the
worker gets the receipt. One retries the failed node directly. The other
edits the support note and replays from the checkpoint after the ask.
In each test the shop sees the same approval request ID twice and issues one receipt.
The shop refuses a different payment under that key.

The shop and checkpointer live in memory. Restarting Python clears both.
For a real provider, pass the key through its idempotency option and check
how long it retains results. Reconcile uncertain payments before retrying,
especially once that window closes. A new approval ID creates a new key.

## Try a real inbox decision

[Sign in](https://variantgate.com/login?from=langgraph-refund&utm_source=github&utm_medium=example&utm_campaign=langgraph_scope)
and create an agent key. The shop still only prints. Deny the first request,
then try a smaller approved amount on a fresh run.

```bash
pip install -r requirements.txt
export VARIANTGATE_KEY=...     # an agent key: https://variantgate.com/connect
python main.py 1182 49.00
```

Then approve or deny the request in your inbox. On approval the stand-in
`shop.py` prints the refund; on a denial the graph ends without one.

| File | What it does |
| --- | --- |
| `refund_graph.py` | The graph: ask, wait for a person, refund what was approved |
| `main.py` | Starts a refund and polls for the answer, for trying it out |
| `webhook.py` | Production: VariantGate's signed webhook wakes the paused graph |
| `shop.py` | A stand-in for your payment code |

Points the code handles, each explained in the
[LangGraph guide](https://variantgate.com/docs/integrations/langgraph):

- It checks `allowed` through `is_allowed`, never `status`: an approved request
  is not allowed while the workspace is paused.
- The request id is saved in the checkpoint, so a resume never asks twice.
- `durability="sync"` saves graph steps. Only the provider can deduplicate
  calls when the payment succeeds before the next checkpoint.
- The webhook is only a wake-up. The graph reads the answer from the API.

Keep the request-to-thread mapping in trusted storage. Give each new refund
attempt its own thread. Check the original action, order, currency and amount
against the API just before acting. Include any other fields your payment
system uses, such as a destination account. A fresh API read cannot make the
payment atomic. For retries, use the request ID as a provider idempotency key
and reconcile uncertain results before retrying.
