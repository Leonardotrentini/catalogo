alter table public.products add column color_swatches jsonb not null default '{}'::jsonb check (jsonb_typeof(color_swatches) = 'object');
