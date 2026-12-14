# langchain-variantgate

LangChain middleware that asks a person before an agent's tool call runs. Each call it covers goes to [VariantGate](https://variantgate.com), where a person approves or denies it from the inbox, email, Slack, Telegram or a phone notification. The tool runs only after an approval. A denial, an expired request, a paused workspace or an API that cannot be reached comes back to the model as the tool's result, so the agent can tell the user, and the tool does not run.

Works with `create_agent` from LangChain 1.x, called with `invoke` or `ainvoke`. Python 3.10 or newer.

```sh
pip install langchain-variantgate
```

## Try one approval without a model API key

[Open a free inbox](https://variantgate.com/login?from=pypi-langchain&utm_source=pypi&utm_medium=readme&utm_campaign=langchain) and choose **Agents** to create an agent key. You can start as a guest. Keep the inbox open.

Save this as `hello.py` and run `python hello.py` in a terminal. Paste the key at the hidden prompt. A local test model asks to call one tool. The approval request goes to VariantGate. The tool only prints a greeting.

```python
from getpass import getpass
from variantgate import ApprovalClient
from langchain.agents import create_agent
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage
from langchain_variantgate import VariantGateMiddleware


class LocalModel(GenericFakeChatModel):
    def bind_tools(self, tools, **kwargs):
        return self


def say_hello() -> str:
    """Print a greeting in this terminal."""
    print("Hello from the tool!")
    return "Greeting printed"


client = ApprovalClient("hello-demo", key=getpass("Agent key: "))
call = {"name": "say_hello", "args": {}, "id": "hello"}
model = LocalModel(
    messages=iter(
        [
            AIMessage(content="", tool_calls=[call]),
            AIMessage(content="Done"),
        ]
    )
)
agent = create_agent(model, tools=[say_hello], middleware=[VariantGateMiddleware(client=client)])
state = agent.invoke({"messages": [("user", "Say hello")]})
print(state["messages"][-2].content)
```

Deny `tool.say_hello` in the inbox first. You should see a refusal and no greeting. Run it again and approve. This time the terminal prints `Hello from the tool!`.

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
