# Suh — WhatsApp Business API setup

## Current implementation

- Supabase project: `wkikpqfusgwpbrnrnlfi`
- Edge Functions: `suh-whatsapp-webhook` (Meta inbound webhook) and `suh-whatsapp-admin` (authenticated human replies from the admin panel)
- Webhook URL: `https://wkikpqfusgwpbrnrnlfi.supabase.co/functions/v1/suh-whatsapp-webhook`
- Health check: `https://wkikpqfusgwpbrnrnlfi.supabase.co/functions/v1/suh-whatsapp-webhook?health=1`
- Meta Graph API version default: `v26.0`
- Database tables: `whatsapp_contacts`, `whatsapp_conversations`, `whatsapp_messages`
- The three tables have RLS enabled; only authenticated users whose `app_metadata.role` is `sensuamix_admin` can access them through the Data API.
- Webhook requests are checked using Meta's `X-Hub-Signature-256` HMAC-SHA256 signature.
- The first interaction requires an explicit 18+ confirmation. A negative answer ends the conversation.
- The keyword ATENDENTE pauses automation and marks the conversation as waiting for a human. Administrators can reply from the new WhatsApp inbox in `/admin`.
- Replies are triggered only by customer-initiated inbound messages; there is no campaign/broadcast sender.

## Required Supabase Edge Function secrets

Set these in Supabase Dashboard → Edge Functions → Secrets. Never commit their values to GitHub.

| Secret | Purpose |
|---|---|
| `META_VERIFY_TOKEN` | Random string chosen by SensuaMix and entered in Meta webhook settings |
| `META_APP_SECRET` | App Secret from the Meta developer app; validates webhook signatures |
| `META_ACCESS_TOKEN` | Access token with WhatsApp messaging permission |
| `META_PHONE_NUMBER_ID` | Phone Number ID from WhatsApp Manager / API setup |
| `OPENAI_API_KEY` | Enables natural-language responses; without it, safe menu-based fallback replies are used |
| `OPENAI_MODEL` | Optional model override; defaults to `gpt-5.5` |
| `META_GRAPH_API_VERSION` | Optional Graph API version override; defaults to `v26.0` |

Supabase normally injects `SUPABASE_URL` and a server-side service-role/secret key into Edge Functions. The function supports `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, and `SUPABASE_SECRET_KEYS.default`.

## Meta setup checklist

1. Open Meta for Developers and create/select the SensuaMix app.
2. Add the WhatsApp product/use case and connect the SensuaMix WhatsApp Business Account.
3. Confirm that the existing business number `+55 81 98213-5546` is eligible for WhatsApp Business App Coexistence if keeping the Business app active is required. Do not migrate or disconnect the app number until this is confirmed.
4. Obtain the WhatsApp Phone Number ID, WhatsApp Business Account ID, App Secret, and a production access token. Keep credentials private.
5. Add the secrets above in the SensuaMix Supabase project.
6. In Meta → WhatsApp → Configuration, set the Callback URL to the Webhook URL above and the Verify Token to the exact value stored as `META_VERIFY_TOKEN`.
7. Subscribe the app to the `messages` webhook field and subscribe the app to the WhatsApp Business Account.
8. Run Meta webhook verification. The GET endpoint returns the raw `hub.challenge` only when the verify token matches.
9. Send a test message from a separate WhatsApp account. Confirm the 18+ gate, normal reply, handoff keyword, and delivery status.
10. Only after these tests, enable the number for customer traffic.

## Operational and privacy rules

- Never put Meta tokens, App Secret, or OpenAI keys in the browser or repository.
- Do not ask customers for full card details, passwords, or sensitive documents in chat.
- Do not invent product prices, stock, delivery fees, or order status. Confirm these with the store team.
- Keep the bot and manual replies within the customer-initiated 24-hour service conversation window. The admin send endpoint blocks free-form replies after 24 hours; use an approved Meta template for eligible business-initiated messages and obtain the appropriate customer consent.
- Human handoff is triggered by `ATENDENTE`, `HUMANO`, or equivalent wording.
- Keep the 18+ confirmation before providing product-related assistance.
