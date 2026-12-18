-- ============================================================================
-- 0085 · Módulo «Descargas» (solo admin) y sync-sheets una vez al día
-- Reemplaza a la Google Sheet: el admin elige pestañas (las mismas del Sheet) y un rango de fechas,
-- y baja un Excel con una hoja por pestaña (Edge Function `descargas`). Las configuraciones se guardan
-- como «variantes», al estilo SAP, y se descargan con un clic.
--   · descarga_variantes  nombre + config jsonb { pestanas: [...], fechas: { modo, desde, hasta, relativo } }
--                         compartidas entre administradores; RLS solo admin.
--   · cron agritracer-sync-sheets: de */5 (≈24 sync/día, ~22 MB cada una) a una vez al día, 05:00 Lima.
--     La sincronización manual (Config › Google Sheets) sigue disponible.
--
-- Revertir:
--   drop table if exists public.descarga_variantes;
--   select cron.alter_job((select jobid from cron.job where jobname = 'agritracer-sync-sheets'), schedule := '*/5 * * * *');
-- ============================================================================

create table if not exists public.descarga_variantes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 2 and 80),
  config jsonb not null default '{}'::jsonb,
  por_defecto boolean not null default false,
  creado_por uuid references public.perfiles(id) on delete set null default auth.uid(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  usado_en timestamptz
);
create unique index if not exists descarga_variantes_nombre on public.descarga_variantes (lower(trim(nombre)));
-- Una sola variante por defecto.
create unique index if not exists descarga_variantes_defecto on public.descarga_variantes ((true)) where por_defecto;

create or replace function public.fn_descarga_variante_tocar()
returns trigger language plpgsql as $$
begin
  new.nombre := regexp_replace(trim(new.nombre), '\s+', ' ', 'g');
  if tg_op = 'UPDATE' and (new.nombre, new.config, new.por_defecto) is distinct from (old.nombre, old.config, old.por_defecto) then
    new.actualizado_en := now();
  end if;
  return new;
end;
$$;
drop trigger if exists descarga_variantes_tocar on public.descarga_variantes;
create trigger descarga_variantes_tocar before insert or update on public.descarga_variantes
  for each row execute function public.fn_descarga_variante_tocar();

alter table public.descarga_variantes enable row level security;
drop policy if exists descarga_variantes_admin on public.descarga_variantes;
create policy descarga_variantes_admin on public.descarga_variantes for all to authenticated
  using (public.rol_actual() = 'admin') with check (public.rol_actual() = 'admin');
revoke all on public.descarga_variantes from anon;
grant select, insert, update, delete on public.descarga_variantes to authenticated;

-- Variantes iniciales (idempotente).
insert into public.descarga_variantes (nombre, config, por_defecto, creado_por) values
  ('Todo (igual al Sheet)', '{"todo": true, "pestanas": [], "fechas": {"modo": "todo"}}', false, null),
  ('Arándano · últimos 7 días', '{"pestanas": ["Ciclos_BD", "ACP_BD"], "fechas": {"modo": "relativo", "relativo": "ultimos_7"}}', false, null),
  ('Uva · mes actual', '{"pestanas": ["UVA_Registros", "UVA_Etapas"], "fechas": {"modo": "relativo", "relativo": "mes_actual"}}', false, null)
on conflict do nothing;

-- Fase 0 del plan de tráfico: sync-sheets 1 vez al día (10:00 UTC = 05:00 Lima).
do $$
declare v_id bigint;
begin
  select jobid into v_id from cron.job where jobname = 'agritracer-sync-sheets';
  if v_id is not null then perform cron.alter_job(v_id, schedule := '0 10 * * *'); end if;
end $$;
