# langchain-variantgate

LangChain middleware that asks a person before an agent's tool call runs. Each call it covers goes to [VariantGate](https://variantgate.com), where a person approves or denies it from the inbox, email, Slack, Telegram or a phone notification. The tool runs only after an approval. A denial, an expired request, a paused workspace or an API that cannot be reached comes back to the model as the tool's result, so the agent can tell the user, and the tool does not run.

Works with `create_agent` from LangChain 1.x, called with `invoke` or `ainvoke`. Python 3.10 or newer.

```sh
pip install langchain-variantgate
```

## Try one approval without a model API key

With [uv](https://docs.astral.sh/uv/), run this in a terminal:

```sh
uvx langchain-variantgate@0.1.3 demo
```

Already installed with pip? Run `langchain-variantgate demo` with version 0.1.3 or later.

1. [Start a free inbox](https://variantgate.com/login?from=pypi-langchain&utm_source=pypi&utm_medium=readme&utm_campaign=langchain_demo) as a guest. Under **Agents**, create a key. Paste it at the hidden terminal prompt. The demo never saves it.
2. Deny **tool.say_hello**. The command exits with code 1 without printing a greeting.
3. Run the same command again. Approve within two minutes to see `Hello from the tool!` and a successful outcome in the inbox.

Each run sends one real request. A scripted local model calls the greeting tool through LangChain’s `create_agent`. The only action is printing in your terminal. The demo uses `VARIANTGATE_KEY` if set and requires it for a custom `VARIANTGATE_API_URL`.

[Read the demo source](https://github.com/Clensh/variantgate-agent/blob/main/packages/langchain/src/langchain_variantgate/demo.py) or [connect your own tools](https://variantgate.com/docs/integrations/langchain?utm_source=pypi&utm_medium=readme&utm_campaign=langchain_demo).

For your own agent, set `VARIANTGATE_KEY` in its environment. The examples below use your existing model and tools.

## Ask before some tools run

```python
from langchain.agents import create_agent
from langchain_variantgate import VariantGateMiddleware

agent = create_agent(
    "anthropic:claude-sonnet-5-5",
    tools=[send_invoice, search_docs],
    middleware=[VariantGateMiddleware(["send_invoice"], agent="billing-agent")],
)

agent.invoke({"messages": [("user", "Invoice Ana for March")]})
```

`search_docs` runs as usual. Each `send_invoice` call waits until someone decides in VariantGate. Leave out the list (`VariantGateMiddleware()`) to ask about every tool. A name on the list that matches none of the agent's tools (`"send_invoise"`) refuses every tool call until it is fixed, so a typo never lets a tool run unasked.

## Write the request people read

By default the request says `Run the tool send_invoice with to="ana@example.com", total="120.00"` and its details hold the arguments. A `ToolPolicy` per tool writes a clearer sentence and gives the amount, so the amount limits in your rules apply:

```python
middleware = VariantGateMiddleware(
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

## Options

| Option | Default | What it does |
|---|---|---|
| `tools` | every tool | Names, or a mapping from name to `ToolPolicy`, `True` or `False` |
| `agent` | `$VARIANTGATE_AGENT` or `agent` | The name people see in the inbox |
| `timeout` | until the request expires | Seconds to wait; a request still open then is withdrawn |
| `ttl_seconds` | 15 minutes | How long a request stays open for a decision |
| `client` | `variantgate.ApprovalClient()` | A client of your own, such as one with another API URL |

After an approved call the middleware records whether the tool succeeded or failed. The tool's output is never sent to VariantGate.

## What the model sees when it is not approved

The tool's result becomes an error message, for example:

> Not done: a person did not approve this call (status: denied). Do not try to reach the same result another way; tell the user.

A person who approves a changed version (a lower amount, other wording) does not make the tool run with the original arguments: the call is refused, recorded as not done, and the model reads what was approved instead.

## Links

- Guide: [variantgate.com/docs/integrations/langchain](https://variantgate.com/docs/integrations/langchain)
- The Python client it uses: [`variantgate` on PyPI](https://pypi.org/project/variantgate/)
- Source: [github.com/Clensh/variantgate-agent](https://github.com/Clensh/variantgate-agent/tree/main/packages/langchain)

MIT licensed.
