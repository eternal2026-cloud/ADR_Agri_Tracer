-- 0079 · Auditoría 5S: zonas por planta y zonas agregadas con la auditoría ya iniciada
--
--   · s5_zonas.plantas (text[]): en qué plantas existe la zona. NULL = en todas (lo de siempre).
--     Así Frío de Uva en Planta Los Molinos puede tener «Pulmón» y Planta Don Carlos no.
--   · Una auditoría solo muestra / evalúa las zonas de su planta; una observación nueva
--     solo se registra en una zona de su planta.
--   · rpc_s5_agregar_zonas(…, p_plantas): las zonas nuevas pueden quedar solo en ciertas
--     plantas. Si la zona ya existe en otra planta (mismo nombre), se le suma la planta.
--   · Uva · Frío: se agrega «Pulmón» solo en Planta Los Molinos.

-- ================================================================ columna y normalización
alter table public.s5_zonas add column if not exists plantas text[];

create or replace function public.fn_s5_zona_plantas_norm()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.plantas is not null then
    select array_agg(distinct public.fn_s5_planta_valida(x) order by public.fn_s5_planta_valida(x))
      into new.plantas from unnest(new.plantas) x where nullif(btrim(x), '') is not null;
  end if;
  if cardinality(new.plantas) = 0 then new.plantas := null; end if;
  return new;
end;
$$;
drop trigger if exists trg_s5_zona_plantas_norm on public.s5_zonas;
create trigger trg_s5_zona_plantas_norm before insert or update of plantas on public.s5_zonas
  for each row execute function public.fn_s5_zona_plantas_norm();

create or replace function public.fn_s5_zona_en_planta(p_zona integer, p_planta text)
returns boolean language sql stable set search_path to 'public' as $$
  select exists (select 1 from public.s5_zonas z where z.id = p_zona and (z.plantas is null or p_planta = any (z.plantas)));
$$;

-- ================================================================ evaluaciones y observaciones: zona de su planta
create or replace function public.fn_s5_eval_zona_planta()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_planta text; z public.s5_zonas;
begin
  select planta into v_planta from public.s5_auditorias where id = new.auditoria_id;
  if not public.fn_s5_zona_en_planta(new.zona_id, v_planta) then
    select * into z from public.s5_zonas where id = new.zona_id;
    raise exception 'La zona % no existe en %.', z.numero || '. ' || z.nombre, v_planta;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_s5_eval_zona_planta on public.s5_evaluaciones;
create trigger trg_s5_eval_zona_planta before insert on public.s5_evaluaciones
  for each row execute function public.fn_s5_eval_zona_planta();

create or replace function public.fn_s5_obs_zona_planta()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare z public.s5_zonas;
begin
  if not public.fn_s5_zona_en_planta(new.zona_id, new.planta) then
    select * into z from public.s5_zonas where id = new.zona_id;
    raise exception 'La zona % no existe en %.', z.numero || '. ' || z.nombre, new.planta;
  end if;
  return new;
end;
$$;
-- corre después de trg de normalización (que fija la planta): nombre posterior en orden alfabético
drop trigger if exists trg_s5_obs_zona_planta on public.s5_observaciones;
create trigger trg_s5_obs_zona_planta before insert on public.s5_observaciones
  for each row execute function public.fn_s5_obs_zona_planta();

-- ================================================================ agregar zonas (con plantas)
drop function if exists public.rpc_s5_agregar_zonas(integer, integer, jsonb);
create or replace function public.rpc_s5_agregar_zonas(p_cultivo integer, p_area integer, p_nombres jsonb, p_plantas jsonb default null)
returns setof public.s5_zonas language plpgsql security definer set search_path to 'public' as $$
declare
  v_nombre text; v_n integer := 0; v_m integer := 0; v_area public.s5_areas; v_cul public.s5_cultivos;
  v_plantas text[]; z public.s5_zonas;
begin
  perform public.exigir_rol('admin', 'captura');
  select * into v_cul from public.s5_cultivos where id = p_cultivo;
  select * into v_area from public.s5_areas where id = p_area;
  if v_cul.id is null or v_area.id is null then raise exception 'Elige el cultivo y el área.'; end if;
  if not v_area.activo then raise exception 'El área % está desactivada.', v_area.nombre; end if;
  if jsonb_typeof(p_nombres) is distinct from 'array' then raise exception 'Se esperaba la lista de zonas.'; end if;
  if jsonb_typeof(p_plantas) = 'array' then
    select array_agg(distinct public.fn_s5_planta_valida(x)) into v_plantas
      from jsonb_array_elements_text(p_plantas) x where btrim(x) <> '';
  end if;
  if cardinality(v_plantas) = 0 then v_plantas := null; end if;

  perform pg_advisory_xact_lock(hashtext('s5_zonas'), p_cultivo * 1000 + p_area);
  for v_nombre in select distinct btrim(value) from jsonb_array_elements_text(p_nombres) where btrim(value) <> '' loop
    select * into z from public.s5_zonas where cultivo_id = p_cultivo and area_id = p_area and lower(nombre) = lower(v_nombre);
    if z.id is null then
      insert into public.s5_zonas (cultivo_id, area_id, numero, nombre, plantas)
      values (p_cultivo, p_area, (select coalesce(max(numero), 0) + 1 from public.s5_zonas where cultivo_id = p_cultivo and area_id = p_area), v_nombre, v_plantas);
      v_n := v_n + 1;
    elsif z.plantas is not null and (v_plantas is null or not (v_plantas <@ z.plantas)) then
      -- ya existe solo en otras plantas: se suma la planta (o pasa a todas)
      update public.s5_zonas set plantas = case when v_plantas is null then null else plantas || v_plantas end, activo = true where id = z.id;
      v_m := v_m + 1;
    elsif not z.activo then
      update public.s5_zonas set activo = true where id = z.id;
      v_m := v_m + 1;
    end if;
  end loop;
  if v_n + v_m > 0 then
    insert into public.bitacora(usuario_id, modulo, accion, detalle)
      values (auth.uid(), 'AUDITORIA_5S', 'Zonas agregadas', v_cul.nombre || ' · ' || v_area.nombre || ' · ' || v_n || ' nueva(s)' ||
              case when v_m > 0 then ', ' || v_m || ' ampliada(s)' else '' end ||
              ' · ' || coalesce(array_to_string(v_plantas, ', '), 'todas las plantas'));
  end if;
  return query select * from public.s5_zonas where cultivo_id = p_cultivo and area_id = p_area order by numero;
end;
$$;
revoke execute on function public.rpc_s5_agregar_zonas(integer, integer, jsonb, jsonb) from public, anon;
grant execute on function public.rpc_s5_agregar_zonas(integer, integer, jsonb, jsonb) to authenticated;

-- ================================================================ guardar zona (Catálogo): también sus plantas
create or replace function public.rpc_s5_guardar_zona(p jsonb)
returns public.s5_zonas language plpgsql security definer set search_path to 'public' as $$
declare v public.s5_zonas; v_cul integer; v_area integer; v_plantas text[]; v_con_plantas boolean := p ? 'plantas';
begin
  perform public.exigir_rol('admin', 'captura');
  if v_con_plantas and jsonb_typeof(p->'plantas') = 'array' then
    select array_agg(x) into v_plantas from jsonb_array_elements_text(p->'plantas') x where btrim(x) <> '';
  end if;
  if coalesce(p->>'id', '') ~ '^[0-9]+$' then
    perform public.exigir_rol('admin');
    update public.s5_zonas set
      numero = coalesce(nullif(p->>'numero', '')::integer, numero),
      nombre = coalesce(nullif(btrim(p->>'nombre'), ''), nombre),
      activo = coalesce((p->>'activo')::boolean, activo),
      plantas = case when v_con_plantas then v_plantas else plantas end
    where id = (p->>'id')::integer returning * into v;
    if v.id is null then raise exception 'No existe la zona.'; end if;
  else
    v_cul := nullif(p->>'cultivo_id', '')::integer;
    v_area := nullif(p->>'area_id', '')::integer;
    if coalesce(btrim(p->>'nombre'), '') = '' then raise exception 'Escribe el nombre de la zona.'; end if;
    if not exists (select 1 from public.s5_cultivos where id = v_cul) then raise exception 'Elige el cultivo.'; end if;
    if not exists (select 1 from public.s5_areas where id = v_area) then raise exception 'Elige el área.'; end if;
    insert into public.s5_zonas (cultivo_id, area_id, numero, nombre, plantas)
    values (v_cul, v_area,
            coalesce(nullif(p->>'numero', '')::integer, (select coalesce(max(numero), 0) + 1 from public.s5_zonas where cultivo_id = v_cul and area_id = v_area)),
            btrim(p->>'nombre'), v_plantas)
    returning * into v;
  end if;
  insert into public.bitacora(usuario_id, modulo, accion, detalle) values (auth.uid(), 'AUDITORIA_5S', 'Zona guardada',
    v.numero || '. ' || v.nombre || ' · ' || coalesce(array_to_string(v.plantas, ', '), 'todas las plantas'));
  return v;
exception when unique_violation then
  raise exception 'Ese número de zona ya existe en el área para este cultivo.';
end;
$$;

-- ================================================================ iniciar auditoría: zonas activas EN LA PLANTA
create or replace function public.rpc_s5_iniciar_auditoria(p jsonb)
returns public.s5_auditorias language plpgsql security definer set search_path to 'public' as $$
declare
  v public.s5_auditorias; v_area public.s5_areas; v_cul public.s5_cultivos;
  v_tipo text; v_fecha date; v_campana text; v_planta text; v_num integer;
begin
  perform public.exigir_rol('admin', 'captura');

  select * into v_cul from public.s5_cultivos
   where id = coalesce(nullif(p->>'cultivo_id', '')::integer, (select id from public.s5_cultivos where nombre = 'Arándano'));
  if v_cul.id is null or not v_cul.activo then raise exception 'Elige el cultivo a auditar.'; end if;

  select * into v_area from public.s5_areas where id = nullif(p->>'area_id', '')::integer;
  if v_area.id is null or not v_area.activo then raise exception 'Elige un área válida.'; end if;

  v_tipo := coalesce(nullif(p->>'tipo', ''), 'Inopinada');
  if v_tipo not in ('Opinada', 'Inopinada') then raise exception 'Tipo de auditoría inválido: %.', v_tipo; end if;

  v_fecha := coalesce(nullif(p->>'fecha', '')::date, public.fn_hoy_lima());
  if v_fecha > public.fn_hoy_lima() then raise exception 'La fecha de la auditoría no puede estar en el futuro.'; end if;

  v_campana := coalesce(nullif(btrim(p->>'campana'), ''), nullif(btrim(v_cul.campana), ''));
  if v_campana is null then raise exception 'Falta la campaña de %.', v_cul.nombre; end if;
  if nullif(btrim(p->>'planta'), '') is null then raise exception 'Elige la planta.'; end if;
  v_planta := public.fn_s5_planta_valida(p->>'planta');

  if not exists (select 1 from public.s5_zonas where cultivo_id = v_cul.id and area_id = v_area.id and activo
                 and (plantas is null or v_planta = any (plantas))) then
    raise exception 'El área % no tiene zonas activas para % en %. Agrégalas antes de iniciar.', v_area.nombre, v_cul.nombre, v_planta;
  end if;

  v_num := coalesce(nullif(p->>'numero_auditoria', '')::integer,
    (select coalesce(max(numero_auditoria), 0) + 1 from public.s5_auditorias
     where cultivo_id = v_cul.id and area_id = v_area.id and planta = v_planta and campana = v_campana and estado <> 'anulada'));
  if exists (select 1 from public.s5_auditorias where cultivo_id = v_cul.id and area_id = v_area.id and planta = v_planta
             and campana = v_campana and numero_auditoria = v_num and estado <> 'anulada') then
    raise exception 'Ya existe la auditoría N° % de % (%) en % · campaña %.', v_num, v_area.nombre, v_cul.nombre, v_planta, v_campana;
  end if;

  insert into public.s5_auditorias (cultivo_id, area_id, numero_auditoria, tipo, fecha, campana, planta, auditor, creado_por, actualizado_por)
  values (v_cul.id, v_area.id, v_num, v_tipo, v_fecha, v_campana, v_planta, public.fn_s5_mi_nombre(), auth.uid(), auth.uid())
  returning * into v;

  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'AUDITORIA_5S', 'Auditoría iniciada',
            v.codigo || ' · ' || v_cul.nombre || ' · ' || v_planta || ' · ' || v_area.nombre || ' N° ' || v_num);
  return v;
end;
$$;

-- ================================================================ Uva · Frío · Pulmón (solo Planta Los Molinos)
insert into public.s5_zonas (cultivo_id, area_id, numero, nombre, plantas)
select c.id, a.id, (select coalesce(max(numero), 0) + 1 from public.s5_zonas where cultivo_id = c.id and area_id = a.id),
       'Pulmón', array['Planta Los Molinos']
from public.s5_cultivos c, public.s5_areas a
where c.nombre = 'Uva' and a.nombre = 'Frío'
  and not exists (select 1 from public.s5_zonas z where z.cultivo_id = c.id and z.area_id = a.id and lower(z.nombre) in ('pulmón', 'pulmon'));
