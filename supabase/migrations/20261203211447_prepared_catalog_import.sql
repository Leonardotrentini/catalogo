-- Preparador interno: origem por catálogo e dados técnicos revisados.
alter table public.products add column if not exists prepared_data jsonb;
create unique index if not exists products_prepared_source_idx
  on public.products (catalog_id, (prepared_data->>'sourceId'))
  where prepared_data->>'sourceId' is not null;
-- Mantém as políticas RLS existentes de products; nenhuma permissão é ampliada.
