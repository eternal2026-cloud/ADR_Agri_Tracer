-- ============================================================================
-- 0083 · Estudio de podador: observaciones de campo del 14-dic-2026
--   1. # de macetas en las tomas de Poda con tijera / tijerón (poda_tiempos.macetas).
--   2. Cambio de tijerón en el día: la evaluación guarda todos los tijerones usados
--      (herramientas hasta 4) y el que está en uso (tijeron_actual). Lo ya registrado
--      conserva el tipo con que se midió.
--   3-4. Bimanual por mano: catálogo de acciones por mano (poda_bim_acciones) y una
--      lista del día por evaluación, herramienta (familia) y mano (poda_bim_lista),
--      que arma el auxiliar en el orden que ve. Los tiempos nuevos guardan accion_id;
--      los ya medidos (paso_id) se enlazan a la acción con el mismo texto.
-- Todo es aditivo: lo medido con 0081 se sigue viendo.
-- ============================================================================

-- ================================================================ 1. macetas
alter table public.poda_tiempos add column if not exists macetas smallint check (macetas is null or macetas between 0 and 9999);

create or replace function public.rpc_poda_guardar_tiempo(p jsonb)
returns public.poda_tiempos language plpgsql security definer set search_path = public as $$
declare
  v public.poda_tiempos; v_id bigint := nullif(p->>'id', '')::bigint; v_eval uuid := (p->>'evaluacion_id')::uuid;
  v_act smallint := (p->>'actividad_id')::smallint; v_fin timestamptz := nullif(p->>'fin', '')::timestamptz;
  v_herr text := nullif(p->>'herramienta', ''); v_mac smallint := nullif(trim(coalesce(p->>'macetas', '')), '')::numeric::smallint;
begin
  -- Solo la poda lleva herramienta y macetas: tijera (1) = TIJERA; tijerón (2) = uno de los tres tijerones.
  if v_act = 1 then v_herr := 'TIJERA';
  elsif v_act = 2 then
    if v_herr is not null and v_herr not in ('TIJERON_ASR_M', 'TIJERON_ASR_L', 'TIJERON_BARNEL_L') then raise exception 'Elige el tijerón de la poda.'; end if;
  else v_herr := null; v_mac := null;
  end if;
  if v_mac is not null and v_mac < 0 then raise exception 'El n.° de macetas no puede ser negativo.'; end if;
  perform public.exigir_rol('admin', 'captura');
  if v_id is not null then select evaluacion_id into v_eval from public.poda_tiempos where id = v_id; end if;
  if not public.fn_poda_puede_editar(v_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede registrar tiempos.'; end if;
  if v_id is null then
    insert into public.poda_tiempos (evaluacion_id, actividad_id, herramienta, inicio, fin, nota, macetas)
    values (v_eval, v_act, v_herr, (p->>'inicio')::timestamptz, v_fin, nullif(trim(p->>'nota'), ''), v_mac)
    returning * into v;
  else
    -- Al abrir el reloj aún no hay macetas: un guardado sin la clave no borra las que ya estaban.
    update public.poda_tiempos set actividad_id = v_act, herramienta = v_herr, inicio = (p->>'inicio')::timestamptz, fin = v_fin,
      nota = nullif(trim(p->>'nota'), ''), macetas = case when p ? 'macetas' then v_mac else macetas end
    where id = v_id returning * into v;
  end if;
  return v;
end;
$$;

-- ================================================================ 2. cambio de tijerón
alter table public.poda_evaluaciones drop constraint if exists poda_evaluaciones_herramientas_check;
alter table public.poda_evaluaciones add constraint poda_evaluaciones_herramientas_check
  check (cardinality(herramientas) between 1 and 4 and herramientas <@ array['TIJERA', 'TIJERON_ASR_M', 'TIJERON_ASR_L', 'TIJERON_BARNEL_L']);
alter table public.poda_evaluaciones add column if not exists tijeron_actual text
  check (tijeron_actual is null or tijeron_actual in ('TIJERON_ASR_M', 'TIJERON_ASR_L', 'TIJERON_BARNEL_L'));

create or replace function public.rpc_poda_guardar_evaluacion(p jsonb)
returns public.poda_evaluaciones language plpgsql security definer set search_path = public as $$
declare
  v public.poda_evaluaciones; v_id uuid := nullif(p->>'id', '')::uuid;
  v_pod public.poda_podadores; v_nombre text; v_dni text; v_sup text; v_herr text[]; v_usadas text[];
  v_camp smallint := nullif(p->>'campana', '')::smallint; v_rend text := nullif(upper(trim(p->>'rendimiento')), '');
begin
  perform public.exigir_rol('admin', 'captura');
  if nullif(p->>'podador_id', '') is not null then
    select * into v_pod from public.poda_podadores where id = (p->>'podador_id')::bigint;
  end if;
  v_nombre := coalesce(v_pod.nombre, nullif(upper(trim(p->>'podador')), ''));
  v_dni := coalesce(v_pod.dni, nullif(trim(p->>'dni'), ''));
  v_sup := coalesce(nullif(upper(trim(p->>'supervisor')), ''), v_pod.supervisor);
  select coalesce(array_agg(distinct x), '{}') into v_herr from jsonb_array_elements_text(coalesce(p->'herramientas', '[]'::jsonb)) x;
  if v_nombre is null then raise exception 'Elige al podador.'; end if;
  if cardinality(v_herr) < 1 then raise exception 'Elige 1 o 2 herramientas.'; end if;
  if not v_herr <@ array['TIJERA', 'TIJERON_ASR_M', 'TIJERON_ASR_L', 'TIJERON_BARNEL_L'] then raise exception 'Herramienta no válida.'; end if;
  if v_camp is not null and v_camp not between 0 and 60 then raise exception 'El n.° de campañas debe estar entre 0 y 60.'; end if;
  if v_rend is not null and v_rend not in ('AR', 'MR', 'BR') then raise exception 'Rendimiento: AR, MR o BR.'; end if;
  if nullif(p->>'fundo', '') is not null and not public.fn_fundo_permitido(p->>'fundo') then
    raise exception 'No tienes asignado el fundo %.', p->>'fundo';
  end if;
  if v_id is null then
    if cardinality(v_herr) > 2 then raise exception 'Elige 1 o 2 herramientas.'; end if;
    insert into public.poda_evaluaciones (fecha, fundo, lote, variedad, podador, podador_id, dni, supervisor, labor, herramientas,
                                          campana, rendimiento, operacion, metodo, observaciones, evaluador_id, evaluador_txt)
    values (coalesce(nullif(p->>'fecha', '')::date, (now() at time zone 'America/Lima')::date), nullif(p->>'fundo', ''),
            upper(nullif(trim(p->>'lote'), '')), nullif(upper(trim(p->>'variedad')), ''), v_nombre, v_pod.id, v_dni, v_sup,
            coalesce(nullif(trim(p->>'labor'), ''), 'Poda de arándano'), v_herr, v_camp, v_rend,
            coalesce(nullif(trim(p->>'operacion'), ''), 'Poda Arándano 2026-2027'), coalesce(nullif(trim(p->>'metodo'), ''), 'Actual'),
            nullif(trim(p->>'observaciones'), ''), auth.uid(), (select nombre from public.perfiles where id = auth.uid()))
    returning * into v;
    insert into public.bitacora(usuario_id, modulo, accion, detalle) values (auth.uid(), 'ESTUDIO_PODA', 'Evaluación creada', v.codigo || ' · ' || v.podador);
  else
    if not public.fn_poda_puede_editar(v_id) then raise exception 'Solo quien creó la evaluación (o un admin) puede editarla.'; end if;
    -- Un tijerón con tomas o muestras ya registradas no se pierde al editar la cabecera.
    select coalesce(array_agg(distinct h), '{}') into v_usadas from (
      select herramienta h from public.poda_tiempos where evaluacion_id = v_id and herramienta is not null
      union select herramienta from public.poda_bim_muestras where evaluacion_id = v_id) u;
    select array_agg(distinct x order by x) into v_herr from unnest(v_herr || v_usadas) x;
    if cardinality(v_herr) > 4 then raise exception 'Demasiadas herramientas.'; end if;
    update public.poda_evaluaciones set
      fecha = coalesce(nullif(p->>'fecha', '')::date, fecha), fundo = nullif(p->>'fundo', ''), lote = upper(nullif(trim(p->>'lote'), '')),
      variedad = nullif(upper(trim(p->>'variedad')), ''), podador = v_nombre, podador_id = v_pod.id, dni = v_dni, supervisor = v_sup,
      labor = coalesce(nullif(trim(p->>'labor'), ''), labor), herramientas = v_herr, campana = v_camp, rendimiento = v_rend,
      operacion = coalesce(nullif(trim(p->>'operacion'), ''), operacion), metodo = coalesce(nullif(trim(p->>'metodo'), ''), metodo),
      observaciones = nullif(trim(p->>'observaciones'), ''),
      tijeron_actual = case when tijeron_actual = any (v_herr) then tijeron_actual end, actualizado_en = now()
    where id = v_id returning * into v;
  end if;
  return v;
end;
$$;

/** El podador cambió de tijerón: se agrega a las herramientas del día y pasa a ser el que está en uso. */
create or replace function public.rpc_poda_cambiar_tijeron(p_eval uuid, p_herr text)
returns public.poda_evaluaciones language plpgsql security definer set search_path = public as $$
declare v public.poda_evaluaciones; v_antes text;
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_poda_puede_editar(p_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede cambiar el tijerón.'; end if;
  if coalesce(p_herr, '') not in ('TIJERON_ASR_M', 'TIJERON_ASR_L', 'TIJERON_BARNEL_L') then raise exception 'Elige el tijerón.'; end if;
  select coalesce(tijeron_actual, (select max(x) from unnest(herramientas) x where x like 'TIJERON%')) into v_antes
    from public.poda_evaluaciones where id = p_eval;
  update public.poda_evaluaciones set
    herramientas = case when p_herr = any (herramientas) then herramientas else herramientas || p_herr end,
    tijeron_actual = p_herr, actualizado_en = now()
  where id = p_eval returning * into v;
  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'ESTUDIO_PODA', 'Cambio de tijerón', v.codigo || ' · ' || coalesce(v_antes, '—') || ' → ' || p_herr);
  return v;
end;
$$;

-- ================================================================ 3-4. bimanual por mano
create table if not exists public.poda_bim_acciones (
  id serial primary key,
  mano char(1) not null check (mano in ('I', 'D')),
  descripcion text not null,
  tipo char(1) not null check (tipo in ('O', 'T', 'D', 'S')),
  -- Solo orienta el catálogo (con qué herramienta suele verse); el auxiliar la usa donde la vea.
  contexto text not null default 'GENERAL' check (contexto in ('TIJERA', 'TIJERON', 'GENERAL')),
  activo boolean not null default true,
  creado_por uuid default auth.uid(),
  creado_txt text,
  creado_en timestamptz not null default now()
);
create unique index if not exists poda_bim_acciones_texto on public.poda_bim_acciones (mano, lower(descripcion));

-- Siembra: cada lado de los pasos de 0081 es una acción de esa mano (sin repetir textos).
insert into public.poda_bim_acciones (mano, descripcion, tipo, contexto)
select distinct on (mano, lower(d)) mano, d, tipo, contexto from (
  select 'I'::char(1) mano, desc_izq d, tipo_izq tipo, contexto, orden from public.poda_bim_pasos
  union all select 'D', desc_der, tipo_der, contexto, orden from public.poda_bim_pasos) x
where trim(d) not in ('', '—', '-')
order by mano, lower(d), orden
on conflict do nothing;

create table if not exists public.poda_bim_lista (
  evaluacion_id uuid not null references public.poda_evaluaciones(id) on delete cascade,
  familia text not null check (familia in ('TIJERA', 'TIJERON')),
  mano char(1) not null check (mano in ('I', 'D')),
  accion_id integer not null references public.poda_bim_acciones(id),
  orden smallint not null default 0,
  primary key (evaluacion_id, familia, mano, accion_id)
);

alter table public.poda_bim_tiempos add column if not exists accion_id integer references public.poda_bim_acciones(id);
alter table public.poda_bim_tiempos drop constraint if exists poda_bim_tiempos_pkey;
alter table public.poda_bim_tiempos alter column paso_id drop not null;
alter table public.poda_bim_tiempos add column if not exists id bigserial primary key;
create unique index if not exists poda_bim_tiempos_unico
  on public.poda_bim_tiempos (muestra_id, mano, coalesce(paso_id, 0), coalesce(accion_id, 0));
-- Lo ya medido queda enlazado a la acción del mismo texto (así el Resumen junta lo viejo y lo nuevo).
update public.poda_bim_tiempos t set accion_id = a.id
  from public.poda_bim_acciones a
 where t.accion_id is null and a.mano = t.mano and lower(a.descripcion) = lower(t.descripcion);

do $$
declare t text;
begin
  foreach t in array array['poda_bim_acciones', 'poda_bim_lista'] loop
    execute format('drop trigger if exists %I on public.%I', 'trg_' || t || '_acceso', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.fn_exigir_acceso(%L, %L)',
      'trg_' || t || '_acceso', t, 'campo.poda.evaluar', 'Estudio Poda · Evaluar');
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_leer', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.rol_actual() in (''admin'', ''captura'', ''visor'') and public.fn_tiene_acceso(''campo.poda''))', t || '_leer', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
  end loop;
end $$;

/** Crear o editar una acción de una mano. Si ya existe el mismo texto en esa mano, se devuelve (y se reactiva). */
create or replace function public.rpc_poda_guardar_accion(p jsonb)
returns public.poda_bim_acciones language plpgsql security definer set search_path = public as $$
declare v public.poda_bim_acciones; v_id int := nullif(p->>'id', '')::int;
  v_desc text := regexp_replace(trim(coalesce(p->>'descripcion', '')), '\s+', ' ', 'g');
  v_mano text := coalesce(p->>'mano', ''); v_tipo text := coalesce(p->>'tipo', '');
  v_ctx text := coalesce(nullif(p->>'contexto', ''), 'GENERAL');
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_tiene_acceso('campo.poda.evaluar') then raise exception 'No tienes acceso a Estudio Poda · Evaluar.'; end if;
  if length(v_desc) < 3 then raise exception 'Describe lo que hace la mano.'; end if;
  if v_mano not in ('I', 'D') then raise exception 'Elige la mano.'; end if;
  if v_tipo not in ('O', 'T', 'D', 'S') then raise exception 'Elige el tipo (operación, transporte, demora o sostener).'; end if;
  if v_ctx not in ('TIJERA', 'TIJERON', 'GENERAL') then v_ctx := 'GENERAL'; end if;
  if v_id is null then
    select * into v from public.poda_bim_acciones where mano = v_mano and lower(descripcion) = lower(v_desc);
    if found then
      update public.poda_bim_acciones set activo = true where id = v.id returning * into v;
      return v;
    end if;
    insert into public.poda_bim_acciones (mano, descripcion, tipo, contexto, creado_txt)
    values (v_mano, v_desc, v_tipo, v_ctx, (select nombre from public.perfiles where id = auth.uid()))
    returning * into v;
    insert into public.bitacora(usuario_id, modulo, accion, detalle)
      values (auth.uid(), 'ESTUDIO_PODA', 'Acción bimanual nueva', v.id || ' · ' || v.mano || ' · ' || v.descripcion);
  else
    if exists (select 1 from public.poda_bim_acciones where mano = v_mano and lower(descripcion) = lower(v_desc) and id <> v_id) then
      raise exception 'Ya existe esa acción para esa mano.';
    end if;
    update public.poda_bim_acciones set mano = v_mano, descripcion = v_desc, tipo = v_tipo, contexto = v_ctx,
      activo = coalesce((p->>'activo')::boolean, activo)
    where id = v_id returning * into v;
    if v.id is null then raise exception 'La acción ya no existe.'; end if;
    insert into public.bitacora(usuario_id, modulo, accion, detalle)
      values (auth.uid(), 'ESTUDIO_PODA', 'Acción bimanual editada', v.id || ' · ' || v.mano || ' · ' || v.descripcion || case when v.activo then '' else ' (quitada)' end);
  end if;
  return v;
end;
$$;

/** Lista del día de una mano (en el orden de p_ids). Reemplaza la anterior de esa evaluación, herramienta y mano. */
create or replace function public.rpc_poda_guardar_lista(p_eval uuid, p_familia text, p_mano text, p_ids integer[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_poda_puede_editar(p_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede armar su lista.'; end if;
  if coalesce(p_familia, '') not in ('TIJERA', 'TIJERON') then raise exception 'Herramienta no válida.'; end if;
  if coalesce(p_mano, '') not in ('I', 'D') then raise exception 'Mano no válida.'; end if;
  delete from public.poda_bim_lista where evaluacion_id = p_eval and familia = p_familia and mano = p_mano;
  insert into public.poda_bim_lista (evaluacion_id, familia, mano, accion_id, orden)
  select distinct on (x.id) p_eval, p_familia, p_mano, x.id, x.n
    from unnest(coalesce(p_ids, '{}')) with ordinality as x(id, n)
   where exists (select 1 from public.poda_bim_acciones a where a.id = x.id and a.mano = p_mano)
   order by x.id, x.n;
end;
$$;

/** Copia a esta evaluación la lista de la última evaluación del mismo auxiliar que tenga lista. Devuelve cuántas filas copió. */
create or replace function public.rpc_poda_copiar_lista(p_eval uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare v_origen uuid; v_n int;
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_poda_puede_editar(p_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede armar su lista.'; end if;
  select e.id into v_origen from public.poda_evaluaciones e
   where e.id <> p_eval and e.evaluador_id = auth.uid() and not e.anulada
     and exists (select 1 from public.poda_bim_lista l where l.evaluacion_id = e.id)
   order by e.fecha desc, e.creado_en desc limit 1;
  if v_origen is null then raise exception 'No tienes otra evaluación con lista del día.'; end if;
  delete from public.poda_bim_lista where evaluacion_id = p_eval;
  insert into public.poda_bim_lista (evaluacion_id, familia, mano, accion_id, orden)
  select p_eval, l.familia, l.mano, l.accion_id, l.orden from public.poda_bim_lista l
    join public.poda_bim_acciones a on a.id = l.accion_id and a.activo
   where l.evaluacion_id = v_origen;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

/**
 * Guarda una muestra con todos sus tiempos (upsert por id + reemplazo de sus tiempos).
 * tiempos: [{ accion_id | paso_id, mano: 'I'|'D', ms, tipo, descripcion, orden, interrumpido }]
 * Si una acción de una mano se midió dos veces en la muestra, vale la última.
 */
create or replace function public.rpc_poda_guardar_muestra(p jsonb)
returns public.poda_bim_muestras language plpgsql security definer set search_path = public as $$
declare v public.poda_bim_muestras; v_id uuid := (p->>'id')::uuid; v_eval uuid := (p->>'evaluacion_id')::uuid;
begin
  perform public.exigir_rol('admin', 'captura');
  select evaluacion_id into v_eval from public.poda_bim_muestras where id = v_id;
  v_eval := coalesce(v_eval, (p->>'evaluacion_id')::uuid);
  if not public.fn_poda_puede_editar(v_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede registrar muestras.'; end if;
  insert into public.poda_bim_muestras (id, evaluacion_id, sesion, numero, herramienta, inicio, fin, estado, nota)
  values (v_id, v_eval, coalesce(nullif(p->>'sesion', '')::smallint, 1), coalesce(nullif(p->>'numero', '')::smallint, 1), p->>'herramienta',
          nullif(p->>'inicio', '')::timestamptz, nullif(p->>'fin', '')::timestamptz, coalesce(nullif(p->>'estado', ''), 'COMPLETA'), nullif(trim(p->>'nota'), ''))
  on conflict (id) do update set sesion = excluded.sesion, numero = excluded.numero, herramienta = excluded.herramienta,
    inicio = excluded.inicio, fin = excluded.fin, estado = excluded.estado, nota = excluded.nota, actualizado_en = now()
  returning * into v;
  delete from public.poda_bim_tiempos where muestra_id = v_id;
  insert into public.poda_bim_tiempos (muestra_id, evaluacion_id, paso_id, accion_id, mano, ms, tipo, descripcion, orden, interrumpido)
  select distinct on (coalesce(nullif(x->>'paso_id', '')::int, 0), coalesce(nullif(x->>'accion_id', '')::int, 0), x->>'mano')
         v_id, v_eval, nullif(x->>'paso_id', '')::int, nullif(x->>'accion_id', '')::int, x->>'mano', round((x->>'ms')::numeric)::int,
         x->>'tipo', nullif(x->>'descripcion', ''), nullif(x->>'orden', '')::smallint, coalesce((x->>'interrumpido')::boolean, false)
  from jsonb_array_elements(coalesce(p->'tiempos', '[]'::jsonb)) with ordinality as t(x, n)
  where nullif(x->>'paso_id', '') is not null or nullif(x->>'accion_id', '') is not null
  order by coalesce(nullif(x->>'paso_id', '')::int, 0), coalesce(nullif(x->>'accion_id', '')::int, 0), x->>'mano', n desc;
  return v;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['rpc_poda_guardar_tiempo(jsonb)', 'rpc_poda_guardar_evaluacion(jsonb)', 'rpc_poda_cambiar_tijeron(uuid, text)',
    'rpc_poda_guardar_accion(jsonb)', 'rpc_poda_guardar_lista(uuid, text, text, integer[])', 'rpc_poda_copiar_lista(uuid)',
    'rpc_poda_guardar_muestra(jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
