-- Missing RPC or incomplete protection keeps the HTTP importer disabled.
create or replace function public.product_import_ready()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select public.is_super_admin()
    and exists (
      select 1 from pg_catalog.pg_index i
      where i.indexrelid = 'public.products_prepared_source_idx'::regclass
        and i.indisunique and i.indisvalid and i.indisready
    )
    and exists (
      select 1 from pg_catalog.pg_trigger t
      where t.tgrelid = 'public.products'::regclass
        and t.tgname = 'guard_product_import_origin'
        and t.tgfoid = 'public.guard_product_import_origin()'::regprocedure
        and t.tgenabled in ('O', 'A') and not t.tgisinternal
    )
    and exists (
      select 1 from pg_catalog.pg_policies p
      where p.schemaname = 'public' and p.tablename = 'profiles'
        and p.policyname = 'profiles_update_super_admin'
    )
    and not exists (
      select 1 from pg_catalog.pg_policies p
      where p.schemaname = 'public' and p.tablename = 'profiles'
        and p.policyname = 'profiles_update_own'
    );
$$;
revoke all on function public.product_import_ready() from public, anon;
grant execute on function public.product_import_ready() to authenticated;
