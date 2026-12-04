-- 0077 · Auditoría 5S: jefes por área / cultivo / planta / zona (para el correo de resultados)
--   Antes la equivalencia vivía en el código (correo.js). Ahora se revisa y edita en
--   Auditoría 5S → Catálogo → «Jefes por área». Cultivo, planta y zona son opcionales:
--   vacío = aplica a todos. El correo usa la regla más específica (planta > cultivo > general)
--   y suma los jefes de una zona concreta si esa zona está en la auditoría.

create table if not exists public.s5_jefes_area (
  id bigint generated always as identity primary key,
  area_id int not null references public.s5_areas(id),
  cultivo_id int references public.s5_cultivos(id),
  planta text,
  zona_id int references public.s5_zonas(id),
  nombre text not null check (btrim(nombre) <> ''),
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid()
);
create index if not exists s5_jefes_area_area on public.s5_jefes_area(area_id);
alter table public.s5_jefes_area enable row level security;

drop policy if exists s5_jefes_area_select on public.s5_jefes_area;
create policy s5_jefes_area_select on public.s5_jefes_area for select to authenticated
  using (public.rol_actual() in ('admin', 'captura', 'visor'));
drop policy if exists s5_jefes_area_admin on public.s5_jefes_area;
create policy s5_jefes_area_admin on public.s5_jefes_area for all to authenticated
  using (public.rol_actual() = 'admin') with check (public.rol_actual() = 'admin');
grant select, insert, update, delete on public.s5_jefes_area to authenticated;

-- Carga inicial (equivalencia con Cliente interno revisada el 2026-12-03)
insert into public.s5_jefes_area (area_id, cultivo_id, planta, nombre)
select a.id, c.id, v.planta, v.nombre
from (values
  ('Producción', 'Uva', null, 'Alan Borja'),
  ('Producción', 'Cítrico', null, 'Jesus Huaman'),
  ('Producción', 'Cítrico', null, 'Nestor Tasaico'),
  ('Producción', 'Arándano', null, 'Lily Rodriguez'),
  ('Producción', 'Arándano', null, 'Verónica de La Cruz'),
  ('Limpieza', 'Uva', 'Planta Don Carlos', 'Lily Rodriguez'),
  ('Limpieza', 'Uva', 'Planta Los Molinos', 'Jesus Huaman'),
  ('Frío', 'Cítrico', null, 'Jesus Huaman'),
  ('Frío', 'Cítrico', null, 'Nestor Tasaico'),
  ('Frío', 'Arándano', null, 'Lily Rodriguez'),
  ('Frío', 'Arándano', null, 'Verónica de La Cruz'),
  ('Mantenimiento', null, null, 'Daniel Buleje'),
  ('Manejo de Información', null, null, 'Jaime Ardiles'),
  ('Calidad', null, null, 'Kevin Diaz'),
  ('Despacho', null, null, 'Ernesto Coronel'),
  ('Sanitización', null, null, 'José Santos'),
  ('Servicios Generales', null, null, 'José Santos'),
  ('Ingeniería', null, null, 'Jade Carbajo'),
  ('Ingeniería', null, null, 'Jean Rios'),
  ('PCP', null, null, 'Jade Carbajo'),
  ('PCP', null, null, 'Jean Rios')
) v(area, cultivo, planta, nombre)
join public.s5_areas a on a.nombre = v.area
left join public.s5_cultivos c on c.nombre = v.cultivo
where not exists (select 1 from public.s5_jefes_area);
