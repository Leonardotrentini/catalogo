-- Protect import origin even when an owner writes through the Data API.
-- Ordinary commercial edits preserve the previous origin unchanged.
create or replace function public.guard_product_import_origin()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  origin_changed boolean;
begin
  if tg_op = 'INSERT' then
    origin_changed := new.prepared_data is not null;
  else
    origin_changed := new.prepared_data is distinct from old.prepared_data;
  end if;
  if origin_changed
    and current_user not in ('postgres', 'service_role')
    and not public.is_super_admin() then
    raise exception 'Somente superadministradores ativos podem definir ou alterar a origem de importação.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_product_import_origin() from public, anon, authenticated;
drop trigger if exists guard_product_import_origin on public.products;
create trigger guard_product_import_origin
before insert or update of prepared_data on public.products
for each row execute function public.guard_product_import_origin();
