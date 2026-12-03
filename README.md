# n8n-nodes-mindlytics

An [n8n](https://n8n.io) community node for **[Mindlytics](https://mindlytics.in)**: start workflows on WhatsApp events, reply in conversations with text, files, buttons and lists, send template messages, manage contacts, and run broadcast campaigns.

It adds two nodes: **Mindlytics WhatsApp Marketing** (actions) and **Mindlytics Trigger** (events).

## Resources

| Resource | Operations |
|---|---|
| **Conversation** | Get, Get Many, Get Messages, Reply (text or file), Send Interactive (buttons, list, link button), Mark Read (with typing), Update (status, assign) |
| **Message** | Send Template (by ID or name, with Dry Run), Get, Retry |
| **Contact** | Create, Get, Get Many, Update, Delete, Bulk Import, Opt Out, Opt In |
| **Template** | Get (any status, with Meta's rejection reason), Get Many (filter by name, category, language) |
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

To upgrade, open **Settings → Community Nodes** and click **Update** on the package.

Tested with n8n 2.30.

## Credentials

After installation, create a **Mindlytics API** credential:

| Field | Description |
|---|---|
| **API Key** | Generate one in your Mindlytics dashboard under **Settings → API Keys** (format: `wbp_api_...`) |

## Mindlytics Trigger

Needs the **Dominate plan or above**, an API key with the `webhooks:write` scope, and an n8n instance on a **public https URL** (set `N8N_WEBHOOK_URL`, or `WEBHOOK_URL` on older n8n; for local testing use `n8n start --tunnel` or a tunnel such as cloudflared).

- Activating the workflow creates a webhook in Mindlytics (it shows under **Integrations › Webhooks** as `n8n: <workflow name>`); deactivating removes it. An organization can have up to 10 webhooks, so prefer one trigger with several events and a Switch node over many triggers.
- Every delivery is checked against its `X-Mindlytics-Signature` and rejected if unsigned, tampered with or more than 5 minutes old.
- Each item is the event envelope: `{ id, type, created, api_version, deliveryId, data }`. Mindlytics retries failed deliveries with the same `id`, so skip ids you've already handled, and order by `created`.
- **Test this trigger** in the editor registers a temporary webhook. n8n removes it after the first event, so click it again for each test. **Send test** in Mindlytics is a quick way to fire one.
- In the active workflow, **Send test** events are acknowledged without running the workflow, unless you turn on **Include Test Events**.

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

### Stop WhatsApp marketing when a customer unsubscribes elsewhere

1. Your CRM or Shopify unsubscribe webhook → **Mindlytics** → Contact → **Get Many**, Search by phone, to find the contact ID
2. **Mindlytics** → Contact → **Opt Out**, Reason `Unsubscribed in our CRM`

The number joins the opt-out list that campaigns, follow-ups and template sends respect, and the reason is kept in the contact's consent history. Use **Opt In** only when the customer asks to get messages again; it brings back an opted-out contact, not a blocked one.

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
3. Pick the **Audience**: tag names, custom field conditions (e.g. city is any of SURENDRANAGAR, SURENDRANAGR), and any other filter part as JSON. No parts means everyone who can get a campaign
4. Click ↻ Refresh under **Template Variables**: it lists what the template needs (the header file's https link and each variable). A filled field is the same value for everyone
5. For each contact's own value, leave that field empty and add a **Contact Field Mapping** (variable key, contact field, and a fallback, which is required)
6. Keep **Dry Run** on first: it checks every need and shows the first recipient's message and the header file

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

## Changelog

### 0.2.4
- The Mindlytics node now has two versions. Existing nodes stay on **version 1** and keep the 0.2.2 behaviour: the Tag IDs, Email, Language, Timezone, Source and Custom Fields audience filters, the old Template Variables fields, and Contact Field Mappings keyed by `apiKey`
- New nodes use **version 2**, with the 0.2.3 changes below. To move an existing node, add a new Mindlytics node and set it up again

### 0.2.3
- Needs Mindlytics API 1.6.1. Template sends and broadcasts send `variables` and `headerMediaUrl` instead of `parameters`
- Template Variables load from the template's `requires`: the header file link and every variable (named, buttons, coupon codes, offers), with Meta's sample
- Broadcasts can carry a header image, video or document (before, the link was sent in the wrong field)
- Contact Field Mappings need a fallback; the key field is no longer hidden
- Broadcast **Audience** uses the Mindlytics campaign filter: tag names (any or all), custom field conditions, and more parts as JSON. The old Tag IDs, Language, Timezone, Source, Email and Custom Fields filters are gone; set the audience again on existing Create Broadcast nodes
- Upgrading: from 0.2.4 these changes apply only to new (version 2) nodes; existing nodes keep working as before

### 0.2.2
- Passes n8n's community package scan (`npx @n8n/scan-community-package`)
- Mindlytics node can be used as a tool by AI Agent nodes
- Credential shows the Mindlytics icon
- Deactivating a trigger now reports Mindlytics API errors instead of failing silently (an already deleted webhook still counts as success)

### 0.2.1
- Contact **Opt Out** and **Opt In**, with a reason kept in the consent history
- Template **Get** returns a template in any status, with Meta's rejection reason
- Template **Get Many** can filter by exact template **Name**

### 0.2.0
- New **Mindlytics Trigger** node for webhook events, with signature verification
- New **Conversation** resource: reply with text or files, send buttons, lists and link buttons, mark read, resolve and assign
- New **Media** (upload) and **Account** (Get Me, Get Team) resources
- Message **Retry**, Broadcast **Delete**, Send Template **by name**, **Dry Run**, automatic idempotency keys
- Clearer errors with Mindlytics' code, hint and request ID
- Credential test now calls `/api/v1/me`

## Development

```bash
npm install
npm run build    # compile to dist/
npm run lint     # n8n community-node lint rules
npm run check    # build + self-checks (signatures, interactive limits, idempotency)
```

To try it in n8n, point `N8N_CUSTOM_EXTENSIONS` at a folder containing the built package and start n8n.

**Releasing:** bump `version` in `package.json`, merge to `main`, then push a tag `vX.Y.Z`. GitHub Actions stages the version on npm through trusted publishing (with provenance). It goes live after a maintainer approves it under **npmjs.com → n8n-nodes-mindlytics → Staged** or with `npm stage approve <stage-id>`.

## Links

- [Mindlytics](https://mindlytics.in)
- [Documentation](https://docs.mindlytics.in)
- [OpenAPI Spec](https://wbp-api.mindlytics.in/api/v1/openapi.json)
- [n8n Community Nodes docs](https://docs.n8n.io/integrations/community-nodes/)

## License

[MIT](LICENSE)
