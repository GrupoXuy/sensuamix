import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const env = (name: string) => Deno.env.get(name)?.trim() ?? "";

function getServiceKey() {
  const direct = env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SECRET_KEY");
  if (direct) return direct;
  try {
    const keys = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}");
    return typeof keys.default === "string" ? keys.default : "";
  } catch { return ""; }
}

const db = createClient(env("SUPABASE_URL"), getServiceKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Authentication required" }, 401);
  const { data: authData, error: authError } = await db.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user || user.app_metadata?.role !== "sensuamix_admin") {
    return json({ error: "Administrator access required" }, 403);
  }

  let payload: any;
  try { payload = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const conversationId = String(payload.conversation_id || "");
  const body = String(payload.body || "").trim();
  if (!conversationId || !body || body.length > 4000) {
    return json({ error: "Informe a conversa e uma mensagem de até 4.000 caracteres." }, 400);
  }

  const { data: conversation, error: conversationError } = await db
    .from("whatsapp_conversations")
    .select("id,status,last_inbound_at,contact:whatsapp_contacts(id,wa_id)")
    .eq("id", conversationId)
    .single();
  if (conversationError || !conversation) return json({ error: "Conversa não encontrada." }, 404);
  if (conversation.status === "closed") return json({ error: "Reabra a conversa antes de responder." }, 409);
  if (!conversation.last_inbound_at ||
      Date.now() - new Date(conversation.last_inbound_at).getTime() > 24 * 60 * 60 * 1000) {
    return json({ error: "A janela de atendimento de 24 horas terminou. Envie um modelo aprovado pela Meta." }, 409);
  }

  const phoneNumberId = env("META_PHONE_NUMBER_ID");
  const accessToken = env("META_ACCESS_TOKEN");
  if (!phoneNumberId || !accessToken) return json({ error: "Credenciais da API oficial ainda não foram configuradas." }, 503);

  const version = env("META_GRAPH_API_VERSION") || "v26.0";
  const recipient = conversation.contact?.wa_id;
  const sent = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "text",
      text: { preview_url: false, body },
    }),
  });
  const result = await sent.json();
  if (!sent.ok) return json({ error: "Meta não aceitou a mensagem.", details: result?.error?.message || "Falha no envio." }, 502);

  const now = new Date().toISOString();
  const insert = await db.from("whatsapp_messages").insert({
    conversation_id: conversation.id,
    contact_id: conversation.contact.id,
    wamid: result?.messages?.[0]?.id ?? null,
    direction: "outbound",
    message_type: "text",
    body,
    status: "sent",
    sent_at: now,
  });
  if (insert.error) return json({ error: "Mensagem enviada, mas não foi possível salvar o histórico." }, 500);

  await db.from("whatsapp_conversations").update({
    last_message_at: now,
    last_outbound_at: now,
    updated_at: now,
  }).eq("id", conversation.id);

  return json({ ok: true });
});
