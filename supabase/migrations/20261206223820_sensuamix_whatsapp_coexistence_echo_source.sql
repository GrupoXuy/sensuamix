alter table public.whatsapp_messages
  add column if not exists source text not null default 'cloud_api'
  check (source in ('cloud_api','whatsapp_business_app','system'));

create index if not exists whatsapp_messages_source_created_idx
  on public.whatsapp_messages(source, created_at desc);