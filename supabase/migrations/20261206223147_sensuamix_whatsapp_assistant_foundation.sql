create table if not exists public.whatsapp_contacts (
  id uuid primary key default gen_random_uuid(),
  wa_id text not null unique check (wa_id ~ '^[0-9]{7,20}$'),
  phone_e164 text,
  display_name text,
  customer_id uuid references public.customer_profiles(id) on delete set null,
  is_adult_confirmed boolean not null default false,
  adult_confirmed_at timestamptz,
  consent_source text not null default 'customer_initiated',
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.whatsapp_contacts(id) on delete cascade,
  status text not null default 'open' check (status in ('open','waiting_human','closed')),
  assigned_to uuid references auth.users(id) on delete set null,
  last_message_at timestamptz,
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.whatsapp_conversations(id) on delete cascade,
  contact_id uuid not null references public.whatsapp_contacts(id) on delete cascade,
  wamid text unique,
  direction text not null check (direction in ('inbound','outbound','system')),
  message_type text not null default 'text',
  body text,
  status text not null default 'received' check (status in ('received','queued','sent','delivered','read','failed','ignored')),
  error_message text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists whatsapp_conversations_contact_status_idx on public.whatsapp_conversations(contact_id, status, updated_at desc);
create index if not exists whatsapp_messages_conversation_created_idx on public.whatsapp_messages(conversation_id, created_at desc);
create index if not exists whatsapp_contacts_phone_idx on public.whatsapp_contacts(phone_e164);

alter table public.whatsapp_contacts enable row level security;
alter table public.whatsapp_conversations enable row level security;
alter table public.whatsapp_messages enable row level security;

revoke all on public.whatsapp_contacts, public.whatsapp_conversations, public.whatsapp_messages from anon, public;
grant select, insert, update, delete on public.whatsapp_contacts, public.whatsapp_conversations, public.whatsapp_messages to authenticated;
grant all on public.whatsapp_contacts, public.whatsapp_conversations, public.whatsapp_messages to service_role;

drop policy if exists "SensuaMix admins manage WhatsApp contacts" on public.whatsapp_contacts;
create policy "SensuaMix admins manage WhatsApp contacts" on public.whatsapp_contacts for all to authenticated
using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'sensuamix_admin')
with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'sensuamix_admin');

drop policy if exists "SensuaMix admins manage WhatsApp conversations" on public.whatsapp_conversations;
create policy "SensuaMix admins manage WhatsApp conversations" on public.whatsapp_conversations for all to authenticated
using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'sensuamix_admin')
with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'sensuamix_admin');

drop policy if exists "SensuaMix admins manage WhatsApp messages" on public.whatsapp_messages;
create policy "SensuaMix admins manage WhatsApp messages" on public.whatsapp_messages for all to authenticated
using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'sensuamix_admin')
with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'sensuamix_admin');
