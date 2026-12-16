# Suh — WhatsApp Business API setup

## Current implementation

- Supabase project: `wkikpqfusgwpbrnrnlfi`
- Edge Functions: `suh-whatsapp-webhook` (Meta inbound webhook) and `suh-whatsapp-admin` (authenticated human replies from the admin panel)
- Webhook URL: `https://wkikpqfusgwpbrnrnlfi.supabase.co/functions/v1/suh-whatsapp-webhook`
- Health check: `https://wkikpqfusgwpbrnrnlfi.supabase.co/functions/v1/suh-whatsapp-webhook?health=1`
- Meta Graph API version default: `v27.0`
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
| `META_GRAPH_API_VERSION` | Optional Graph API version override; defaults to `v27.0` |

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


---

# SensuaMix — WhatsApp Business App Coexistence

## Goal
Connect +55 81 98213-5546 to the official WhatsApp Cloud API while keeping the WhatsApp Business mobile app active. This must be completed through Meta Embedded Signup's WhatsApp Business App onboarding flow. Do not use the standard phone-number registration flow and do not deregister/migrate the number manually.

## Current backend
- Webhook: `https://wkikpqfusgwpbrnrnlfi.supabase.co/functions/v1/suh-whatsapp-webhook`
- Admin reply endpoint: `https://wkikpqfusgwpbrnrnlfi.supabase.co/functions/v1/suh-whatsapp-admin`
- Graph API default: `v27.0`
- App-message echoes from the `smb_message_echoes` webhook field are saved as outbound messages with source `whatsapp_business_app`.
- `whatsapp_messages.source` distinguishes API messages from messages sent in the Business app.
- Onboarding is not complete until phone-number fields return `is_on_biz_app=true` and `platform_type=CLOUD_API`.

## Meta requirements
1. The number is active in WhatsApp Business (not consumer WhatsApp).
2. WhatsApp Business app version is 2.24.17 or newer.
3. The Meta business portfolio that owns the number is accessible to the person performing signup.
4. The Meta app is configured for Embedded Signup v5 and the WhatsApp Business app onboarding/coexistence path.
5. The integration has the Tech Provider or Solution Partner onboarding status, permissions, App Review/access level and business verification required by Meta.
6. The business owner can receive the verification code and approve connection and optional history sharing in the WhatsApp Business app.

## Meta App Dashboard
1. Create/select the SensuaMix app at https://developers.facebook.com/apps.
2. Add WhatsApp Business Platform / Embedded Signup and configure the current Embedded Signup v5 flow.
3. Add SensuaMix preview and production domains as allowed domains where requested.
4. Configure OAuth redirect/callback and session logging according to Embedded Signup v5.
5. Subscribe the app to Messaging account webhook fields: `account_update`, `history`, `smb_app_state_sync`, `smb_message_echoes`.
6. Set callback URL to the webhook URL above and verify it with the private `META_VERIFY_TOKEN`.
7. Configure `whatsapp_business_management` and `whatsapp_business_messaging`, plus any other permissions required by the selected Tech Provider flow.

## Coexistence-specific flow
- Use Embedded Signup v5. In current v5, WhatsApp Business app onboarding is enabled by default unless explicitly disabled.
- In earlier supported versions, the flow must set `extras.featureType = "whatsapp_business_app_onboarding"` and `sessionInfoVersion = "3"`.
- The customer chooses the existing WhatsApp Business app number, verifies it, and confirms the connection inside the app.
- Capture `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING`, the WABA ID, phone number ID, and exchangeable code.
- Exchange the code server-to-server for the business token. Never exchange it in browser code.
- Subscribe the app to the customer's WABA using `POST /{WABA_ID}/subscribed_apps`.
- Skip normal phone-number registration: coexistence onboarding already registered the number.
- Verify `is_on_biz_app=true` and `platform_type=CLOUD_API`.

## Sync window — do not miss it
After successful Embedded Signup, Meta allows 24 hours to request contacts and history synchronization. The customer may decline history sharing.
- Request contacts once using `POST /{PHONE_NUMBER_ID}/smb_app_data` with `sync_type: "smb_app_state_sync"`.
- Request history once using the same endpoint with `sync_type: "history"`.
- Store both Meta request IDs.
- Implement and test persistence for `smb_app_state_sync` and `history` webhooks before enabling history sync for the live number.
- Ask the business owner to keep WhatsApp Business open while synchronization runs.
- Do not repeat either request: Meta allows each once per onboarding. If the 24-hour window expires, the number may need to be offboarded and onboarded again.

## Required server-side secrets
Never commit these values to GitHub or expose them in frontend code:
- `META_APP_ID`
- `META_APP_SECRET`
- `META_CONFIG_ID` (Embedded Signup v5 configuration ID)
- `META_VERIFY_TOKEN`
- `META_ACCESS_TOKEN` (business/system-user token after onboarding)
- `META_PHONE_NUMBER_ID`
- `META_WABA_ID`
- `OPENAI_API_KEY`
- Optional `META_GRAPH_API_VERSION` (default `v27.0`)

Store long-lived access credentials only in Supabase Edge Function secrets or an appropriately encrypted server-side secret store. Do not send them to the browser.

## Operational cautions
- Do not disconnect WhatsApp Business, uninstall it, clear app data, change the registered number, or register the number in consumer WhatsApp during onboarding.
- After coexistence is enabled, supported linked devices may be unlinked and need to be paired again.
- Group chats, broadcast lists, disappearing messages, view-once messages, calls, channels and several Business app tools are not mirrored to Cloud API.
- Keep the primary WhatsApp Business app active. Meta may disconnect coexistence after prolonged inactivity or device re-registration.
- Messages sent from the mobile app are not subject to the Cloud API 24-hour service window; API messages are.
- API-sent messages are subject to applicable Cloud API pricing.
- Do not activate customer traffic until inbound messages, app-message echoes, admin replies, delivery statuses and human handoff have passed end-to-end tests.

## Remaining engineering work
- Configure Embedded Signup v5 using the actual Meta App ID and Configuration ID.
- Implement server-side code exchange and secure business-token storage.
- Subscribe the WABA to the app after signup.
- Implement one-time contacts/history sync requests and persistence of their webhooks.
- Test the full coexistence flow on the SensuaMix number before production use.
