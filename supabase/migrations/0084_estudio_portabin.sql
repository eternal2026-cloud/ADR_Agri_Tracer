-- ============================================================================
-- 0084 · Ingeniería · Campo › Estudio de portabin (recorrido del portabin en km/h)
-- Reemplaza el Excel «ESTUDIO DE PORTABIN - ACTUALIZADO (1).xlsx» (hoja PORTABIN):
--   · pb_opciones     listas TIPO_SUELO (Pedregoso, Arenoso, Franco (firme)) y
--                      CONDICION_SUELO (Seco o suelto, Firme, Tierra muerta); las edita un admin
--   · pb_registros    un portabin con su tractor en un lote y un día; UN tipo y UNA condición de suelo por registro
--   · pb_recorridos   recorridos 1..N del registro: horas del cronómetro (ingreso → carga → salida → fin,
--                      con milisegundos), pallets cargados, metros por tramo (se miden después, con GPS,
--                      regla en el mapa o a mano) y la ruta dibujada de cada tramo
-- Los segundos por tramo quedan en s_ingreso, s_carga y s_salida: en los registros de la app los calcula
-- rpc_pb_guardar_recorrido a partir de las horas; en los importados del Excel (sin horas) vienen del Excel.
-- Un recorrido queda «pendiente» mientras le falten los metros de algún tramo.
-- ids uuid generados en el celular: reintentar una subida no duplica.
-- Lectura por RLS (rol + acceso campo.portabin); escritura solo por rpc_pb_* (security definer).
-- Al final, importación idempotente de las 21 filas del Excel (origen 'EXCEL').
--
-- Revertir:
--   drop table if exists public.pb_recorridos, public.pb_registros, public.pb_opciones cascade;
--   drop sequence if exists public.pb_registros_seq;
--   drop function if exists public.fn_pb_puede_editar(uuid), public.fn_pb_opcion(text, text),
--     public.rpc_pb_guardar_registro(jsonb), public.rpc_pb_guardar_recorrido(jsonb),
--     public.rpc_pb_borrar_recorrido(uuid), public.rpc_pb_borrar_registro(uuid), public.rpc_pb_guardar_opcion(jsonb);
--   delete from public.bitacora where modulo = 'ESTUDIO_PORTABIN';   -- opcional
-- ============================================================================

-- ================================================================ opciones (tipo y condición de suelo)
create table if not exists public.pb_opciones (
  id serial primary key,
  lista text not null check (lista in ('TIPO_SUELO', 'CONDICION_SUELO')),
  valor text not null check (length(trim(valor)) > 0),
  orden smallint not null default 0,
  activo boolean not null default true
);
create unique index if not exists pb_opciones_lista_valor on public.pb_opciones (lista, lower(valor));

insert into public.pb_opciones (lista, valor, orden) values
  ('TIPO_SUELO', 'Pedregoso', 1),
  ('TIPO_SUELO', 'Arenoso', 2),
  ('TIPO_SUELO', 'Franco (firme)', 3),
  ('CONDICION_SUELO', 'Seco o suelto', 1),
  ('CONDICION_SUELO', 'Firme', 2),
  ('CONDICION_SUELO', 'Tierra muerta', 3)
on conflict (lista, lower(valor)) do nothing;

-- ================================================================ registros
create sequence if not exists public.pb_registros_seq;

create table if not exists public.pb_registros (
  id uuid primary key default gen_random_uuid(),   -- lo genera el celular
  codigo text not null unique default 'PB-' || lpad(nextval('public.pb_registros_seq')::text, 4, '0'),
  fecha date not null default (now() at time zone 'America/Lima')::date,
  auxiliar text,                                   -- «NOMBRES» del Excel: quien toma los datos
  fundo text,
  lote text,
  portabin text,
  tractor text,
  tipo_suelo text,                                 -- valor de pb_opciones (TIPO_SUELO)
  condicion_suelo text,                            -- valor de pb_opciones (CONDICION_SUELO)
  consideracion text,
  observaciones text,
  origen text not null default 'APP' check (origen in ('APP', 'EXCEL')),
  creado_por uuid default auth.uid(),
  creado_txt text,                                 -- nombre de quien lo creó (perfiles.nombre)
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists pb_registros_fecha_idx on public.pb_registros (fecha desc);

-- ================================================================ recorridos
create table if not exists public.pb_recorridos (
  id uuid primary key default gen_random_uuid(),   -- lo genera el celular
  registro_id uuid not null references public.pb_registros(id) on delete cascade,
  numero smallint not null check (numero between 1 and 200),
  -- Cronómetro: inicio de cada tramo y fin del recorrido (horas con milisegundos).
  ingreso_ini timestamptz,
  carga_ini timestamptz,
  salida_ini timestamptz,
  fin timestamptz,
  -- Segundos por tramo: calculados de las horas (APP) o del Excel (EXCEL). Todo el resumen lee de aquí.
  s_ingreso numeric(8,1) check (s_ingreso >= 0),
  s_carga numeric(8,1) check (s_carga >= 0),
  s_salida numeric(8,1) check (s_salida >= 0),
  pallets smallint check (pallets between 0 and 50),
  m_ingreso numeric(8,2) check (m_ingreso between 0 and 5000),
  m_carga numeric(8,2) check (m_carga between 0 and 5000),
  m_salida numeric(8,2) check (m_salida between 0 and 5000),
  ruta jsonb not null default '{}'::jsonb,         -- { ingreso: [[lat,lng],...], carga: [...], salida: [...] }
  metodo jsonb not null default '{}'::jsonb,       -- { ingreso: 'GPS'|'REGLA'|'MANUAL', carga: ..., salida: ... }
  nota text,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (registro_id, numero),
  check (carga_ini is null or ingreso_ini is null or carga_ini >= ingreso_ini),
  check (salida_ini is null or carga_ini is null or salida_ini >= carga_ini),
  check (fin is null or salida_ini is null or fin >= salida_ini)
);
create index if not exists pb_recorridos_registro_idx on public.pb_recorridos (registro_id);

-- ================================================================ accesos (0024)
do $$
declare t text;
begin
  foreach t in array array['pb_registros', 'pb_recorridos'] loop
    execute format('drop trigger if exists %I on public.%I', 'trg_' || t || '_acceso', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.fn_exigir_acceso(%L, %L)',
      'trg_' || t || '_acceso', t, 'campo.portabin.evaluar', 'Estudio de portabin · Registrar recorridos');
  end loop;
end $$;

-- ================================================================ RLS: solo lectura
do $$
declare t text;
begin
  foreach t in array array['pb_opciones', 'pb_registros', 'pb_recorridos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_leer', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.rol_actual() in (''admin'', ''captura'', ''visor'') and public.fn_tiene_acceso(''campo.portabin''))', t || '_leer', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ================================================================ RPC de escritura
/** Admin, o quien creó el registro (con rol captura). Los importados del Excel solo los edita un admin. */
create or replace function public.fn_pb_puede_editar(p_reg uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.rol_actual() = 'admin'
      or (public.rol_actual() = 'captura' and exists (
            select 1 from public.pb_registros r where r.id = p_reg and r.creado_por = auth.uid()));
$$;

/** Valor de la lista tal como está guardado (sin importar mayúsculas); error si no existe o está desactivado. Null si viene vacío. */
create or replace function public.fn_pb_opcion(p_lista text, p_valor text)
returns text language plpgsql stable security definer set search_path = public as $$
declare v text; v_txt text := nullif(regexp_replace(trim(coalesce(p_valor, '')), '\s+', ' ', 'g'), '');
begin
  if v_txt is null then return null; end if;
  select valor into v from public.pb_opciones where lista = p_lista and lower(valor) = lower(v_txt) and activo;
  if v is null then
    raise exception '«%» no está en la lista de %.', v_txt, case when p_lista = 'TIPO_SUELO' then 'tipos de suelo' else 'condiciones de suelo' end;
  end if;
  return v;
end;
$$;

/**
 * Crea o edita un registro (upsert por id, idempotente).
 * p: { id, fecha, auxiliar, fundo, lote, portabin, tractor, tipo_suelo, condicion_suelo, consideracion, observaciones }
 * Al editar solo cambian las claves presentes en p. El código PB-0001 lo asigna la secuencia al crear.
 */
create or replace function public.rpc_pb_guardar_registro(p jsonb)
returns public.pb_registros language plpgsql security definer set search_path = public as $$
declare
  v public.pb_registros; v_id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  v_tipo text := public.fn_pb_opcion('TIPO_SUELO', p->>'tipo_suelo');
  v_cond text := public.fn_pb_opcion('CONDICION_SUELO', p->>'condicion_suelo');
  v_fundo text := nullif(upper(trim(coalesce(p->>'fundo', ''))), '');
begin
  perform public.exigir_rol('admin', 'captura');
  if p ? 'fundo' and v_fundo is not null and not public.fn_fundo_permitido(v_fundo) then
    raise exception 'No tienes asignado el fundo %.', v_fundo;
  end if;
  select * into v from public.pb_registros where id = v_id;
  if v.id is null then
    insert into public.pb_registros (id, fecha, auxiliar, fundo, lote, portabin, tractor, tipo_suelo, condicion_suelo,
                                     consideracion, observaciones, origen, creado_por, creado_txt)
    values (v_id, coalesce(nullif(p->>'fecha', '')::date, (now() at time zone 'America/Lima')::date),
            nullif(upper(trim(coalesce(p->>'auxiliar', ''))), ''), v_fundo, nullif(upper(trim(coalesce(p->>'lote', ''))), ''),
            nullif(upper(trim(coalesce(p->>'portabin', ''))), ''), nullif(upper(trim(coalesce(p->>'tractor', ''))), ''),
            v_tipo, v_cond, nullif(trim(coalesce(p->>'consideracion', '')), ''), nullif(trim(coalesce(p->>'observaciones', '')), ''),
            'APP', auth.uid(), (select nombre from public.perfiles where id = auth.uid()))
    returning * into v;
    insert into public.bitacora (usuario_id, modulo, accion, detalle)
      values (auth.uid(), 'ESTUDIO_PORTABIN', 'Registro creado', v.codigo || ' · ' || coalesce(v.fundo, '—') || ' · ' || coalesce(v.lote, '—') || ' · ' || v.fecha);
  else
    if not public.fn_pb_puede_editar(v_id) then raise exception 'Solo quien creó el registro (o un admin) puede editarlo.'; end if;
    update public.pb_registros set
      fecha = case when p ? 'fecha' then coalesce(nullif(p->>'fecha', '')::date, fecha) else fecha end,
      auxiliar = case when p ? 'auxiliar' then nullif(upper(trim(coalesce(p->>'auxiliar', ''))), '') else auxiliar end,
      fundo = case when p ? 'fundo' then v_fundo else fundo end,
      lote = case when p ? 'lote' then nullif(upper(trim(coalesce(p->>'lote', ''))), '') else lote end,
      portabin = case when p ? 'portabin' then nullif(upper(trim(coalesce(p->>'portabin', ''))), '') else portabin end,
      tractor = case when p ? 'tractor' then nullif(upper(trim(coalesce(p->>'tractor', ''))), '') else tractor end,
      tipo_suelo = case when p ? 'tipo_suelo' then v_tipo else tipo_suelo end,
      condicion_suelo = case when p ? 'condicion_suelo' then v_cond else condicion_suelo end,
      consideracion = case when p ? 'consideracion' then nullif(trim(coalesce(p->>'consideracion', '')), '') else consideracion end,
      observaciones = case when p ? 'observaciones' then nullif(trim(coalesce(p->>'observaciones', '')), '') else observaciones end,
      actualizado_en = now()
    where id = v_id returning * into v;
  end if;
  return v;
end;
$$;

/**
 * Crea o edita un recorrido (upsert por id, idempotente).
 * p: { id, registro_id, numero, ingreso_ini, carga_ini, salida_ini, fin, pallets, m_ingreso, m_carga, m_salida,
 *      ruta: { ingreso: [[lat,lng],...], ... }, metodo: { ingreso: 'GPS'|'REGLA'|'MANUAL', ... }, nota,
 *      s_ingreso, s_carga, s_salida (solo se toman en registros EXCEL) }
 * Al editar solo cambian las claves presentes en p (medir los metros después no borra las horas).
 * ruta y metodo se COMBINAN por tramo con lo guardado (enviar { carga: [...] } no borra la ruta de ingreso;
 * para quitar una ruta envía el tramo con []).
 * Sin numero al crear: el siguiente del registro.
 */
create or replace function public.rpc_pb_guardar_recorrido(p jsonb)
returns public.pb_recorridos language plpgsql security definer set search_path = public as $$
declare
  v public.pb_recorridos; o public.pb_recorridos; v_id uuid := (p->>'id')::uuid; v_reg uuid; v_origen text;
  v_num smallint; v_ii timestamptz; v_ci timestamptz; v_si timestamptz; v_fin timestamptz; v_pal smallint;
  v_mi numeric; v_mc numeric; v_ms numeric; v_si_s numeric; v_sc_s numeric; v_ss_s numeric;
  v_ruta jsonb; v_met jsonb; v_nota text; v_anterior timestamptz; v_x timestamptz; i int;
begin
  perform public.exigir_rol('admin', 'captura');
  if v_id is null then raise exception 'Falta el id del recorrido.'; end if;
  select * into o from public.pb_recorridos where id = v_id;
  v_reg := coalesce(o.registro_id, nullif(p->>'registro_id', '')::uuid);
  select origen into v_origen from public.pb_registros where id = v_reg;
  if v_origen is null then raise exception 'El registro del recorrido ya no existe.'; end if;
  if not public.fn_pb_puede_editar(v_reg) then raise exception 'Solo quien creó el registro (o un admin) puede registrar recorridos.'; end if;

  v_num  := case when p ? 'numero' and nullif(p->>'numero', '') is not null then (p->>'numero')::numeric::smallint else o.numero end;
  v_ii   := case when p ? 'ingreso_ini' then nullif(p->>'ingreso_ini', '')::timestamptz else o.ingreso_ini end;
  v_ci   := case when p ? 'carga_ini' then nullif(p->>'carga_ini', '')::timestamptz else o.carga_ini end;
  v_si   := case when p ? 'salida_ini' then nullif(p->>'salida_ini', '')::timestamptz else o.salida_ini end;
  v_fin  := case when p ? 'fin' then nullif(p->>'fin', '')::timestamptz else o.fin end;
  v_pal  := case when p ? 'pallets' then nullif(trim(coalesce(p->>'pallets', '')), '')::numeric::smallint else o.pallets end;
  v_mi   := case when p ? 'm_ingreso' then round(nullif(trim(coalesce(p->>'m_ingreso', '')), '')::numeric, 2) else o.m_ingreso end;
  v_mc   := case when p ? 'm_carga' then round(nullif(trim(coalesce(p->>'m_carga', '')), '')::numeric, 2) else o.m_carga end;
  v_ms   := case when p ? 'm_salida' then round(nullif(trim(coalesce(p->>'m_salida', '')), '')::numeric, 2) else o.m_salida end;
  v_ruta := coalesce(o.ruta, '{}'::jsonb) || case when jsonb_typeof(p->'ruta') = 'object' then p->'ruta' else '{}'::jsonb end;
  v_met  := coalesce(o.metodo, '{}'::jsonb) || case when jsonb_typeof(p->'metodo') = 'object' then p->'metodo' else '{}'::jsonb end;
  v_nota := case when p ? 'nota' then nullif(trim(coalesce(p->>'nota', '')), '') else o.nota end;

  -- Validaciones
  if v_mi not between 0 and 5000 or v_mc not between 0 and 5000 or v_ms not between 0 and 5000 then
    raise exception 'Los metros de cada tramo deben estar entre 0 y 5000.';
  end if;
  if v_pal not between 0 and 50 then raise exception 'Los pallets cargados deben estar entre 0 y 50.'; end if;
  v_anterior := null;
  for i in 1..4 loop
    v_x := case i when 1 then v_ii when 2 then v_ci when 3 then v_si else v_fin end;
    if v_x is not null then
      if v_anterior is not null and v_x < v_anterior then
        raise exception 'Las horas deben ir en orden: ingreso, carga, salida y fin.';
      end if;
      v_anterior := v_x;
    end if;
  end loop;

  -- Segundos por tramo: de las horas en los registros de la app; del Excel (o lo enviado) en los importados.
  if v_origen = 'APP' then
    v_si_s := case when v_ii is not null and v_ci is not null then round(extract(epoch from (v_ci - v_ii))::numeric, 1) end;
    v_sc_s := case when v_ci is not null and v_si is not null then round(extract(epoch from (v_si - v_ci))::numeric, 1) end;
    v_ss_s := case when v_si is not null and v_fin is not null then round(extract(epoch from (v_fin - v_si))::numeric, 1) end;
  else
    v_si_s := case when p ? 's_ingreso' then round(nullif(trim(coalesce(p->>'s_ingreso', '')), '')::numeric, 1) else o.s_ingreso end;
    v_sc_s := case when p ? 's_carga' then round(nullif(trim(coalesce(p->>'s_carga', '')), '')::numeric, 1) else o.s_carga end;
    v_ss_s := case when p ? 's_salida' then round(nullif(trim(coalesce(p->>'s_salida', '')), '')::numeric, 1) else o.s_salida end;
    if v_si_s < 0 or v_sc_s < 0 or v_ss_s < 0 then raise exception 'Los segundos no pueden ser negativos.'; end if;
  end if;

  if o.id is null then
    if v_num is null then
      select coalesce(max(numero), 0) + 1 into v_num from public.pb_recorridos where registro_id = v_reg;
    end if;
    if exists (select 1 from public.pb_recorridos where registro_id = v_reg and numero = v_num) then
      raise exception 'Ya existe el recorrido % en este registro.', v_num;
    end if;
    insert into public.pb_recorridos (id, registro_id, numero, ingreso_ini, carga_ini, salida_ini, fin, s_ingreso, s_carga, s_salida,
                                      pallets, m_ingreso, m_carga, m_salida, ruta, metodo, nota)
    values (v_id, v_reg, v_num, v_ii, v_ci, v_si, v_fin, v_si_s, v_sc_s, v_ss_s, v_pal, v_mi, v_mc, v_ms, v_ruta, v_met, v_nota)
    returning * into v;
  else
    if v_num is distinct from o.numero and exists (select 1 from public.pb_recorridos where registro_id = v_reg and numero = v_num and id <> v_id) then
      raise exception 'Ya existe el recorrido % en este registro.', v_num;
    end if;
    update public.pb_recorridos set numero = v_num, ingreso_ini = v_ii, carga_ini = v_ci, salida_ini = v_si, fin = v_fin,
      s_ingreso = v_si_s, s_carga = v_sc_s, s_salida = v_ss_s, pallets = v_pal, m_ingreso = v_mi, m_carga = v_mc, m_salida = v_ms,
      ruta = v_ruta, metodo = v_met, nota = v_nota, actualizado_en = now()
    where id = v_id returning * into v;
  end if;
  update public.pb_registros set actualizado_en = now() where id = v_reg;
  return v;
end;
$$;

/** Borra un recorrido. Si ya no existe no hace nada (el celular puede reintentar). */
create or replace function public.rpc_pb_borrar_recorrido(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_reg uuid;
begin
  perform public.exigir_rol('admin', 'captura');
  select registro_id into v_reg from public.pb_recorridos where id = p_id;
  if v_reg is null then return; end if;
  if not public.fn_pb_puede_editar(v_reg) then raise exception 'Solo quien creó el registro (o un admin) puede borrar recorridos.'; end if;
  delete from public.pb_recorridos where id = p_id;
  update public.pb_registros set actualizado_en = now() where id = v_reg;
end;
$$;

/** Borra un registro con todos sus recorridos. Si ya no existe no hace nada. */
create or replace function public.rpc_pb_borrar_registro(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.pb_registros; v_n int;
begin
  perform public.exigir_rol('admin', 'captura');
  select * into v from public.pb_registros where id = p_id;
  if v.id is null then return; end if;
  if not public.fn_pb_puede_editar(p_id) then raise exception 'Solo quien creó el registro (o un admin) puede borrarlo.'; end if;
  select count(*) into v_n from public.pb_recorridos where registro_id = p_id;
  delete from public.pb_registros where id = p_id;
  insert into public.bitacora (usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'ESTUDIO_PORTABIN', 'Registro borrado', v.codigo || ' · ' || coalesce(v.fundo, '—') || ' · ' || coalesce(v.lote, '—') || ' · ' || v.fecha || ' · ' || v_n || ' recorridos');
end;
$$;

/**
 * Opciones de tipo y condición de suelo (solo admin).
 * p: { id (vacío = nueva), lista: 'TIPO_SUELO'|'CONDICION_SUELO', valor, orden, activo }
 * Renombrar no cambia lo ya registrado (los registros guardan el texto).
 */
create or replace function public.rpc_pb_guardar_opcion(p jsonb)
returns public.pb_opciones language plpgsql security definer set search_path = public as $$
declare v public.pb_opciones; v_id int := nullif(p->>'id', '')::int;
  v_lista text := upper(trim(coalesce(p->>'lista', '')));
  v_valor text := regexp_replace(trim(coalesce(p->>'valor', '')), '\s+', ' ', 'g');
begin
  perform public.exigir_rol('admin');
  if v_id is not null then select lista into v_lista from public.pb_opciones where id = v_id; end if;
  if v_lista not in ('TIPO_SUELO', 'CONDICION_SUELO') then raise exception 'Lista no válida.'; end if;
  if length(v_valor) < 2 then raise exception 'Escribe el nombre de la opción.'; end if;
  if exists (select 1 from public.pb_opciones where lista = v_lista and lower(valor) = lower(v_valor) and id is distinct from v_id) then
    raise exception 'Ya existe la opción «%».', v_valor;
  end if;
  if v_id is null then
    insert into public.pb_opciones (lista, valor, orden, activo)
    values (v_lista, v_valor, coalesce(nullif(p->>'orden', '')::smallint, (select coalesce(max(orden), 0) + 1 from public.pb_opciones where lista = v_lista)),
            coalesce((p->>'activo')::boolean, true))
    returning * into v;
  else
    update public.pb_opciones set valor = v_valor, orden = coalesce(nullif(p->>'orden', '')::smallint, orden),
      activo = coalesce((p->>'activo')::boolean, activo)
    where id = v_id returning * into v;
    if v.id is null then raise exception 'La opción ya no existe.'; end if;
  end if;
  insert into public.bitacora (usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'ESTUDIO_PORTABIN', 'Opción guardada', v.lista || ' · ' || v.valor || case when v.activo then '' else ' (desactivada)' end);
  return v;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['fn_pb_puede_editar(uuid)', 'fn_pb_opcion(text, text)', 'rpc_pb_guardar_registro(jsonb)',
    'rpc_pb_guardar_recorrido(jsonb)', 'rpc_pb_borrar_recorrido(uuid)', 'rpc_pb_borrar_registro(uuid)', 'rpc_pb_guardar_opcion(jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ================================================================ importación del Excel (idempotente)
-- «ESTUDIO DE PORTABIN - ACTUALIZADO (1).xlsx», hoja PORTABIN, filas 4–24: 21 registros y 22 recorridos.
-- Metros que Excel guardó como fecha (16-may = 16.5 m, día + mes/10) ya van corregidos; tiempos en segundos (s_*).
-- ids fijos (uuid v5): volver a correr la migración no duplica; lo ya editado en Integra no se pisa.
do $$
declare v_n int;
begin
  insert into public.pb_registros (id, codigo, fecha, auxiliar, fundo, lote, portabin, tractor, consideracion, observaciones, origen) values
    ('ccc3e0bc-69bf-58d3-92e2-374af7e6d6c8', 'PB-0001', '2026-11-06', 'JHONATAN TAMBRAICO', 'DON CARLOS', 'CU16', null, null, null, null, 'EXCEL'),
    ('9729f5d4-6e87-57d8-92b8-14b5d33900dc', 'PB-0002', '2026-11-06', 'JHONATAN TAMBRAICO', 'DON CARLOS', 'CU16', null, null, null, null, 'EXCEL'),
    ('e7beba63-2eac-5fb3-93f7-b5767bab1dae', 'PB-0003', '2026-11-06', 'JHONATAN TAMBRAICO', 'DON CARLOS', 'CU16', null, null, null, null, 'EXCEL'),
    ('e662dc10-cef1-533f-8a3e-3cc97a0280b0', 'PB-0004', '2026-11-06', 'JHONATAN TAMBRAICO', 'DON CARLOS', 'CU16', null, null, null, null, 'EXCEL'),
    ('8cbbbf9b-c729-5760-a206-21be1f6bf6af', 'PB-0005', '2026-11-06', 'JHONATAN TAMBRAICO', 'DON CARLOS', 'CU16', null, null, null, null, 'EXCEL'),
    ('dacea74b-d00a-508b-bbf6-f31d0ee6e531', 'PB-0006', '2026-11-06', 'JHONATAN TAMBRAICO', 'DON CARLOS', 'CU16', null, null, null, null, 'EXCEL'),
    ('85cca585-8225-5362-b285-0887f74d128a', 'PB-0007', '2026-11-07', null, 'LA MAQUINA', 'MU5', null, null, null, null, 'EXCEL'),
    ('a824dea4-ae6b-5112-8eda-f0d3651e6873', 'PB-0008', '2026-11-07', null, 'LA MAQUINA', 'MU5', null, null, null, null, 'EXCEL'),
    ('b9b4d1ce-ac8d-5344-891e-525ce6b770cf', 'PB-0009', '2026-11-24', 'JESUS GÓMEZ', 'DON CARLOS', 'CU12', null, null, null, null, 'EXCEL'),
    ('fe2cf5c8-3c5e-5ccc-9770-de40555021b9', 'PB-0010', '2026-11-24', 'JESUS GÓMEZ', 'DON CARLOS', 'CU12', null, null, null, null, 'EXCEL'),
    ('d741c106-99ac-5667-a0b6-2b38421aef0d', 'PB-0011', '2026-11-24', 'JESUS GÓMEZ', 'DON CARLOS', 'CU12', null, null, null, null, 'EXCEL'),
    ('5fc8a531-23ad-59bf-b4cd-d947f7f310ca', 'PB-0012', '2026-11-24', 'JESUS GÓMEZ', 'DON CARLOS', 'CU12', null, null, null, null, 'EXCEL'),
    ('664ad803-235e-584e-ac72-fa4f20022233', 'PB-0013', '2026-11-24', 'JESUS GÓMEZ', 'DON CARLOS', 'CU12', null, null, null, null, 'EXCEL'),
    ('8553becc-0784-5987-933c-87a881b9cde0', 'PB-0014', '2026-11-24', 'JESUS GÓMEZ', 'DON CARLOS', 'CU12', null, null, null, null, 'EXCEL'),
    ('20121626-0f25-5973-8d73-8677fc38142b', 'PB-0015', '2026-11-24', 'JESUS GÓMEZ', 'DON CARLOS', 'CU12', null, null, null, null, 'EXCEL'),
    ('b019dbb3-34ef-5f07-b2fa-43fd1f8e37dd', 'PB-0016', '2026-11-24', 'JESUS GÓMEZ', 'DON CARLOS', 'CU4', null, null, null, 'Demora en carga por zuncho', 'EXCEL'),
    ('afa5b893-3350-55f3-97cb-a8760800749d', 'PB-0017', '2026-11-25', 'MARCOS GÓMEZ', 'LA MAQUINA', 'MU12', null, null, null, null, 'EXCEL'),
    ('ea997c0b-2c47-5fac-ac0c-1f97d6ddb42b', 'PB-0018', '2026-11-25', 'MARCOS GÓMEZ', 'LA MAQUINA', 'MU12', null, null, null, null, 'EXCEL'),
    ('9e9f022c-b31c-585e-a3c8-e1b0e16038e0', 'PB-0019', '2026-11-25', 'MARCOS GÓMEZ', 'LA MAQUINA', 'MU12', null, null, null, null, 'EXCEL'),
    ('0e37f26c-b7cc-538a-b001-488a6a7ed69a', 'PB-0020', '2026-11-25', 'MARCOS GÓMEZ', 'LA MAQUINA', 'MU12', null, null, null, null, 'EXCEL'),
    ('702deb07-c6da-5683-80b4-b4b9f5c4a140', 'PB-0021', '2026-11-25', 'MARCOS GÓMEZ', 'LA MAQUINA', 'MU12', null, null, null, null, 'EXCEL')
  on conflict (id) do nothing;
  get diagnostics v_n = row_count;
  insert into public.pb_recorridos (id, registro_id, numero, s_ingreso, m_ingreso, s_carga, m_carga, pallets, s_salida, m_salida, metodo) values
    ('8c3b0523-594d-5cea-a4dc-c5481dbb794d', 'ccc3e0bc-69bf-58d3-92e2-374af7e6d6c8', 1, 28.0, 26.0, 84.0, 16.47, 4, 70.0, 37.0, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('bcc33b25-2e4d-58ff-b20f-173480bf86d9', '9729f5d4-6e87-57d8-92b8-14b5d33900dc', 1, 30.0, 28.47, 145.0, 34.42, 4, 40.0, 60.79, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('421dfe4b-9eb5-5725-9a72-8c52e474ff7a', 'e7beba63-2eac-5fb3-93f7-b5767bab1dae', 1, 51.0, 45.78, 144.0, 24.23, 4, 57.0, 77.0, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('f09d5b16-44f1-59ec-8c11-bf55eab7f283', 'e662dc10-cef1-533f-8a3e-3cc97a0280b0', 1, 35.0, 44.08, 109.0, 33.11, 4, 61.0, 75.08, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('f7ae85e7-2e8c-5e37-a8cc-d86beaa0ac36', '8cbbbf9b-c729-5760-a206-21be1f6bf6af', 1, 39.0, 52.0, 115.0, 17.5, 4, 136.0, 71.4, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('2c1619fa-60d3-57dd-b80b-ab8d27b1b743', 'dacea74b-d00a-508b-bbf6-f31d0ee6e531', 1, 48.0, 90.0, 91.0, 32.0, 4, 66.0, 122.0, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('66ce6e63-9e6e-538b-bd39-969b625002d7', '85cca585-8225-5362-b285-0887f74d128a', 1, 23.0, 27.46, 67.0, 34.8, 4, 129.0, 62.48, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('aca0c0aa-9b90-560a-8310-b26cf450e6c4', 'a824dea4-ae6b-5112-8eda-f0d3651e6873', 1, 52.0, 71.07, 139.0, 48.79, 4, 143.0, 122.37, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('fa10ad40-33ef-57cf-9903-87abf8f6ad73', 'b9b4d1ce-ac8d-5344-891e-525ce6b770cf', 1, 27.0, 61.5, 198.0, 16.5, 4, 53.0, 88.0, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('63c104fe-3cb3-59db-bf96-b2c6af946476', 'fe2cf5c8-3c5e-5ccc-9770-de40555021b9', 1, 22.0, 42.0, 157.0, 31.5, 4, 41.0, 73.5, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('eccbd43b-f002-5687-ada0-128922b5bd48', 'd741c106-99ac-5667-a0b6-2b38421aef0d', 1, 5.0, 4.5, 61.0, 12.0, 2, 18.0, 16.5, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('066dfc71-6579-57bb-af16-04cca6ce0aee', '5fc8a531-23ad-59bf-b4cd-d947f7f310ca', 1, 9.0, 6.0, 201.0, 25.5, 4, 16.0, 31.5, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('8717940a-e2eb-530a-a06f-e7d8da99e13c', '664ad803-235e-584e-ac72-fa4f20022233', 1, 21.0, 30.0, 63.0, 7.5, 2, 17.0, 37.5, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('e8bbd339-5afc-57eb-8ad1-00fafad8a577', '8553becc-0784-5987-933c-87a881b9cde0', 1, 9.0, 15.0, 68.0, 10.5, 2, 13.0, 22.5, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('7d248a04-d6a9-528b-be29-0479002a3d20', '20121626-0f25-5973-8d73-8677fc38142b', 1, 18.0, 34.5, 199.0, 21.0, 4, 32.0, 55.5, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('acdd798c-e722-5755-a86f-ad78b262316b', 'b019dbb3-34ef-5f07-b2fa-43fd1f8e37dd', 1, 26.0, 62.5, 515.0, 37.5, 4, 70.0, 90.0, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('51549fea-2df6-53a2-84d9-61122ddc77c1', 'afa5b893-3350-55f3-97cb-a8760800749d', 1, 3.0, 5.5, 67.0, 18.0, 4, 20.0, 23.5, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('d78ee742-1d48-5422-963a-73aedc13bca0', 'ea997c0b-2c47-5fac-ac0c-1f97d6ddb42b', 1, 12.0, 25.5, 106.0, 27.0, 4, 51.0, 52.5, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('d6d9549d-db21-5506-bdc7-c70f1d42a93e', '9e9f022c-b31c-585e-a3c8-e1b0e16038e0', 1, 16.0, 31.5, 94.0, 24.0, 4, 46.0, 55.5, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('28a46fbf-8588-5efa-a64d-40bf5afc5e5f', '0e37f26c-b7cc-538a-b001-488a6a7ed69a', 1, 25.0, 57.0, 6.0, 3.0, 1, 42.0, 60.0, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('77b3f9a4-01a5-56a6-a8d7-e65744223af3', '0e37f26c-b7cc-538a-b001-488a6a7ed69a', 2, null, null, 96.0, 24.0, 3, 26.0, 24.0, '{"carga":"MANUAL","salida":"MANUAL"}'::jsonb),
    ('a6ab96c8-ccd5-5516-a654-5197e1a43ee8', '702deb07-c6da-5683-80b4-b4b9f5c4a140', 1, 27.0, 33.0, 138.0, 25.5, 4, 56.0, 58.5, '{"ingreso":"MANUAL","carga":"MANUAL","salida":"MANUAL"}'::jsonb)
  on conflict (id) do nothing;
  if v_n > 0 then
    insert into public.bitacora (usuario_id, modulo, accion, detalle)
      values (null, 'ESTUDIO_PORTABIN', 'Importación del Excel', v_n || ' registros de «ESTUDIO DE PORTABIN - ACTUALIZADO (1).xlsx»');
  end if;
end $$;
select setval('public.pb_registros_seq', greatest(coalesce((select max(substring(codigo from '^PB-(\d+)$')::int) from public.pb_registros), 0), 21));
