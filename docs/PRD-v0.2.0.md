# PRD: n8n-nodes-mindlytics v0.2.0 (Triggers, Conversations, Interactive Messages)

| | |
|---|---|
| **Status** | Draft |
| **Author** | Harsh Trivedi |
| **Date** | 2026-11-30 |
| **Current version** | 0.1.17 (npm, published 2026-05-13) |
| **Target version** | 0.2.0 |
| **API spec** | Mindlytics Public API 1.4.1: https://wbp-api.mindlytics.in/api/v1/openapi.json |
| **Backend reference** | `whatsapp-business-platform/backend/src/services/outbound-webhook.service.ts`, `routes/webhook-endpoints.shared.ts` (WBP Phase 3, commit `21170a86`) |

---

## 1. Summary

The Mindlytics Public API (v1.4.1) now has **outbound webhooks**, a **Conversations API** (including interactive replies), **media upload**, and **account/team** endpoints. Today the n8n node can only *push* to Mindlytics: send templates, manage contacts, run broadcasts. It can't *react* to anything that happens in WhatsApp.

v0.2.0 adds:

1. A **Mindlytics Trigger** node that starts workflows on Mindlytics events (message received, delivery status, opt-out, and more).
2. A **Conversation** resource for reading chats, replying, sending interactive messages (buttons, lists, link buttons), assigning, and resolving.
3. Smaller additions (message retry, broadcast delete, media upload, account info, dry run, idempotency) and fixes to existing behaviour.

Together, these make two-way WhatsApp automation possible in n8n, for example: *customer messages → AI classifies → reply with buttons → customer taps → branch*.

## 2. Problem

- n8n users can't react to WhatsApp events without polling, and the API has no list-messages-since endpoint suited to polling across all chats.
- Users who want a chatbot or support flow can only send **templates**, which are paid, need pre-approval, and aren't conversational. They can't send free-form replies within the 24-hour window.
- Some existing operations are out of step with the spec. `Template → Get` calls an endpoint that isn't in the spec, and API error details (`code`, `hint`, `request_id`) are thrown away, which makes failures hard to debug.

## 3. Goals and non-goals

### Goals
- G1: Users can start a workflow on any of the 10 Mindlytics webhook events, with no manual webhook setup.
- G2: Users can hold a full conversation from n8n: read, reply (text, media, interactive), mark read or typing, assign, resolve.
- G3: Webhook deliveries are verified (HMAC signature and timestamp) before a workflow runs.
- G4: Every operation in v0.1.17 keeps working unchanged (no breaking changes).
- G5: The node's API errors carry Mindlytics' `code`, `hint` and `request_id`.

### Non-goals (v0.2.0)
- Managing arbitrary webhooks as a resource (list, test, rotate secret, deliveries, resend). The trigger manages its own webhook. *Revisit if users ask to manage webhooks that point outside n8n.*
- AI-agent tool mode (`usableAsTool`). *A cheap follow-up in 0.2.x.*
- Template creation or editing (not in the public API).
- Polling trigger (webhooks cover it).

## 4. Users and use cases

| Persona | Use case | Needs |
|---|---|---|
| D2C store ops | New inbound message → create ticket / CRM lead | Trigger: `message.received` |
| Support team | Auto-reply FAQ with buttons; route to a human on "Talk to agent" | Trigger, Send Interactive, Update Conversation (assign) |
| Marketing | Opt-out → remove from CRM / ESP lists | Trigger: `contact.opted_out` |
| Marketing | Broadcast done → post a report to Slack | Trigger: `broadcast.completed`, Broadcast Get |
| Transactional | Template failed → retry or fall back to SMS | Trigger: `message.status`, Message Retry |
| Admin | Template rejected / quality dropped / limit changed → alert | Trigger: `template.status_changed`, `account.*` |
| AI agent builders | Inbound message → LLM → reply in-window | Trigger, Get Messages, Reply, Mark Read (typing) |

## 5. Scope

### 5.1 Mindlytics Trigger (new node), P0

**Node:** `MindlyticsTrigger`, `group: ['trigger']`, same credential (`whatsappBusinessPlatformApi`), same icons.

**Parameters**

| Param | Type | Notes |
|---|---|---|
| Events | multiOptions, `loadOptions` from `GET /api/v1/webhooks/events` | Required, at least 1. Option name = `type`, description = `description`, grouped/sorted by `group`. Includes an "All events" choice that sends `events: []` (also gets future events). |
| Options → Verify Signature | boolean, default `true` | Off only for debugging. |
| Options → Include Test Events | boolean, default `false` | `webhook.test` always passes while listening for a test event in the editor. |

**Webhook lifecycle (`webhookMethods.default`)**

| Hook | Behaviour |
|---|---|
| `checkExists` | If static data has `webhookId`: `GET /api/v1/webhooks/{id}`. 404 `WEBHOOK_NOT_FOUND` → clear static data, return false. If it exists but the URL or events differ from the current config → `PATCH` it to match, return true. If `status` is off → `PATCH {active: true}`. |
| `create` | `POST /api/v1/webhooks {name: "n8n: <workflow name>", url: <n8n webhook URL>, events}`. Store `id` and `secret` in `getWorkflowStaticData('node')`. The secret is returned **once**. |
| `delete` | `DELETE /api/v1/webhooks/{id}`; treat 404 as success; clear static data. |

**Request handling (`webhook()`)**

1. Read headers: `x-mindlytics-event-id`, `x-mindlytics-event-type`, `x-mindlytics-delivery-id`, `x-mindlytics-timestamp`, `x-mindlytics-signature`.
2. If Verify Signature is on:
   - Reject (401, no workflow run) if the timestamp is more than **5 minutes** from now.
   - Compute `'sha256=' + HMAC_SHA256(secret, `${eventId}.${timestamp}.${rawBody}`)` over the **raw body** (`req.rawBody`, never re-serialized JSON).
   - Compare with `crypto.timingSafeEqual` (equal lengths checked first). Mismatch → 401.
3. If `type === 'webhook.test'` and Include Test Events is off and the workflow is active → 200, no run.
4. Otherwise respond 200 immediately and emit one item:

```json
{
  "id": "evt_…",
  "type": "message.received",
  "created": "2026-12-02T09:41:00.000Z",
  "api_version": "2026-12-01",
  "deliveryId": "1f2e…",
  "data": { … }
}
```

The full envelope is passed through, so users can dedupe on `id` (retries and resends keep the event id) and order by `created`.

**Events (from the spec; loaded live, so new ones appear with no release)**

| Event | `data` contains |
|---|---|
| `message.received` | `message`, `conversation` (incl. `contact`, `replyWindow`) |
| `message.status` | `message` (status, sent/delivered/read/failed timestamps, `errorMessage`) |
| `conversation.status_changed` | `conversation`, `previousStatus` |
| `conversation.assigned` | `conversation` (incl. `assignedTo`) |
| `contact.created` | `contact` |
| `contact.opted_out` | `contact` |
| `template.status_changed` | template |
| `account.quality_changed` | account quality |
| `account.messaging_limit_changed` | messaging limit |
| `broadcast.completed` | broadcast with stats |
| `webhook.test` | `{message, endpointId}` (sent once, never retried, ignores the events filter) |

**Error UX on activation**

| API error | Shown to the user |
|---|---|
| 403 `PLAN_UPGRADE_REQUIRED` | "Webhooks need the Dominate plan or above. See https://mindlytics.in/pricing." |
| 403 `INSUFFICIENT_SCOPE` | "This API key needs the `webhooks:write` scope. Edit the key under Settings → API Keys." |
| 409 `WEBHOOK_LIMIT_REACHED` | "Your organization already has 10 webhooks. Remove one in Integrations › Webhooks." |
| 400 `VALIDATION_ERROR` on url | "Mindlytics needs a public https URL. Set `WEBHOOK_URL` on your n8n instance (localhost won't work; use a tunnel for testing)." |

**Delivery guarantees to document:** Mindlytics retries 8 times over about 24h on any non-2xx or a timeout over 10s. After 50 failures in a row the webhook is turned off (owners are emailed), and events while it is off are lost. `checkExists` turns it back on at the next activation.

### 5.2 Conversation resource (new), P0

Base: `/api/v1/conversations`. A conversation locator (`resourceLocator`) offers: From List (search by `search`), By ID, **By Phone** (resolves via `GET /conversations?phone=…`, takes the first match, or errors `CONVERSATION_NOT_FOUND`).

| Operation | API | Inputs | Output |
|---|---|---|---|
| Get | `GET /conversations/{id}` | Conversation | conversation (incl. `replyWindow`) |
| Get Many | `GET /conversations` | Return All / Limit; Filters: Status (OPEN/PENDING/RESOLVED/CLOSED), Phone, Assigned To (teammate list), Unassigned, Search | one item per conversation |
| Update | `PATCH /conversations/{id}` | Status, Assigned To (teammate list, or "Unassign" → `null`); at least one | conversation |
| Get Messages | `GET /conversations/{id}/messages` | Return All / Limit; Filters: Direction (inbound/outbound), Since (dateTime) | one item per message |
| Reply | `POST /conversations/{id}/messages` | Text (≤4096) and/or Media ID; Options: Upload from Binary (property name), which uploads via `POST /media` first and uses the returned `mediaId` | sent message |
| Send Interactive | `POST /conversations/{id}/messages` | See §5.3 | sent message |
| Mark Read | `POST /conversations/{id}/read` | Show Typing (bool) | `{success}` |

Behaviour notes:
- **24-hour window.** Reply and Send Interactive return `WINDOW_CLOSED` when `replyWindow.open` is false. The node shows the hint: *"The 24-hour window is closed. Use Message → Send Template instead."* Users can branch beforehand with Get → `replyWindow.open`.
- **Replying stops the AI agent** on that chat (as a teammate's reply does). This goes in the operation description.
- Reply and Send Interactive send an `Idempotency-Key` (see §5.5).

### 5.3 Interactive messages, P0

These are part of the Conversation resource (same endpoint, `interactive` field). Body text uses `text` (≤4096). Footer (≤60) is optional for all types.

| Type (`interactive.type`) | n8n inputs | Validation (client-side, before the call) |
|---|---|---|
| **Buttons** (`button`) | fixedCollection `buttons[]`: ID (≤256), Title (≤20) | 1–3 buttons; IDs unique |
| **List** (`list`) | Button Text (≤20); fixedCollection `sections[]`: Title (≤24), Rows (JSON or nested collection: ID ≤200, Title ≤24, Description ≤72). Alternative mode: **Sections (JSON)** | 1–10 sections; ≤10 rows **total**; row IDs unique |
| **Link Button** (`cta_url`) | Display Text (≤20), URL | URL is http(s) |

Client-side validation gives a clear field-level error rather than a generic `VALIDATION_ERROR`.

**Inbound taps (`reply` field, API 1.4.1).** Every message in `GET /conversations/{id}/messages` and in `message.received` / `message.status` webhooks carries `reply`:

| Customer action | `reply` |
|---|---|
| Tapped a reply button | `{ "type": "button", "id": "size_l", "title": "L" }` |
| Picked a list row | `{ "type": "list", "id": "pm", "title": "Evening", "description": "4 pm to 8 pm" }` |
| Tapped a template quick-reply button | `{ "type": "template_button", "id": "<payload>", "title": "<button text>" }` |
| Typed text, sent media, any outbound message | `null` |

- `id` is the `buttons[].id` / `rows[].id` the workflow sent, so workflows branch on `data.message.reply.id` (Switch node).
- `message.type` stays `TEXT` for a tap, and `text` is the inbox line (e.g. `"Button: L"`). **Never match on `text`.**
- Not covered: WhatsApp Flow form replies and product/cart messages.
- The README gets a "branch on a button tap" example: Trigger (`message.received`) → Switch on `{{$json.data.message.reply.id}}` → Reply.

**Status:** live in production (API 1.4.1, backend commit `073e968a`).

### 5.4 Additions to existing resources, P1

| Resource | Operation / option | API | Notes |
|---|---|---|---|
| Message | **Retry** | `POST /messages/{id}/retry` | Only FAILED, non-campaign messages; show `MESSAGE_NOT_RETRYABLE` with its message. |
| Message | Send Template → Options: **Dry Run** | `?dry_run=true` | Returns preview (text, contact, cost); nothing sent. |
| Message | Send Template → Template locator mode **By Name** (+ Language) | `templateName`, `language` | Surface `TEMPLATE_AMBIGUOUS` with `details.languages`. |
| Broadcast | **Delete** | `DELETE /broadcasts/{id}` | Cancels a scheduled or queued broadcast; `BROADCAST_SENDING` → clear error. |
| Broadcast | Create → Options: **Dry Run** | `?dry_run=true` | Recipient count + estimated Meta cost. |
| Media (new) | **Upload** | `POST /media` (multipart, field `file`, ≤16 MB) | Input: binary property name. Output: `mediaId`, `url`, `mimeType`, `size`. |
| Account (new) | **Get Me** | `GET /me` | Org, plan, key scopes, API calls left today, WhatsApp number/status/limit. |
| Account (new) | **Get Team** | `GET /team` | Also backs a `loadOptions` teammate dropdown (Conversation Update / Get Many). |

### 5.5 Cross-cutting changes and fixes, P0

| # | Change | Why |
|---|---|---|
| F1 | Credential test → `GET /api/v1/me` | Works with any valid key; the current `/templates` test fails for keys without template scope. |
| F2 | `wbpApiRequest` errors include `code`, `hint`, `request_id` (description = hint, message = `[CODE] message`) | Debuggability; branch-on-code in "Continue on Fail". |
| F3 | Auto `Idempotency-Key` (UUID per item execution) on `POST /messages/template`, `POST /broadcasts`, `POST /contacts`, `POST /contacts/bulk`, conversation replies. Option to supply your own key (expression) for cross-execution dedupe. | n8n retry-on-fail must never double-send. |
| F4 | `Template → Get`: reimplement as list-and-find (as `fetchTemplate` already does), or remove | `GET /templates/{id}` isn't in the spec. |
| F5 | Remove the trailing slash from `/api/v1/broadcasts/` | Match the spec. |
| F6 | Support "Continue on Fail" (`this.continueOnFail()`) in `execute` | Currently one bad item stops the whole run. |
| F7 | 429 handling: surface `Retry-After` in the error | Users can configure n8n retry wait. |

## 6. Technical design notes

- **Files:** add `nodes/Mindlytics/MindlyticsTrigger.node.ts`; add `descriptions/ConversationDescription.ts`, `MediaDescription.ts`, `AccountDescription.ts`; register the trigger in `package.json → n8n.nodes`.
- **Shared code:** extract the base URL constant, and make `wbpApiRequest` usable from `IHookFunctions`, `ILoadOptionsFunctions` and `IWebhookFunctions` (the type union) rather than duplicating raw `httpRequestWithAuthentication` calls in `listSearch` and `fetchTemplate`.
- **Signature verification:** Node `crypto` (built in, no new dependency). Raw body from `this.getRequestObject().rawBody`.
- **Static data:** `{ webhookId, secret }` per trigger node. Never log the secret.
- **Multipart upload:** `httpRequestWithAuthentication` with a `FormData`/`formData` body built from `this.helpers.getBinaryDataBuffer`.
- **No breaking changes:** existing parameter names, defaults and outputs stay the same. Node `version` stays `1`.

## 7. Release plan

| Phase | Content | Exit criteria |
|---|---|---|
| 1 | Fixes F1–F7 | Existing workflows pass the manual regression list (§8) |
| 2 | Trigger node | Activate/deactivate creates/deletes the webhook; signature verified; test event received in the editor |
| 3 | Conversation + Interactive | Reply / Buttons / List / Link work in-window; `WINDOW_CLOSED` handled. Branching on `reply.id` works for button, list and template quick-reply taps. |
| 4 | P1 additions | Each op verified against the live API |
| 5 | Docs + publish | README updated (new resources, trigger setup, example workflows); `npm version minor` → 0.2.0; GitHub Action publishes |

## 8. Testing

No test framework exists in the repo. Keep it that way, and add one runnable self-check:
- `scripts/verify-signature.check.js`: asserts the HMAC helper accepts a known-good `(secret, eventId, timestamp, rawBody, signature)` and rejects tampered body, wrong secret, stale timestamp, and different-length signature.

Manual checks against a Dominate test org:
1. Credential test passes with a key that has only `messages:template`.
2. Trigger: activate → webhook appears in Integrations › Webhooks; "Send test" in the app reaches the n8n editor; deactivate → webhook removed.
3. Trigger: tampered body / old timestamp → 401, no execution.
4. Trigger: delete the webhook in the app, re-activate the workflow → recreated.
5. Each event type fires end to end at least once.
6. Conversation: Reply text, Reply media (binary upload), Buttons (3), List (10 rows), Link; reply outside the window → `WINDOW_CLOSED` hint.
7. Button tap → `message.received` → Switch on `data.message.reply.id` routes correctly for button, list and template quick-reply taps; typed text has `reply: null`.
8. Send Template with n8n retry-on-fail and a forced timeout → one message only (idempotency).
9. All v0.1.17 operations unchanged.

## 9. Risks

| Risk | Mitigation |
|---|---|
| Self-hosted n8n on localhost/http can't receive webhooks (Mindlytics needs public https) | Clear activation error + README section on `WEBHOOK_URL` and tunnels |
| Plan gating (Dominate+) confuses lower-plan users | Activation error links to pricing; README states the plan requirement up front |
| Secret lost (static data cleared / workflow duplicated) | `checkExists` sees no secret → delete and recreate the webhook (or rotate via `POST /{id}/secret`) |
| Duplicated workflows share one webhook id | Static data is per-workflow; duplicates create their own webhook; 10-per-org cap documented |
| 10-webhook org cap hit by many n8n workflows | Document: one trigger with several events beats many triggers; filter with an IF/Switch node |
| Users match taps on `text` ("Button: L") and break when labels change | README and Send Interactive description say to match on `reply.id` |
| n8n workflow down for more than 50 deliveries → webhook auto-disabled, events lost | Document; `checkExists` re-enables at activation; suggest n8n queue mode for reliability |

## 10. Open questions

1. **(Backend)** Does `template.status_changed` include the rejection reason?
2. **(Product)** Should the trigger offer a "Filter by phone / conversation" option, or leave filtering to IF nodes? *Proposal: leave it to IF nodes in 0.2.0.*
3. **(Product)** Ship `usableAsTool` in 0.2.0 for AI Agent nodes, or in 0.2.1?

## Appendix A: Spec coverage after v0.2.0

| Endpoint | v0.1.17 | v0.2.0 |
|---|---|---|
| Contacts (create, list, get, update, delete, bulk) | ✅ | ✅ |
| `GET /templates` | ✅ | ✅ |
| `POST /messages/template`, `GET /messages/{id}` | ✅ | ✅ (+ dry run, by name, idempotency) |
| `POST /messages/{id}/retry` | ❌ | ✅ |
| Broadcasts create, list, get | ✅ | ✅ (+ dry run) |
| `DELETE /broadcasts/{id}` | ❌ | ✅ |
| `GET /me`, `GET /team` | ❌ | ✅ |
| Conversations (list, get, patch, messages, reply, read) | ❌ | ✅ |
| `POST /media` | ❌ | ✅ |
| Webhooks create/get/patch/delete, `GET /webhooks/events` | ❌ | ✅ (used by the trigger) |
| Webhooks test / secret / deliveries / resend | ❌ | ❌ (non-goal) |
