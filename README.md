# n8n-nodes-mindlytics

An [n8n](https://n8n.io) community node for **[Mindlytics](https://mindlytics.in)**: start workflows on WhatsApp events, reply in conversations with text, files, buttons and lists, send template messages, manage contacts, and run broadcast campaigns.

It adds two nodes: **Mindlytics WhatsApp Marketing** (actions) and **Mindlytics Trigger** (events).

## Resources

| Resource | Operations |
|---|---|
| **Conversation** | Get, Get Many, Get Messages, Reply (text or file), Send Interactive (buttons, list, link button), Mark Read (with typing), Update (status, assign) |
| **Message** | Send Template (by ID or name, with Dry Run), Get, Retry |
| **Contact** | Create, Get, Get Many, Update, Delete, Bulk Import |
| **Template** | Get, Get Many |
| **Broadcast** | Create (with Dry Run), Get, Get Many, Delete |
| **Media** | Upload |
| **Account** | Get Me, Get Team |

### Trigger events

`message.received`, `message.status`, `conversation.status_changed`, `conversation.assigned`, `contact.created`, `contact.opted_out`, `template.status_changed`, `broadcast.completed`, `account.quality_changed`, `account.messaging_limit_changed`, or **All Events**. The list loads live from Mindlytics, so new events show up without updating the node.

## Installation

In your n8n instance go to **Settings → Community Nodes**, click **Install**, and enter:

```
n8n-nodes-mindlytics
```

## Credentials

After installation, create a **Mindlytics API** credential:

| Field | Description |
|---|---|
| **API Key** | Generate one in your Mindlytics dashboard under **Settings → API Keys** (format: `wbp_api_...`) |

## Mindlytics Trigger

Needs the **Dominate plan or above**, an API key with the `webhooks:write` scope, and an n8n instance on a **public https URL** (set `WEBHOOK_URL`; for local testing use a tunnel).

- Activating the workflow creates a webhook in Mindlytics (it shows under **Integrations › Webhooks** as `n8n: <workflow name>`); deactivating removes it. An organization can have up to 10 webhooks, so prefer one trigger with several events and a Switch node over many triggers.
- Every delivery is checked against its `X-Mindlytics-Signature` and rejected if unsigned, tampered with or more than 5 minutes old.
- Each item is the event envelope: `{ id, type, created, api_version, deliveryId, data }`. Mindlytics retries failed deliveries with the same `id`, so skip ids you've already handled, and order by `created`.
- **Send test** in Mindlytics reaches the editor while you listen for a test event. In the active workflow it's ignored unless you turn on **Include Test Events**.

## Usage Examples

### Reply to customers with buttons and branch on the tap

A tap arrives as another `message.received`, so one workflow handles both:

1. **Mindlytics Trigger** → Events: `message.received`
2. **Switch** on `{{ $json.data.message.reply?.id ?? 'none' }}`:
   - `none` (the customer typed something) → **Mindlytics** → Conversation → **Send Interactive**, Conversation **By ID** `{{ $json.data.conversation.id }}`, Type **Reply Buttons** with IDs `track` and `agent`
   - `track` → Conversation → **Reply** with the tracking link
   - `agent` → Conversation → **Update**, Assign To a teammate

Match on `reply.id`, never on the message text (the text is an inbox label like `Button: Track`). `reply` is `{ type: "button" | "list" | "template_button", id, title }` for taps and `null` for anything else.

Free-form replies (Reply, Send Interactive) only work within **24 hours of the customer's last message**; after that you get `WINDOW_CLOSED`, so send a template instead. Conversation → Get returns `replyWindow.open` if you want to branch first. A reply from n8n stops the Mindlytics AI agent on that chat, like a teammate's reply.

### Send a Template Message

1. Set Resource → **Message**, Operation → **Send Template**
2. Pick a contact **From List**, enter a **Contact ID**, or enter a **Phone Number** directly (the contact is created automatically if it doesn't exist)
3. Pick a **Template** and fill in any header / body / button variables

### Bulk Import Contacts

1. Set Resource → **Contact**, Operation → **Bulk Import**
2. Provide a JSON array:

```json
[
  { "phoneNumber": "+919876543210", "name": "John Doe", "tags": ["vip"] },
  { "phoneNumber": "+919876543211", "name": "Jane Smith" }
]
```

### Create a Broadcast Campaign

1. Set Resource → **Broadcast**, Operation → **Create**
2. Choose a Template
3. Set at least one **Audience** filter (Tag IDs, Language, Source, etc.)
4. Optionally add static parameters or per-contact field mappings for personalisation

### List Broadcasts

1. Set Resource → **Broadcast**, Operation → **Get Many**
2. Filter by status (Sent, Scheduled, Failed, …) or enable **Return All** to auto-paginate

## Notes

- Phone numbers must be in **E.164 format** (e.g. `+919876543210`) or without the leading `+` (e.g. `919876543210`) — the API adds it automatically
- Only **APPROVED** templates can be sent
- Contacts must be **ACTIVE** and not opted out to receive messages
- **Get Many** operations support **Return All** to auto-paginate large result sets
- Sends and creates carry an `Idempotency-Key` derived from the execution, so n8n's **Retry On Fail** never sends twice. Set your own key under Options if you need control across executions
- Errors show Mindlytics' error code, hint and request ID (quote the request ID to hello@mindlytics.in). With **Continue On Fail**, failed items output `{ error, code }`

## Links

- [Mindlytics](https://mindlytics.in)
- [Documentation](https://docs.mindlytics.in)
- [OpenAPI Spec](https://wbp-api.mindlytics.in/api/v1/openapi.json)
- [n8n Community Nodes docs](https://docs.n8n.io/integrations/community-nodes/)

## License

[MIT](LICENSE)
