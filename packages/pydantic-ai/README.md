# pydantic-ai-variantgate

A [Pydantic AI](https://ai.pydantic.dev) capability that asks a person before an agent's tool call runs. Each call it covers goes to [VariantGate](https://variantgate.com), where a person approves or denies it from the inbox, email, Slack, Telegram or a phone notification. The tool runs only after an approval. A denial, an expired request, a paused workspace or an API that cannot be reached comes back to the model as a failed tool result, so the agent can tell the user, and the tool does not run.

Works with Pydantic AI 2.16 or newer, with `run_sync`, `run` and agent spec files. Python 3.11 or newer.

```sh
pip install pydantic-ai-variantgate
```

## Approve one of two refunds

With [uv](https://docs.astral.sh/uv/), try this before creating an account.
A scripted Pydantic AI model requests two €25 refunds in one turn. Both
orders are fictional and the tool only writes to a list in memory.

```sh
uvx pydantic-ai-variantgate@0.1.2 demo
```

The model asks for A1 first. The terminal asks about **B2 first**.
Type `approve` for B2 and press Enter for A1. Look for
`Entries: [('B2', 25)]`. Pydantic AI resumes after both decisions.
Each answer follows its tool call ID, even in reverse order.
Press Enter twice on a fresh run to see `Entries: []`.

To review the same calls on another device,
[open a free inbox](https://variantgate.com/login?from=pydantic-demo&utm_source=pypi&utm_medium=readme&utm_campaign=pydantic_demo)
as a guest. Under **Agents**, create a short-lived key scoped to
`demo.refund`. Use a workspace without automatic rules. Keep the inbox open.

```sh
uvx pydantic-ai-variantgate@0.1.2 demo --inbox
```

Paste the key at the hidden prompt. If `VARIANTGATE_KEY` is set, the
command uses it instead. This sends **two real approval requests**.
Check the order IDs and approve only B2 unchanged within two minutes.
The same list should appear. This time each call can run as soon as its
own approval arrives. If neither runs, the command exits with status 1.
Revoke the demo key afterwards.

## Try one approval without a model API key

[Open a free inbox](https://variantgate.com/login?from=pypi-pydantic-ai&utm_source=pypi&utm_medium=readme&utm_campaign=pydantic-ai) and choose **Agents** to create an agent key. You can start as a guest. Keep the inbox open.

Save this as `hello.py` and run `python hello.py` in a terminal. Paste the key at the hidden prompt. A local test model asks to call one tool. The approval request goes to VariantGate. The tool only prints a greeting.

```python
from getpass import getpass
from variantgate import ApprovalClient
from pydantic_ai import Agent
from pydantic_ai.models.test import TestModel
from pydantic_ai_variantgate import VariantGateCapability


def say_hello() -> str:
    """Print a greeting in this terminal."""
    print("Hello from the tool!")
    return "Greeting printed"


client = ApprovalClient("hello-demo", key=getpass("Agent key: "))
agent = Agent(TestModel(), tools=[say_hello], capabilities=[VariantGateCapability(client=client)])
print(agent.run_sync("Say hello").output)
```

Deny `tool.say_hello` in the inbox first. You should see a refusal and no greeting. Run it again and approve. This time the terminal prints `Hello from the tool!`.

For your own agent, set `VARIANTGATE_KEY` in its environment. The examples below use your existing model and tools.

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
