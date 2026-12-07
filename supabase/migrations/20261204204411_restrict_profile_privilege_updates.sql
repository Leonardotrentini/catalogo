-- Profiles include authorization fields. Common accounts may read their own
-- profile, but only active superadministrators may update profiles directly.
-- Administrative server routes already use a private service-role client.
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_update_super_admin" on public.profiles;
create policy "profiles_update_super_admin"
  on public.profiles
  for update
  to authenticated
  using ((select public.is_super_admin()))
  with check ((select public.is_super_admin()));
