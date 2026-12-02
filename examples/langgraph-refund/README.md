# LangGraph refund with human approval

A LangGraph graph that refunds an order only after a person approves it in
[VariantGate](https://variantgate.com). The graph asks once, pauses at an
`interrupt` while the person decides (no worker held), and refunds only the
amount that was approved. A person may approve less than was asked.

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
- `durability="sync"` keeps a crash during the refund from rolling the graph
  back to its interrupt, where a resume would refund again.
- The webhook is only a wake-up. The graph reads the answer from the API.
