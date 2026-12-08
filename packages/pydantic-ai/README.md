# pydantic-ai-variantgate

A [Pydantic AI](https://ai.pydantic.dev) capability that asks a person before an agent's tool call runs. Each call it covers goes to [VariantGate](https://variantgate.com), where a person approves or denies it from the inbox, email, Slack, Telegram or a phone notification. The tool runs only after an approval. A denial, an expired request, a paused workspace or an API that cannot be reached comes back to the model as a failed tool result, so the agent can tell the user, and the tool does not run.

Works with Pydantic AI 2.16 or newer, with `run_sync`, `run` and agent spec files. Python 3.11 or newer.

```sh
pip install pydantic-ai-variantgate
```

Set `VARIANTGATE_KEY` to an agent key. You can make one free at [variantgate.com/login](https://variantgate.com/login?from=pypi-pydantic-ai), no email needed.

## Ask before some tools run

```python
from pydantic_ai import Agent
from pydantic_ai_variantgate import VariantGateCapability

agent = Agent(
    "anthropic:claude-sonnet-5-5",
    tools=[send_invoice, search_docs],
    capabilities=[VariantGateCapability(["send_invoice"], agent="billing-agent")],
)

agent.run_sync("Invoice Ana for March")
```

`search_docs` runs as usual. Each `send_invoice` call waits until someone decides in VariantGate. Leave out the list (`VariantGateCapability()`) to ask about every tool. A name on the list that matches none of the agent's tools (`"send_invoise"`) refuses every tool call until it is fixed, so a typo never lets a tool run unasked. Tool calls the model makes in parallel are asked about in parallel. The final structured answer of an agent with an `output_type` is never held.

## Write the request people read

By default the request says `Run the tool send_invoice with to="ana@example.com", total="120.00"` and its details hold the arguments. A `ToolPolicy` per tool writes a clearer sentence and gives the amount, so the amount limits in your rules apply:

```python
capability = VariantGateCapability(
    {
        "send_invoice": {
            "action": "invoice.send",
            "summary": lambda args: f"Invoice {args['to']} for €{args['total']}",
            "amount": lambda args: args["total"],
            "currency": "EUR",
        },
        "search_docs": False,  # runs without asking
    },
    agent="billing-agent",
)
```

Tools not in a mapping run without asking.

## In an agent spec

```yaml
capabilities:
  - VariantGateCapability:
      tools: [send_invoice]
      agent: billing-agent
```

```python
agent = Agent.from_file("agent.yaml", custom_capability_types=[VariantGateCapability])
```

## Options

| Option | Default | What it does |
|---|---|---|
| `tools` | every tool | Names, or a mapping from name to `ToolPolicy`, `True` or `False` |
| `agent` | `$VARIANTGATE_AGENT` or `agent` | The name people see in the inbox |
| `timeout` | until the request expires | Seconds to wait; a request still open then is withdrawn |
| `ttl_seconds` | 15 minutes | How long a request stays open for a decision |
| `client` | `variantgate.ApprovalClient()` | A client of your own, such as one with another API URL |

After an approved call the capability records whether the tool succeeded or failed. The tool's output is never sent to VariantGate.

## What the model sees when it is not approved

The tool's result is a failure message (Pydantic AI's `ToolFailed`), for example:

> Not done: a person did not approve this call (status: denied). Do not try to reach the same result another way; tell the user.

A person who approves a changed version (a lower amount, other wording) does not make the tool run with the original arguments: the call is refused, recorded as not done, and the model reads what was approved instead.

## How it compares with `requires_approval`

Pydantic AI's own `requires_approval=True` ends the run with `DeferredToolRequests`, and your code decides who answers. This capability answers inside the run instead, with a person who may be somewhere else, standing rules for the routine calls, and a record of who approved what. Use the built-in when the person chatting with the agent is the one who should decide.

## Links

- Guide: [variantgate.com/docs/integrations/pydantic-ai](https://variantgate.com/docs/integrations/pydantic-ai)
- The Python client it uses: [`variantgate` on PyPI](https://pypi.org/project/variantgate/)
- Source: [github.com/Clensh/variantgate-agent](https://github.com/Clensh/variantgate-agent/tree/main/packages/pydantic-ai)

MIT licensed.
