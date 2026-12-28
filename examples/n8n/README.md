# Try a human approval in n8n

[Download invoice.json](https://raw.githubusercontent.com/Clensh/variantgate-agent/main/examples/n8n/invoice.json) and save it as a JSON file. The workflow previews a fictional €42 invoice. It has a manual trigger, one HTTP request, one If node and two text outputs. Nothing sends an invoice, charges a card or calls a model.

## Try a denial first

1. In a new n8n workflow, open the menu and choose **Import from File**. Pick [invoice.json](invoice.json). Leave the workflow unpublished.
2. [Open VariantGate](https://variantgate.com/login?from=n8n-invoice&utm_source=github&utm_medium=example&utm_campaign=n8n_invoice) and make an agent key under **Agents** in a free workspace. Use a workspace without rules that answer for you. Keep the inbox open in a second tab.
3. In **Ask**, check the destination is `https://api.variantgate.com/v1/requests`. Select or create a **Header Auth** credential. Set **Name** to `Authorization` and **Value** to `Bearer ` followed by your agent key, with one space between them. Keep the key in the credential. Never paste it into the workflow JSON.
4. Choose **Execute workflow**. In the inbox, deny the request from `n8n-invoices` within 30 seconds. Back in n8n, open **Stop** and look for `No preview`.
5. Execute the whole workflow again and approve without edits. Open **Preview** to see `INV-42 · EUR 42.00 · preview only`. Compare the two request IDs. Each execution asks once and uses one request from your quota.

## Why did it stop?

The If node needs all four fields in the same response.

| Field | Required value | Example that stops |
| --- | --- | --- |
| `status` | `"approved"` | Nobody answered in time |
| `allowed` | Boolean `true` | The cancellation window is still open |
| `paused` | Boolean `false` | The workspace is paused |
| `changed` | Boolean `false` | The reviewer lowered the amount to €20 |

A missing field also stops the preview. If **Ask** itself fails, neither branch runs. Check its credential and the inbox before retrying. A network timeout can leave a request in the inbox. This workflow never resumes a previous run.

The inbox stores the request and decision. n8n execution history may retain the full HTTP response, including reviewer information. Use sample data and keep the execution private. Remove the credential and revoke the agent key when finished.

For longer reviews, see [how to poll for a decision in n8n](https://variantgate.com/docs/integrations/n8n-zapier?utm_source=github&utm_medium=example&utm_campaign=n8n_invoice#n8n). Before adapting this to a real action, read the current decision again immediately before acting and prevent duplicate sends on retries.

## Check the branches without an account

From the repository root, with Docker installed, run the following command. The first run downloads n8n 2.50.20. The container runs with external networking disabled.

```sh
docker run --rm --network none -e N8N_DIAGNOSTICS_ENABLED=false \
  -v "$PWD/examples/n8n:/work:ro" --entrypoint node \
  n8nio/n8n:2.50.20 --test /work/replay.mjs
```

[The replay](replay.mjs) imports a copy with a temporary credential and a loopback URL. A local server returns 13 sample answers in one array so n8n processes them together. Look for 14 passing checks, one for the request and one per answer. Only the unchanged approval should reach Preview. The real API returns one answer per request.
