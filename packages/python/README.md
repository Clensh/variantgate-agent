# variantgate

Ask a person before your agent acts. A small Python client for the [VariantGate](https://variantgate.com) approvals API, and the `variantgate` command for scripts and CI. Standard library only, Python 3.9 or newer, fully typed.

## Review two code changes

With [uv](https://docs.astral.sh/uv/), run this in a terminal.

```sh
uvx variantgate@0.10.0 demo diff
```

Or install with `python -m pip install --upgrade variantgate` and run `python -m variantgate demo diff`. After installation the local simulation works offline. It ignores any configured agent key.

1. The first patch raises the retry count from 3 to 100. Type `deny`.
2. The second extends the timeout from 5 to 10 seconds. Type `approve`.

You should see `retries = 3` and `timeout_seconds = 10`. Only the exact word `approve` applies a local edit. Both settings live in memory. No files change. Exit code 1 is expected when you refuse either edit.

### Review from your phone

[Start a free guest inbox](https://variantgate.com/login?from=python-diff&utm_source=pypi&utm_medium=readme&utm_campaign=python_diff). Under **Agents**, create a key, then run the same trial with `--inbox`.

```sh
uvx variantgate@0.10.0 demo diff --inbox
```

Paste the key at the hidden prompt or use an existing `VARIANTGATE_KEY`. The command sends two real `demo.diff` requests, one at a time. Review each patch within two minutes. Workspace rules apply. Try denying the first and approving the second. The Python SDK reports a successful outcome for the applied edit. A changed approval stops the trial because it can apply only the exact patch shown.

In your own agent, pass `preview={"kind": "diff", "patch": patch}` to `client.require_approval` and apply that same patch inside the block. The agent is responsible for making sure the file still matches the reviewed version.

## Try one approval in a terminal

```sh
python -m pip install --upgrade variantgate
python -m variantgate demo
```

[Start a free inbox](https://variantgate.com/login?from=pypi-python&utm_source=pypi&utm_medium=readme&utm_campaign=python) as a guest. Under **Agents**, create a key, paste it at the hidden terminal prompt and return to the inbox. The demo uses an existing `VARIANTGATE_KEY` if set. It never saves the key.

The request asks to print a greeting on this computer. Deny it and the command exits with code 1. Run it again and approve within two minutes to see `Hello from VariantGate!` and a successful outcome in the inbox. Each run sends a real request. No AI model or payment service is involved.

For your own code, set `VARIANTGATE_KEY` through your environment or secret manager. `VARIANTGATE_API_URL` defaults to `https://api.variantgate.com`. A custom API address requires an environment key for the demo.

## Run code only after a yes

```python
from variantgate import require_approval


@require_approval(
    "payment.refund",
    lambda order: f"Refund €{order.total} to {order.email} for order {order.id}",
    amount=lambda order: order.total,
    currency="EUR",
)
def refund(order):
    return stripe.Refund.create(payment_intent=order.payment_id).id
```

Calling `refund(order)` asks, waits for a person (or a standing rule), runs the function only on an approval, and reports afterwards whether it succeeded. Any field can be a value or a function of the decorated function's arguments. `async def` functions work too.

The same check as a `with` block:

```python
with require_approval("deploy.production", "Deploy v2.14 to production") as approval:
    deploy("v2.14")
    approval.note = "deployed v2.14"
```

## It fails closed

Anything but an explicit approval raises, and the code does not run:

| What happened | Raised |
|---|---|
| Denied, expired, withdrawn, cancelled in its cancel window, still pending or still in its cancel window at the timeout (it is withdrawn), or the workspace or this agent is paused | `NotApprovedError`, with `.decision` |
| Approved only in a changed version: new wording or a lower amount | `ChangedApprovalError`, a `NotApprovedError`; the outcome is recorded as not done |
| The key may not ask for this action | `OutOfScopeError`, an `ApprovalApiError` with code `action_out_of_scope` and status 403 |
| A person stopped the run | `RunStoppedError`, an `ApprovalApiError` with code `run_stopped` and status 409 |
| The API refused the call or could not be reached | `ApprovalApiError`, with `.code` and `.status` (`network` and 0 when there was no answer) |
| No key was set | `ConfigurationError` |

A revoked or expired key gets an `ApprovalApiError` with code `unauthorized` and status 401. An `OutOfScopeError` means a workspace owner limited the key to other actions, and its message says which. Nothing was stored and nobody was told. Asking again will not help: an owner has to widen the key's scope, or the agent has to use another key.

A rule may give approvals a cancel window: the request is `approved` but `allowed` stays false until `acts_at`, and until then anyone in the workspace may cancel it. `wait`, `wait_for_approval` and `guard` wait the window out (it is not bounded by the request's expiry, only by `timeout`), and act only once the API says `allowed`; one still in its window when `timeout` runs out is withdrawn, so it never goes ahead unattended. A cancelled approval comes back `denied`, with `cancelled_by` and `cancelled_at`. `in_cancel_window(decision)` says whether a request is still in its window.

All of them are `VariantGateError`s. To act on a changed version, use a `with` block with `accept_changes=True` and do only `approved.decision["approved_summary"]`, for at most `approved.decision["approved_amount"]`. A request still pending when the client stops waiting is withdrawn, so nobody approves it afterwards.

## The client

```python
from variantgate import ApprovalClient, is_allowed

approvals = ApprovalClient("billing-bot")  # reads the key from the environment

asked = approvals.ask("email.send", "Send the March invoice to Acme", wait_seconds=30)
decision = approvals.wait(asked, timeout=120)
if is_allowed(decision):
    send_invoice()
    approvals.report_outcome(decision["id"], "succeeded", "message id 42")
```

| Method | What it does |
|---|---|
| `ask(action, summary, *, amount, currency, details, agent, run, ttl_seconds, wait_seconds)` | Ask, optionally waiting up to 30 seconds |
| `check(request_id, wait_seconds=0)` | Read the answer, optionally waiting |
| `wait(decision, timeout=None)` | Wait until it is decided; withdraw it if time runs out |
| `withdraw(request_id)` | Take back a request nobody has decided |
| `report_outcome(request_id, outcome, note=None)` | Say whether the approved action succeeded |
| `guard(act, action, summary, ...)` | Ask, wait, run `act` only on a yes, report the outcome |
| `require_approval(action, summary, ...)` | The decorator and `with` block, on this client |

## Runs

Give each request the run it belongs to, one id for one agent session such as a CI job or a conversation, and people see the whole run as one timeline. They can also stop it: everything still waiting in it is denied, and anything the run asks afterwards is refused.

```python
# Without run=, the client uses $VARIANTGATE_RUN.
approvals = ApprovalClient("deploy-bot", run=f"deploy-{os.environ['CI_JOB_ID']}")
approvals.guard(deploy, "deploy.production", "Deploy v2.14", run="deploy-7")  # or per request
```

A run id is up to 200 letters, digits, `.`, `_`, `:` and `-`; any other character becomes `_`, and a longer id is cut. Runs belong to the agent key, so the same id under two keys is two runs. In a stopped run, `ask`, `guard`, `wait_for_approval` and `require_approval` raise `RunStoppedError` and nothing is stored, and a request read afterwards has `paused: True` and `pause: "run"`, with `allowed` false whatever its status. Stop asking in that run and tell the person. `variantgate ask` and `run` take `--run ID` and exit 1 in a stopped run.

## Run plans: say up front what the run will do

At the start of a run, before it reads anything from outside, declare which actions it will take, each at most so many times. A request of the run that the plan does not name, or that uses a step more often than planned, waits for a person whatever the rules say, so a web page or an email the agent reads later cannot talk it into something its task never needed. The plan is locked once declared, and it never approves anything.

```python
approvals = ApprovalClient("support-bot", run="ticket-4411")
approvals.declare_plan("Answer ticket 4411", ["crm.read", ("email.send", 1), "kb.*"])
plan = approvals.get_plan()  # steps with "used", or None
```

A step is an action or a family such as `kb.*`, as a string, an `(action, max)` tuple or a `{"action": ..., "max": ...}` dict; up to 20 steps, `max` from 1 to 1000. Declaring the same plan again changes nothing; a different one raises `PlanLockedError` (409 `plan_locked`). `declare_plan` returns None when the server is older than run plans; the run then carries on under the rules alone. A plan needs a run: pass `run=` or give the client one. People see the plan on the run's page and, on each held request, why it was off the plan.

### Whom the run works for

A support agent works for one customer at a time, but its keys can email, refund and look up every customer. Declare that person at the start of the run, before it reads the ticket:

```python
approvals.declare_on_behalf(
    ["ana@example.com", "cus_8812", "DE89 3704 0044 0532 0130 00"],
    label="Ana Lopez, ticket 4411",
)
lock = approvals.get_on_behalf()  # or None
```

From then on, a request of the run whose details send to, pay or look up anyone else (another email address, phone number, IBAN or account number, or another id in a field such as `customer_id`), or a recipient that cannot be read, waits for a person whatever the rules say. Up to 10 parties of up to 200 characters, and a label of up to 100. The lock is fixed once declared: the same lock again changes nothing, another raises `OnBehalfLockedError` (409 `on_behalf_locked`). Sub-agent runs answer to the lock above them too. `declare_on_behalf` returns None when the server is older than these locks.

### Sub-agent runs

When an agent hands part of its task to a sub-agent, link the sub-agent's run below its own:

```python
approvals.link_run("ticket-4411.research", "ticket-4411")
```

The family is then weighed as one: what the sub-agent read counts for the trifecta guard on the parent's sends, each request answers to its own run's plan and every plan above it, and stopping a run stops the runs below it. Linking the same parent again changes nothing; another parent raises `RunLinkedError` (409 `run_linked`). A loop, more than 5 runs deep or more than 100 in a family is refused with 422. `link_run` returns None when the server is older than sub-agent runs. Both runs belong to the same key.

## Mandates: ask once for a bounded run

Before a task starts, ask for what it will need: "up to 10 refunds, each at most EUR 40, EUR 200 in all, for the next hour, in this run". A workspace owner grants it once in the inbox, and each step the agent then asks for in that run is answered by the grant until its uses, total or time run out; after that, steps wait for a person as usual. Every deny rule, hold and pause still wins.

```python
answer = approvals.request_mandate(
    "refund.create",
    "Refund the damaged items in order 1042",
    run="chat-81",
    uses=10,
    minutes=60,
    amount="40",
    currency="EUR",  # the most one step may move
    total="200",  # the most all steps may move together
)
if answer.granted:
    approvals.guard(
        refund,
        "refund.create",
        "Refund item 1 of order 1042",
        amount="12.50",
        currency="EUR",
        run="chat-81",
    )
```

The request that asks never has `allowed` true; `answer.granted` is true only when an owner granted it. Keep asking for each step with `ask` or `guard`. A mandate needs a run, an action without `*`, 1 to 100 uses and 5 to 480 minutes; `total` (in `total_currency`, or else `currency`) must be at least `amount`. A mandate still pending at `timeout` is withdrawn.

## The command line

```sh
variantgate run --action deploy.production --summary "Deploy v2.14" -- ./deploy.sh v2.14
variantgate ask --action db.migrate --summary "Run the March migration" --timeout 600
variantgate withdraw REQUEST_ID
variantgate outcome REQUEST_ID succeeded --note "migrated 12 tables"
```

Exit codes: 0 approved, 1 not approved, 2 a mistake or an unreachable API, 3 approved only with changes (`run` never runs its command then). `python -m variantgate` does the same.

## Checking a webhook

A workspace on Pro or higher can send signed webhooks to your own systems. `verify_webhook` checks one the Standard Webhooks way, with a constant-time compare, refuses a timestamp more than five minutes from now, and returns the event. Pass the body exactly as it arrived.

```python
import os

from flask import Flask, request
from variantgate import WebhookVerificationError, verify_webhook

app = Flask(__name__)


@app.post("/variantgate")
def variantgate_webhook():
    try:
        event = verify_webhook(
            os.environ["VARIANTGATE_WEBHOOK_SECRET"], request.headers, request.get_data()
        )
    except WebhookVerificationError:
        return "", 400
    if event["type"] == "request.approved":
        resume_agent(event["data"]["request_id"])
    return "", 204
```

A webhook is a notification, never a permission: before acting, the agent still reads its request with `client.check(id)` and acts only when `allowed` is true.

## Sources: show what the agent read

An agent that reads an email, a web page or a ticket can be steered by text inside it. Have your code (not the model) list what the agent read with the request, so the person deciding sees that an email arrived just before the agent asked to pay someone:

```python
from variantgate import Sources, require_approval

read = Sources()
read.user("Pay the Acme invoice")  # the person's instruction: trusted
read.email("Email from billing@acme.com", email.text)  # untrusted
read.web(page.url, page.text)  # untrusted
read.tool("orders.lookup", json.dumps(row), trusted=True)  # your own lookup

with require_approval(
    "payment.send", "Pay Acme 1,200.00 EUR", amount="1200.00", currency="EUR", sources=read.list()
):
    pay(invoice)
```

`user`, `email`, `web`, `document`, `ticket`, `chat`, `tool`, `agent` and `other` each take a label and, optionally, the part of the text that led to the request. Everything but `user` is untrusted unless you pass `trusted=True`; vouch only for text no outsider or model could have written. When the agent read anything untrusted, no `allow` rule approves the request on its own: a person decides, and sees which values in `details` (emails, hosts, account numbers) came from untrusted text and any untrusted text that reads like orders to an AI. Untrusted input never makes a request easier to approve.

Labels are cut to 200 characters and excerpts to 2,000 (never splitting a character), ending in `…`. A blank label becomes the kind's name. A request lists at most 10 inputs. With more, `list()` keeps 9 as they are, in the order read, choosing untrusted inputs with text first, then trusted ones with text (such as the person's instruction), then the rest, newest first within each group. The others are folded into one `other` entry, "N more inputs", whose excerpt joins their texts, untrusted first, each after its label, cut to 2,000 characters; it is untrusted if any of them was. So up to 9 inputs with text keep their text whole, untrusted text before trusted; past that, text in the folded entry may be cut. All excerpts together are kept to 32,000 UTF-8 bytes, well inside the API's 64 KB body limit: when they would take more, trusted excerpts are shortened first, then untrusted ones from the oldest, each cut between characters and ending in `…` (one with no room left is dropped). `sources=` also takes plain dicts (`{"kind": ..., "label": ..., "excerpt": ..., "trust": ...}`), and works with `ask`, `wait_for_approval`, `guard` and `require_approval`. The agent's own reads of a request never show the sources back.

## Preview: show what the action will do

A summary is the agent's description of an action. A preview is the thing itself, made by your code before it asks: the email as it will go out, the diff, the SQL with the row count a dry run found, or the records the change touches. The person deciding sees it next to checks that compare it with the rest of the request, such as a preview sending to an address the details do not name, a row count far from the one in the summary, or a diff that edits CI or agent settings. While any check finds something, no `allow` rule approves the request on its own.

```python
from variantgate import require_approval

statement = "DELETE FROM users WHERE email LIKE '%@test.example'"
preview = {"kind": "sql", "statement": statement, "rows_affected": 3}  # from a rolled-back dry run

with require_approval("database.delete", "Delete the 3 test accounts", preview=preview):
    db.execute(statement)
```

The other kinds:

```python
{"kind": "email", "to": ["ana@example.com"], "subject": "Invoice 1042", "body": rendered}
{"kind": "diff", "patch": git_diff_output}
{"kind": "records", "columns": ["id", "email"], "rows": first_fifty, "total": 412}
{"kind": "text", "title": "Post to #general", "body": message}
```

`EmailPreview`, `DiffPreview`, `SqlPreview`, `RecordsPreview` and `TextPreview` type them. `ask` checks the preview with `preview_problem` before sending and raises `ApprovalApiError` (`invalid_request`) when it does not fit; a preview is never cut, since a shortened diff would show less than the action does. The limits: email `to` 1 to 50 addresses, `cc` and `bcc` up to 50 each, subject 500 characters, body 20,000; patch 60,000; statement and plan 10,000 each; records 1 to 20 columns and at most 50 rows, with `total` for the full count. The whole request must still fit the API's 64 KB body limit. The preview is the agent's own claim: it helps a person see what they approve, and it never approves anything. API versions from before previews refuse the field. More: https://variantgate.com/docs/consequence-preview

## Check a receipt in your tool

When a person approves a request, the agent's read of it carries `receipt`. The tool that does the work can check it offline, with the keys from `GET https://api.variantgate.com/v1/receipt-keys`, before it moves anything:

```python
from variantgate import ReceiptError, verify_receipt

used = set()  # request ids already acted on; keep it somewhere lasting


def refund(receipt, order, keys):
    try:
        verify_receipt(
            receipt,
            keys=keys,
            workspace=WORKSPACE_ID,
            action="payment.refund",
            details=order.details,
            amount=order.total,
            currency="EUR",
            seen=used,
        )
    except ReceiptError as refused:
        return f"not approved: {refused}"
    return stripe.Refund.create(payment_intent=order.payment_id).id
```

It refuses a receipt that is not signed by a listed key, is for another workspace, action or agent key (`agent_key=`), carries other `details` than were approved, moves more than the approved amount, is older than five minutes, or was used before. Pass the amount as a `str`, `int` or `Decimal`, never a float, and keep money and long numbers in `details` as strings.

## Developing

```sh
uv run pytest
uv run coverage run -m pytest && uv run coverage report
uv run mypy && uv run ruff check && uv run ruff format --check
```
