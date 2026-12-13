-- Allow authenticated customers to create/update only their own profile row.
-- Does not grant access to profiles belonging to other users.
drop policy if exists "Customers insert own profile" on public.customer_profiles;
create policy "Customers insert own profile"
  on public.customer_profiles for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Customers update own profile" on public.customer_profiles;
create policy "Customers update own profile"
  on public.customer_profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
