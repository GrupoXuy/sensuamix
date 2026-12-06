import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = { "Content-Type": "application/json" };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

function env(name: string): string {
  return Deno.env.get(name)?.trim() ?? "";
}

function getServiceKey(): string {
  const direct = env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SECRET_KEY");
  if (direct) return direct;
  const raw = env("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed.default === "string") return parsed.default;
    } catch { /* no-op */ }
  }
  return "";
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifySignature(raw: string, signature: string, secret: string): Promise<boolean> {
  if (!signature.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw));
  const expected = hex(digest);
  const received = signature.slice(7).toLowerCase();
  if (expected.length !== received.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ received.charCodeAt(i);
  return mismatch === 0;
}

const supabaseUrl = env("SUPABASE_URL");
const serviceKey = getServiceKey();
const db = supabaseUrl && serviceKey
  ? createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

async function sendWhatsAppText(to: string, body: string, conversationId: string, contactId: string) {
  const token = env("META_ACCESS_TOKEN");
  const phoneNumberId = env("META_PHONE_NUMBER_ID");
  if (!token || !phoneNumberId) throw new Error("WhatsApp Cloud API credentials are not configured");

  const version = env("META_GRAPH_API_VERSION") || "v27.0";
  const response = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body },
    }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`Meta send failed: ${JSON.stringify(result).slice(0, 500)}`);

  const wamid = result?.messages?.[0]?.id ?? null;
  await db!.from("whatsapp_messages").insert({
    conversation_id: conversationId,
    contact_id: contactId,
    wamid,
    direction: "outbound",
    message_type: "text",
    body,
    status: "sent",
    sent_at: new Date().toISOString(),
  });
  await db!.from("whatsapp_conversations").update({
    last_message_at: new Date().toISOString(),
    last_outbound_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("id", conversationId);
}

function isYes(text: string): boolean {
  return /^(sim|s|confirmo|tenho 18|18 anos|sou maior|maior de idade|confirmar)$/i.test(text.trim());
}
function isNo(text: string): boolean {
  return /^(não|nao|n|menor|sou menor|não tenho 18|nao tenho 18)$/i.test(text.trim());
}
function wantsHuman(text: string): boolean {
  return /\b(atendente|humano|pessoa|consultor|consultora|falar com alguém|falar com alguem|atendimento humano)\b/i.test(text);
}

function fallbackReply(text: string): string {
  const t = text.toLowerCase();
  if (/vitrine|catálogo|catalogo|produto|produtos|lingerie|bem-estar/.test(t)) {
    return "Claro! 💜 Você pode conhecer nossa vitrine em https://sensuamix.vercel.app. Se me disser o que procura, posso orientar você por aqui.";
  }
  if (/pedido|compra|status|rastreamento|rastreio/.test(t)) {
    return "Vou ajudar com seu pedido. Por segurança, envie o código do pedido ou informe o e-mail usado na compra. Se preferir, digite ATENDENTE para falar com nossa equipe.";
  }
  if (/entrega|frete|prazo|cep/.test(t)) {
    return "As entregas são atendidas conforme a disponibilidade e confirmação do pedido. Nosso atendimento informa prazo e frete antes da finalização. 💜";
  }
  if (/pagamento|pix|cartão|cartao|dinheiro/.test(t)) {
    return "A finalização e a confirmação do pagamento são feitas diretamente com nossa equipe pelo WhatsApp. Não envie dados completos de cartão por aqui.";
  }
  if (/troca|devolução|devolucao|privacidade/.test(t)) {
    return "Posso encaminhar sua solicitação para nossa equipe especializada. Digite ATENDENTE para continuar.";
  }
  return "Estou aqui para ajudar! 💜 Você pode perguntar sobre produtos, vitrine, pedidos, entrega ou pagamento. Se quiser falar com uma pessoa, digite ATENDENTE.";
}

async function aiReply(phone: string, conversationId: string, currentText: string): Promise<string> {
  const apiKey = env("OPENAI_API_KEY");
  if (!apiKey || !db) return fallbackReply(currentText);

  const { data } = await db.from("whatsapp_messages")
    .select("direction,body")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(9);

  const history = (data ?? []).reverse().filter((m) => m.body).map((m) => ({
    role: m.direction === "outbound" ? "assistant" : "user",
    content: m.body,
  }));

  const { data: products } = await db.from("products")
    .select("name,category,short_description,description")
    .eq("is_published", true)
    .limit(30);

  const catalog = (products ?? []).map((p) =>
    `- ${p.name} | categoria: ${p.category} | ${p.short_description ?? p.description ?? ""}`
  ).join("\n");

  const instructions = `Você é Suh, assistente virtual oficial da SensuaMix, loja online brasileira de lingerie e bem-estar íntimo para adultos. Seja acolhedora, discreta, objetiva e natural em português do Brasil. Use emojis com moderação. O cliente já confirmou ter 18 anos ou mais. Ajude com informações gerais, navegação da vitrine, dúvidas e encaminhamento de pedidos. Nunca invente preços, disponibilidade, frete, prazos, políticas ou status de pedidos. Se a informação não estiver no catálogo ou contexto, diga que a equipe confirmará. Não solicite dados completos de cartão, senhas ou documentos pelo chat. Para pagamento, informe que a equipe orienta o fechamento no WhatsApp. Para reclamações, solicitações sensíveis ou pedido de pessoa, encaminhe para atendimento humano e instrua a digitar ATENDENTE. Não faça diagnóstico nem alegações médicas. Responda com brevidade.\n\nCatálogo publicado disponível:\n${catalog || "Catálogo não carregado; não afirme detalhes de produtos."}`;

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env("OPENAI_MODEL") || "gpt-5.5",
      instructions,
      input: history.length ? history : [{ role: "user", content: currentText }],
      max_output_tokens: 280,
    }),
  });

  if (!response.ok) return fallbackReply(currentText);
  const result = await response.json();
  const answer = typeof result.output_text === "string" ? result.output_text.trim() : "";
  return answer || fallbackReply(currentText);
}

async function handleIncoming(value: any) {
  if (!db) throw new Error("Database credentials are not configured");
  const contacts = value.contacts ?? [];

  for (const message of value.messages ?? []) {
    const waId = String(message.from ?? "");
    if (!/^\d{7,20}$/.test(waId)) continue;

    const contactData = contacts.find((c: any) => c.wa_id === waId);
    const profileName = contactData?.profile?.name ?? null;
    const phoneE164 = `+${waId}`;

    const { data: existingContact, error: contactReadError } = await db
      .from("whatsapp_contacts").select("*").eq("wa_id", waId).maybeSingle();
    if (contactReadError) throw contactReadError;

    let customerId = existingContact?.customer_id ?? null;
    if (!customerId) {
      const { data: customer } = await db.from("customer_profiles")
        .select("id").or(`phone.eq.${phoneE164},whatsapp.eq.${phoneE164}`).limit(1).maybeSingle();
      customerId = customer?.id ?? null;
    }

    const { data: contact, error: contactError } = await db.from("whatsapp_contacts")
      .upsert({
        wa_id: waId,
        phone_e164: phoneE164,
        display_name: profileName ?? existingContact?.display_name ?? null,
        customer_id: customerId,
        last_seen_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: "wa_id" }).select("*").single();
    if (contactError) throw contactError;

    const { data: priorConversation } = await db.from("whatsapp_conversations")
      .select("*").eq("contact_id", contact.id).in("status", ["open", "waiting_human"])
      .order("created_at", { ascending: false }).limit(1).maybeSingle();

    let conversation = priorConversation;
    if (!conversation) {
      const { data, error } = await db.from("whatsapp_conversations")
        .insert({ contact_id: contact.id, status: "open" }).select("*").single();
      if (error) throw error;
      conversation = data;
    }

    const messageType = String(message.type ?? "unknown");
    const body = message.text?.body
      ?? message.button?.text
      ?? message.interactive?.button_reply?.title
      ?? message.interactive?.list_reply?.title
      ?? message.image?.caption
      ?? message.document?.caption
      ?? "";

    const { error: insertError } = await db.from("whatsapp_messages").insert({
      conversation_id: conversation.id,
      contact_id: contact.id,
      wamid: message.id ?? null,
      direction: "inbound",
      message_type: messageType,
      body: body || (messageType === "text" ? "" : `[Mensagem do tipo ${messageType}]`),
      status: "received",
    });
    if (insertError?.code === "23505") continue;
    if (insertError) throw insertError;

    const now = new Date().toISOString();
    await db.from("whatsapp_conversations").update({
      last_message_at: now,
      last_inbound_at: now,
      updated_at: now,
    }).eq("id", conversation.id);

    if (conversation.status === "waiting_human") continue;

    const text = String(body).trim();
    let reply = "";

    if (!contact.is_adult_confirmed) {
      if (isYes(text)) {
        await db.from("whatsapp_contacts").update({
          is_adult_confirmed: true,
          adult_confirmed_at: now,
          updated_at: now,
        }).eq("id", contact.id);
        reply = "Obrigada por confirmar! 💜 Sou a Suh, assistente virtual da SensuaMix. Como posso ajudar? Você pode perguntar sobre nossa vitrine, produtos, pedidos ou entrega.";
      } else if (isNo(text)) {
        await db.from("whatsapp_conversations").update({ status: "closed", updated_at: now }).eq("id", conversation.id);
        reply = "A SensuaMix atende exclusivamente pessoas maiores de 18 anos. Obrigada por compreender.";
      } else {
        reply = "Olá! 💜 Sou a Suh, assistente virtual da SensuaMix. Antes de continuar, você confirma que tem 18 anos ou mais? Responda SIM para confirmar ou NÃO para encerrar.";
      }
    } else if (wantsHuman(text)) {
      await db.from("whatsapp_conversations").update({ status: "waiting_human", updated_at: now }).eq("id", conversation.id);
      reply = "Claro! 💜 Vou encaminhar sua conversa para nossa equipe. Uma pessoa continuará o atendimento por aqui assim que estiver disponível.";
    } else if (messageType !== "text" && !text) {
      reply = "Recebi sua mensagem! Para eu entender direitinho, pode me enviar sua dúvida em texto? Se preferir, digite ATENDENTE.";
    } else {
      reply = await aiReply(waId, conversation.id, text);
    }

    if (reply) await sendWhatsAppText(waId, reply, conversation.id, contact.id);
  }
}


async function handleAppEchoes(value: any) {
  if (!db) throw new Error("Database credentials are not configured");
  const echoes = value.smb_message_echoes ?? value.message_echoes ?? value.echoes ?? [];
  const contacts = value.contacts ?? [];
  for (const message of echoes) {
    const waId = String(message.to ?? message.recipient_id ?? message.recipient ?? "");
    if (!/^\d{7,20}$/.test(waId)) continue;
    const profile = contacts.find((c: any) => c.wa_id === waId)?.profile?.name ?? null;
    const phoneE164 = `+${waId}`;
    const { data: contact, error: contactError } = await db.from("whatsapp_contacts")
      .upsert({ wa_id: waId, phone_e164: phoneE164, display_name: profile, last_seen_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: "wa_id" })
      .select("*").single();
    if (contactError) throw contactError;
    const { data: prior } = await db.from("whatsapp_conversations")
      .select("*").eq("contact_id", contact.id).in("status", ["open","waiting_human"])
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    let conversation = prior;
    if (!conversation) {
      const { data, error } = await db.from("whatsapp_conversations")
        .insert({ contact_id: contact.id, status: "open" }).select("*").single();
      if (error) throw error;
      conversation = data;
    }
    const type = String(message.type ?? "text");
    const body = message.text?.body ?? message.caption ?? message.image?.caption ?? message.document?.caption ?? message.video?.caption ?? "";
    const { error: insertError } = await db.from("whatsapp_messages").insert({
      conversation_id: conversation.id, contact_id: contact.id, wamid: message.id ?? null,
      direction: "outbound", source: "whatsapp_business_app", message_type: type,
      body: body || (type === "text" ? "" : `[Mensagem enviada pelo aplicativo: ${type}]`),
      status: "sent", sent_at: message.timestamp ? new Date(Number(message.timestamp) * 1000).toISOString() : new Date().toISOString(),
    });
    if (insertError?.code === "23505") continue;
    if (insertError) throw insertError;
    const now = new Date().toISOString();
    await db.from("whatsapp_conversations").update({
      last_message_at: now, last_outbound_at: now, updated_at: now,
    }).eq("id", conversation.id);
  }
}

async function handleStatuses(value: any) {
  if (!db) return;
  for (const status of value.statuses ?? []) {
    const mapped = ["sent", "delivered", "read", "failed"].includes(status.status)
      ? status.status
      : "sent";
    const update: Record<string, unknown> = { status: mapped };
    if (mapped === "failed") update.error_message = JSON.stringify(status.errors ?? []).slice(0, 500);
    await db.from("whatsapp_messages").update(update).eq("wamid", status.id);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") {
    const url = new URL(req.url);
    if (url.searchParams.get("health") === "1") {
      return json({
        ok: true,
        databaseConfigured: Boolean(db),
        metaWebhookConfigured: Boolean(env("META_VERIFY_TOKEN") && env("META_APP_SECRET")),
        whatsappSendConfigured: Boolean(env("META_ACCESS_TOKEN") && env("META_PHONE_NUMBER_ID")),
        aiConfigured: Boolean(env("OPENAI_API_KEY")),
      });
    }
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    const verifyToken = env("META_VERIFY_TOKEN");
    if (!verifyToken) return new Response("Webhook not configured", { status: 503 });
    if (mode === "subscribe" && token === verifyToken && challenge) {
      return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (req.method === "POST") {
    const appSecret = env("META_APP_SECRET");
    if (!appSecret) return json({ error: "Webhook not configured" }, 503);
    const raw = await req.text();
    const signature = req.headers.get("x-hub-signature-256") ?? "";
    if (!await verifySignature(raw, signature, appSecret)) return json({ error: "Invalid signature" }, 401);

    let payload: any;
    try { payload = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
    if (payload.object !== "whatsapp_business_account") return json({ received: true });

    try {
      for (const entry of payload.entry ?? []) {
        for (const change of entry.changes ?? []) {
          const value = change.value ?? {};
          if (change.field === "messages") {
            if (value.messages?.length) await handleIncoming(value);
            if (value.smb_message_echoes?.length || value.message_echoes?.length) await handleAppEchoes(value);
            if (value.statuses?.length) await handleStatuses(value);
          } else if (change.field === "smb_message_echoes") {
            await handleAppEchoes({ ...value, smb_message_echoes: value.message_echoes ?? value.smb_message_echoes ?? value.messages ?? value.echoes ?? [] });
          }
        }
      }
      return json({ received: true });
    } catch (error) {
      console.error("WhatsApp webhook processing failed", error);
      return json({ error: "Webhook processing failed" }, 500);
    }
  }

  return json({ error: "Method not allowed" }, 405);
});
