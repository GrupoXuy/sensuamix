-- SensuaMix schema alignment and customer-owned profile access.
-- Idempotent: safe when some of these fields/tables already exist.

alter table public.customer_profiles
  add column if not exists first_name text,
  add column if not exists last_name text,
  add column if not exists whatsapp text,
  add column if not exists birth_date date,
  add column if not exists address_line text,
  add column if not exists address_number text,
  add column if not exists address_complement text,
  add column if not exists neighborhood text,
  add column if not exists city text,
  add column if not exists state_code text,
  add column if not exists postal_code text,
  add column if not exists country text,
  add column if not exists adult_verified_at timestamptz;

alter table public.payments
  add column if not exists payment_method text;

-- Customers can create/update only their own profile row. The ID is always
-- checked against auth.uid() on both INSERT and UPDATE.
drop policy if exists "Customers insert own profile" on public.customer_profiles;
create policy "Customers insert own profile"
  on public.customer_profiles for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Customers update own profile" on public.customer_profiles;
create policy "Customers update own profile"
  on public.customer_profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Private receipt metadata used by the admin order screen and customer history.
create table if not exists public.order_payment_receipts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  payment_id uuid references public.payments(id) on delete set null,
  bucket_id text not null default 'sensuamix-payment-receipts',
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 10485760),
  uploaded_by uuid not null references auth.users(id),
  is_current boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists order_payment_receipts_order_idx
  on public.order_payment_receipts(order_id, created_at desc);

alter table public.order_payment_receipts enable row level security;
grant select, insert, update, delete on public.order_payment_receipts to authenticated;

drop policy if exists "SensuaMix admins manage payment receipts" on public.order_payment_receipts;
create policy "SensuaMix admins manage payment receipts"
  on public.order_payment_receipts for all to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'sensuamix_admin')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'sensuamix_admin');

drop policy if exists "Customers read own payment receipts" on public.order_payment_receipts;
create policy "Customers read own payment receipts"
  on public.order_payment_receipts for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id and o.customer_id = (select auth.uid())
    )
  );

-- Keep proof files private. Only admins upload/manage; the owner of the
-- associated order may download their own current or historical receipt.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'sensuamix-payment-receipts',
  'sensuamix-payment-receipts',
  false,
  10485760,
  array['application/pdf','image/jpeg','image/png','image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "SensuaMix admins manage receipt files" on storage.objects;
create policy "SensuaMix admins manage receipt files"
  on storage.objects for all to authenticated
  using (
    bucket_id = 'sensuamix-payment-receipts'
    and (select auth.jwt() -> 'app_metadata' ->> 'role') = 'sensuamix_admin'
  )
  with check (
    bucket_id = 'sensuamix-payment-receipts'
    and (select auth.jwt() -> 'app_metadata' ->> 'role') = 'sensuamix_admin'
  );

drop policy if exists "Customers download own payment receipt files" on storage.objects;
create policy "Customers download own payment receipt files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'sensuamix-payment-receipts'
    and exists (
      select 1 from public.orders o
      where o.id::text = split_part(name, '/', 1)
        and o.customer_id = (select auth.uid())
    )
  );
