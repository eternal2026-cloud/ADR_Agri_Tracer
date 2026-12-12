-- ============================================================================
-- 0081 · Ingeniería · Campo › Estudio de podador (poda de arándano)
-- Módulo hermano de Estudio TOP (0046 y siguientes), con datos aparte:
--   · poda_actividades    catálogo «SEGUIMIENTO» (Evaluación Podadores.xlsx); se pueden crear etapas
--   · poda_podadores      maestro cargado por Excel (DNI, nombre, fundo, SUPERVISOR)
--   · poda_evaluaciones   un podador en un día: herramientas (1 o 2), # de campaña, rendimiento AR/MR/BR
--   · poda_tiempos        tomas por actividad (jornada secuencial, igual que TOP)
--   · poda_reba           igual que top_reba (mismo cálculo: fn_top_reba_calcular)
--   · poda_encuestas      encuesta al podador (respuestas en jsonb)
--   · poda_bim_pasos      pasos del diagrama bimanual (Bimanual Poda Arándano.xlsx · «Lista Pasos App»),
--                          con el tipo de cada mano (O operación · T transporte · D demora · S sostener)
--   · poda_bim_muestras   cada muestra (ciclo) cronometrada; id generado en el celular (subida idempotente)
--   · poda_bim_tiempos    milisegundos por paso y mano de cada muestra (copia del tipo y la descripción)
-- Lectura por RLS (rol + acceso campo.poda); escritura solo por rpc_poda_* (security definer).
-- Fotos REBA en el bucket privado «estudio-poda».
--
-- Revertir:
--   drop table if exists public.poda_bim_tiempos, public.poda_bim_muestras, public.poda_bim_pasos,
--     public.poda_encuestas, public.poda_reba, public.poda_tiempos, public.poda_evaluaciones,
--     public.poda_podadores, public.poda_actividades cascade;
--   drop sequence if exists public.poda_evaluaciones_seq, public.poda_actividades_nuevas_seq;
--   drop function if exists public.fn_poda_puede_editar(uuid), public.rpc_poda_guardar_evaluacion(jsonb),
--     public.rpc_poda_anular_evaluacion(uuid, boolean), public.rpc_poda_borrar_evaluacion(uuid),
--     public.rpc_poda_guardar_jornada(uuid, timestamptz, timestamptz), public.rpc_poda_guardar_tiempo(jsonb),
--     public.rpc_poda_borrar_tiempo(bigint), public.rpc_poda_crear_actividad(text, text, text),
--     public.rpc_poda_editar_actividad(smallint, text, text), public.rpc_poda_guardar_reba(jsonb),
--     public.rpc_poda_borrar_reba(bigint), public.rpc_poda_guardar_encuesta(uuid, jsonb),
--     public.rpc_poda_importar_podadores(jsonb), public.rpc_poda_estado_podador(bigint, boolean),
--     public.rpc_poda_guardar_paso(jsonb), public.rpc_poda_ordenar_pasos(integer[]),
--     public.rpc_poda_guardar_muestra(jsonb), public.rpc_poda_descartar_muestra(uuid, boolean);
--   drop policy if exists poda_fotos_insertar on storage.objects;
--   drop policy if exists poda_fotos_leer on storage.objects;
--   drop policy if exists poda_fotos_borrar on storage.objects;
--   delete from storage.buckets where id = 'estudio-poda';  -- solo si está vacío
-- ============================================================================

-- ================================================================ actividades (Tiempos)
create table if not exists public.poda_actividades (
  id smallint primary key,
  nombre text not null unique,
  clase text not null check (clase in ('productiva', 'soporte', 'espera', 'personal')),
  orden smallint not null default 0,
  activo boolean not null default true,
  sustento text,
  creado_por uuid,
  creado_txt text,
  creado_en timestamptz
);
-- Etapas nuevas creadas por los evaluadores: ids desde 100.
create sequence if not exists public.poda_actividades_nuevas_seq start 100;

insert into public.poda_actividades (id, nombre, clase, orden) values
  (1, 'Poda de planta con tijera', 'productiva', 1),
  (2, 'Poda de planta con tijerón', 'productiva', 2),
  (3, 'Charla de inicio de jornada', 'soporte', 3),
  (4, 'Entrega de herramientas (Tijera, tijerón, jarra pomo desinfectante)', 'soporte', 4),
  (5, 'Reunión con el personal', 'soporte', 5),
  (6, 'Desinfección de tijera y tijerón', 'soporte', 6),
  (7, 'Afilado de herramientas', 'soporte', 7),
  (8, 'Cambio de corte', 'soporte', 8),
  (9, 'Cambio de lote', 'soporte', 9),
  (10, 'Demora en asignación de corte', 'espera', 10),
  (11, 'Espera de entrega de herramientas', 'espera', 11),
  (12, 'Conteo de plantas (Tareador)', 'espera', 12),
  (13, 'Recojo de tijerón por olvido o falta de entrega', 'espera', 13),
  (14, 'Reunión por observaciones de defectos', 'espera', 14),
  (15, 'Rectificación de Poda', 'espera', 15),
  (16, 'Remplazo de tijera o tijerón por mal estado', 'espera', 16),
  (17, 'Servicios higiénicos (SS. HH.)', 'personal', 17),
  (18, 'Hidratación', 'personal', 18),
  (19, 'Almuerzo', 'personal', 19),
  -- Igual que en TOP: se abre sola entre el fin de una etapa y el inicio de la siguiente.
  (20, 'Tiempo muerto', 'espera', 20)
on conflict (id) do nothing;

-- ================================================================ podadores
create table if not exists public.poda_podadores (
  id bigserial primary key,
  dni text not null unique,
  nombre text not null,
  fundo text,
  supervisor text,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists poda_podadores_nombre_idx on public.poda_podadores (nombre);

-- ================================================================ evaluaciones
create sequence if not exists public.poda_evaluaciones_seq;

create table if not exists public.poda_evaluaciones (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique default 'PODA-' || lpad(nextval('public.poda_evaluaciones_seq')::text, 4, '0'),
  fecha date not null default (now() at time zone 'America/Lima')::date,
  fundo text,
  lote text,
  variedad text,
  podador text not null,
  podador_id bigint references public.poda_podadores(id),
  dni text,
  supervisor text,
  labor text not null default 'Poda de arándano',
  -- 1 o 2 de: TIJERA · TIJERON_ASR_M · TIJERON_ASR_L · TIJERON_BARNEL_L
  herramientas text[] not null check (cardinality(herramientas) between 1 and 2
    and herramientas <@ array['TIJERA', 'TIJERON_ASR_M', 'TIJERON_ASR_L', 'TIJERON_BARNEL_L']),
  campana smallint check (campana between 0 and 60),          -- n.° de campañas del podador
  rendimiento text check (rendimiento in ('AR', 'MR', 'BR')), -- alto / medio / bajo rendimiento
  -- Encabezado del diagrama bimanual
  operacion text not null default 'Poda Arándano 2026-2027',
  metodo text not null default 'Actual',
  observaciones text,
  jornada_inicio timestamptz,
  jornada_fin timestamptz,
  evaluador_id uuid default auth.uid() references public.perfiles(id),
  evaluador_txt text,
  anulada boolean not null default false,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists poda_evaluaciones_fecha_idx on public.poda_evaluaciones (fecha desc);
create unique index if not exists poda_evaluaciones_podador_dia on public.poda_evaluaciones (podador_id, fecha)
  where not anulada and podador_id is not null;

create table if not exists public.poda_tiempos (
  id bigserial primary key,
  evaluacion_id uuid not null references public.poda_evaluaciones(id) on delete cascade,
  actividad_id smallint not null references public.poda_actividades(id),
  -- Herramienta exacta de la etapa de poda (1 tijera / 2 tijerón); nula en las demás etapas.
  herramienta text check (herramienta is null or herramienta in ('TIJERA', 'TIJERON_ASR_M', 'TIJERON_ASR_L', 'TIJERON_BARNEL_L')),
  inicio timestamptz not null,
  fin timestamptz,
  duracion_seg integer generated always as (extract(epoch from (fin - inicio))::integer) stored,
  nota text,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  check (fin is null or fin >= inicio)
);
create index if not exists poda_tiempos_eval_idx on public.poda_tiempos (evaluacion_id);

create table if not exists public.poda_reba (
  id bigserial primary key,
  evaluacion_id uuid not null references public.poda_evaluaciones(id) on delete cascade,
  actividad_id smallint references public.poda_actividades(id),
  momento text,
  cuello smallint not null check (cuello between 1 and 2),
  cuello_mod boolean not null default false,
  tronco smallint not null check (tronco between 1 and 4),
  tronco_mod boolean not null default false,
  piernas smallint not null check (piernas between 1 and 2),
  piernas_mod smallint not null default 0 check (piernas_mod between 0 and 2),
  carga smallint not null default 0 check (carga between 0 and 2),
  carga_brusca boolean not null default false,
  brazo smallint not null check (brazo between 1 and 4),
  brazo_elevado boolean not null default false,
  brazo_apoyo boolean not null default false,
  antebrazo smallint not null check (antebrazo between 1 and 2),
  muneca smallint not null check (muneca between 1 and 2),
  muneca_mod boolean not null default false,
  agarre smallint not null default 0 check (agarre between 0 and 3),
  act_estatica boolean not null default false,
  act_repetitiva boolean not null default false,
  act_inestable boolean not null default false,
  tabla_a smallint, puntaje_a smallint, tabla_b smallint, puntaje_b smallint, puntaje_c smallint,
  puntaje_final smallint, nivel smallint, riesgo text,
  fotos text[] not null default '{}',
  observacion text,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now()
);
create index if not exists poda_reba_eval_idx on public.poda_reba (evaluacion_id);
-- Mismo cálculo que TOP: la función lee las columnas de la fila con to_jsonb(new).
drop trigger if exists trg_poda_reba_calcular on public.poda_reba;
create trigger trg_poda_reba_calcular before insert or update on public.poda_reba
  for each row execute function public.fn_top_reba_calcular();

create table if not exists public.poda_encuestas (
  evaluacion_id uuid primary key references public.poda_evaluaciones(id) on delete cascade,
  acepto boolean not null default true,
  respuestas jsonb not null default '{}'::jsonb,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

-- ================================================================ diagrama bimanual
create table if not exists public.poda_bim_pasos (
  id serial primary key,
  orden smallint not null default 0,
  desc_izq text not null,
  desc_der text not null,
  tipo_izq char(1) not null check (tipo_izq in ('O', 'T', 'D', 'S')),
  tipo_der char(1) not null check (tipo_der in ('O', 'T', 'D', 'S')),
  -- Herramienta con la que ocurre el paso: TIJERA, TIJERON (cualquiera de los tres) o GENERAL (ambas)
  contexto text not null check (contexto in ('TIJERA', 'TIJERON', 'GENERAL')),
  -- CICLO: se cronometra en cada ciclo · OCASIONAL: «fuera de ciclo», cuando ocurre
  frecuencia text not null default 'CICLO' check (frecuencia in ('CICLO', 'OCASIONAL')),
  activo boolean not null default true,
  creado_por uuid default auth.uid(),
  creado_txt text,
  actualizado_en timestamptz not null default now()
);

insert into public.poda_bim_pasos (id, orden, desc_izq, desc_der, tipo_izq, tipo_der, contexto, frecuencia) values
  (1, 1, 'Separa suavemente el follaje para visualizar las ramas.', 'Orienta las tijeras hacia la planta.', 'O', 'T', 'TIJERA', 'CICLO'),
  (2, 2, 'Sujeta la rama seleccionada para mantenerla estable.', 'Ubica las hojas de la tijera en el punto de corte indicado.', 'S', 'O', 'TIJERA', 'CICLO'),
  (3, 3, 'Mantiene la rama firme durante el corte.', 'Cierra las tijeras y realiza el corte.', 'S', 'O', 'TIJERA', 'CICLO'),
  (4, 4, 'Sujeta la porción cortada para evitar que quede entre las ramas.', 'Abre las tijeras y retira la herramienta del punto de corte.', 'S', 'T', 'TIJERA', 'CICLO'),
  (5, 5, 'Retira y coloca la rama cortada entre los líneos.', 'Coloca la tijera en la jarra.', 'T', 'T', 'TIJERA', 'CICLO'),
  (6, 6, 'Recoge el tijerón del suelo sujetándolo por uno de sus mangos.', 'Sujeta el otro mango del tijerón.', 'T', 'O', 'TIJERON', 'CICLO'),
  (7, 7, 'Dirige el tijerón hacia la zona de poda.', 'Dirige las cuchillas del tijerón hacia la rama que requiere corte.', 'T', 'T', 'TIJERON', 'CICLO'),
  (8, 8, 'Sujeta firme el mango izquierdo.', 'Sujeta firme el mango derecho.', 'S', 'O', 'TIJERON', 'CICLO'),
  (9, 9, 'Realiza el corte.', 'Realiza el corte.', 'S', 'O', 'TIJERON', 'CICLO'),
  (10, 10, 'Retira y coloca la rama cortada entre los líneos.', 'Coloca el tijerón en el suelo.', 'D', 'T', 'TIJERON', 'CICLO'),
  -- 11–15: sin clasificar en el formato; estimados (mano libre mientras mira = Demora, mano que sostiene = Sostener).
  (11, 11, 'Identifica la siguiente planta que requiere poda.', 'Observa la estructura de la planta para reconocer las ramas que requieren intervención.', 'D', 'S', 'GENERAL', 'OCASIONAL'),
  (12, 12, 'Separa las ramas que interfieren con la zona de trabajo.', 'Retira las ramas que dificultan el acceso a la zona de poda.', 'O', 'T', 'GENERAL', 'OCASIONAL'),
  (13, 13, 'Sostiene la jarra durante la actividad.', 'Deposita los residuos de poda en el recipiente correspondiente.', 'S', 'T', 'TIJERA', 'OCASIONAL'),
  (14, 14, 'Mantiene estable la planta durante la revisión.', 'Inspecciona visualmente la planta para identificar ramas pendientes de poda.', 'S', 'D', 'GENERAL', 'OCASIONAL'),
  (15, 15, 'Acomoda el follaje alrededor de la zona intervenida.', 'Revisa que la planta no presente ramas cortadas pendientes de retirar.', 'O', 'D', 'GENERAL', 'OCASIONAL')
on conflict (id) do nothing;
select setval(pg_get_serial_sequence('public.poda_bim_pasos', 'id'), greatest((select max(id) from public.poda_bim_pasos), 15));

create table if not exists public.poda_bim_muestras (
  id uuid primary key,                       -- lo genera el celular: reintentar la subida no duplica
  evaluacion_id uuid not null references public.poda_evaluaciones(id) on delete cascade,
  sesion smallint not null default 1,        -- toma de datos (planta)
  numero smallint not null default 1,        -- n.° de muestra dentro de la evaluación
  herramienta text not null check (herramienta in ('TIJERA', 'TIJERON_ASR_M', 'TIJERON_ASR_L', 'TIJERON_BARNEL_L')),
  inicio timestamptz,
  fin timestamptz,
  estado text not null default 'COMPLETA' check (estado in ('COMPLETA', 'INCOMPLETA')),
  descartada boolean not null default false,
  nota text,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists poda_bim_muestras_eval_idx on public.poda_bim_muestras (evaluacion_id);

create table if not exists public.poda_bim_tiempos (
  muestra_id uuid not null references public.poda_bim_muestras(id) on delete cascade,
  evaluacion_id uuid not null references public.poda_evaluaciones(id) on delete cascade,
  paso_id integer not null references public.poda_bim_pasos(id),
  mano char(1) not null check (mano in ('I', 'D')),
  ms integer not null check (ms between 0 and 600000),
  -- Copia del paso al medir: editar el paso no cambia lo ya medido.
  tipo char(1) not null check (tipo in ('O', 'T', 'D', 'S')),
  descripcion text,
  orden smallint,
  interrumpido boolean not null default false,
  primary key (muestra_id, paso_id, mano)
);
create index if not exists poda_bim_tiempos_eval_idx on public.poda_bim_tiempos (evaluacion_id);

-- ================================================================ accesos (0024)
do $$
declare t text;
begin
  foreach t in array array['poda_evaluaciones', 'poda_tiempos', 'poda_reba', 'poda_encuestas',
                           'poda_bim_muestras', 'poda_bim_tiempos', 'poda_bim_pasos'] loop
    execute format('drop trigger if exists %I on public.%I', 'trg_' || t || '_acceso', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.fn_exigir_acceso(%L, %L)',
      'trg_' || t || '_acceso', t, 'campo.poda.evaluar', 'Estudio Poda · Evaluar');
  end loop;
end $$;

-- ================================================================ RLS: solo lectura
do $$
declare t text;
begin
  foreach t in array array['poda_actividades', 'poda_podadores', 'poda_evaluaciones', 'poda_tiempos', 'poda_reba',
                           'poda_encuestas', 'poda_bim_pasos', 'poda_bim_muestras', 'poda_bim_tiempos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_leer', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.rol_actual() in (''admin'', ''captura'', ''visor'') and public.fn_tiene_acceso(''campo.poda''))', t || '_leer', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ================================================================ RPC de escritura
/** Admin, o quien creó la evaluación (con rol captura). */
create or replace function public.fn_poda_puede_editar(p_eval uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.rol_actual() = 'admin'
      or (public.rol_actual() = 'captura' and exists (
            select 1 from public.poda_evaluaciones e where e.id = p_eval and e.evaluador_id = auth.uid() and not e.anulada));
$$;

create or replace function public.rpc_poda_guardar_evaluacion(p jsonb)
returns public.poda_evaluaciones language plpgsql security definer set search_path = public as $$
declare
  v public.poda_evaluaciones; v_id uuid := nullif(p->>'id', '')::uuid;
  v_pod public.poda_podadores; v_nombre text; v_dni text; v_sup text; v_herr text[];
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
  if cardinality(v_herr) not between 1 and 2 then raise exception 'Elige 1 o 2 herramientas.'; end if;
  if not v_herr <@ array['TIJERA', 'TIJERON_ASR_M', 'TIJERON_ASR_L', 'TIJERON_BARNEL_L'] then raise exception 'Herramienta no válida.'; end if;
  if v_camp is not null and v_camp not between 0 and 60 then raise exception 'El n.° de campañas debe estar entre 0 y 60.'; end if;
  if v_rend is not null and v_rend not in ('AR', 'MR', 'BR') then raise exception 'Rendimiento: AR, MR o BR.'; end if;
  if nullif(p->>'fundo', '') is not null and not public.fn_fundo_permitido(p->>'fundo') then
    raise exception 'No tienes asignado el fundo %.', p->>'fundo';
  end if;
  if v_id is null then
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
    update public.poda_evaluaciones set
      fecha = coalesce(nullif(p->>'fecha', '')::date, fecha), fundo = nullif(p->>'fundo', ''), lote = upper(nullif(trim(p->>'lote'), '')),
      variedad = nullif(upper(trim(p->>'variedad')), ''), podador = v_nombre, podador_id = v_pod.id, dni = v_dni, supervisor = v_sup,
      labor = coalesce(nullif(trim(p->>'labor'), ''), labor), herramientas = v_herr, campana = v_camp, rendimiento = v_rend,
      operacion = coalesce(nullif(trim(p->>'operacion'), ''), operacion), metodo = coalesce(nullif(trim(p->>'metodo'), ''), metodo),
      observaciones = nullif(trim(p->>'observaciones'), ''), actualizado_en = now()
    where id = v_id returning * into v;
  end if;
  return v;
end;
$$;

create or replace function public.rpc_poda_anular_evaluacion(p_id uuid, p_anular boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_rol('admin', 'captura');
  if public.rol_actual() <> 'admin' and not exists (select 1 from public.poda_evaluaciones where id = p_id and evaluador_id = auth.uid()) then
    raise exception 'Solo quien creó la evaluación (o un admin) puede anularla.';
  end if;
  update public.poda_evaluaciones set anulada = p_anular, actualizado_en = now() where id = p_id;
  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'ESTUDIO_PODA', case when p_anular then 'Evaluación anulada' else 'Evaluación restaurada' end, p_id::text);
end;
$$;

/** Devuelve las rutas de fotos para borrarlas del Storage desde el navegador. */
create or replace function public.rpc_poda_borrar_evaluacion(p_id uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare v public.poda_evaluaciones; v_fotos text[];
begin
  perform public.exigir_rol('admin', 'captura');
  select * into v from public.poda_evaluaciones where id = p_id;
  if v.id is null then raise exception 'La evaluación ya no existe.'; end if;
  if public.rol_actual() <> 'admin' and v.evaluador_id is distinct from auth.uid() then
    raise exception 'Solo quien creó la evaluación (o un admin) puede borrarla.';
  end if;
  select coalesce(array_agg(f), '{}') into v_fotos from (select unnest(fotos) f from public.poda_reba where evaluacion_id = p_id) x;
  delete from public.poda_evaluaciones where id = p_id;
  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'ESTUDIO_PODA', 'Evaluación borrada', v.codigo || ' · ' || v.podador || ' · ' || v.fecha);
  return v_fotos;
end;
$$;

create or replace function public.rpc_poda_guardar_jornada(p_eval uuid, p_inicio timestamptz, p_fin timestamptz)
returns public.poda_evaluaciones language plpgsql security definer set search_path = public as $$
declare v public.poda_evaluaciones;
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_poda_puede_editar(p_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede registrar la jornada.'; end if;
  if p_inicio is not null and p_fin is not null and p_fin < p_inicio then raise exception 'El fin de jornada no puede ser antes del inicio.'; end if;
  update public.poda_evaluaciones set jornada_inicio = p_inicio, jornada_fin = p_fin, actualizado_en = now()
   where id = p_eval returning * into v;
  return v;
end;
$$;

create or replace function public.rpc_poda_guardar_tiempo(p jsonb)
returns public.poda_tiempos language plpgsql security definer set search_path = public as $$
declare
  v public.poda_tiempos; v_id bigint := nullif(p->>'id', '')::bigint; v_eval uuid := (p->>'evaluacion_id')::uuid;
  v_act smallint := (p->>'actividad_id')::smallint; v_fin timestamptz := nullif(p->>'fin', '')::timestamptz;
  v_herr text := nullif(p->>'herramienta', '');
begin
  -- Solo la poda lleva herramienta: tijera (1) = TIJERA; tijerón (2) = uno de los tres tijerones.
  if v_act = 1 then v_herr := 'TIJERA';
  elsif v_act = 2 then
    if v_herr is not null and v_herr not in ('TIJERON_ASR_M', 'TIJERON_ASR_L', 'TIJERON_BARNEL_L') then raise exception 'Elige el tijerón de la poda.'; end if;
  else v_herr := null;
  end if;
  perform public.exigir_rol('admin', 'captura');
  if v_id is not null then select evaluacion_id into v_eval from public.poda_tiempos where id = v_id; end if;
  if not public.fn_poda_puede_editar(v_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede registrar tiempos.'; end if;
  if v_id is null then
    insert into public.poda_tiempos (evaluacion_id, actividad_id, herramienta, inicio, fin, nota)
    values (v_eval, v_act, v_herr, (p->>'inicio')::timestamptz, v_fin, nullif(trim(p->>'nota'), ''))
    returning * into v;
  else
    update public.poda_tiempos set actividad_id = v_act, herramienta = v_herr, inicio = (p->>'inicio')::timestamptz, fin = v_fin, nota = nullif(trim(p->>'nota'), '')
    where id = v_id returning * into v;
  end if;
  return v;
end;
$$;

create or replace function public.rpc_poda_borrar_tiempo(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_eval uuid;
begin
  perform public.exigir_rol('admin', 'captura');
  select evaluacion_id into v_eval from public.poda_tiempos where id = p_id;
  if not public.fn_poda_puede_editar(v_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede borrar tiempos.'; end if;
  delete from public.poda_tiempos where id = p_id;
end;
$$;

create or replace function public.rpc_poda_crear_actividad(p_nombre text, p_clase text, p_sustento text)
returns public.poda_actividades language plpgsql security definer set search_path = public as $$
declare v public.poda_actividades; v_nombre text := regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_tiene_acceso('campo.poda.evaluar') then raise exception 'No tienes acceso a Estudio Poda · Evaluar.'; end if;
  if length(v_nombre) < 3 then raise exception 'Escribe el nombre de la etapa.'; end if;
  if coalesce(p_clase, '') not in ('productiva', 'soporte', 'espera', 'personal') then raise exception 'Elige el tipo de etapa.'; end if;
  select * into v from public.poda_actividades where lower(nombre) = lower(v_nombre);
  if found then
    if v.activo then raise exception 'Ya existe la etapa «%»: elígela de la lista.', v.nombre; end if;
    raise exception 'La etapa «%» existe pero está desactivada.', v.nombre;
  end if;
  insert into public.poda_actividades (id, nombre, clase, orden, sustento, creado_por, creado_txt, creado_en)
  values (nextval('public.poda_actividades_nuevas_seq'), v_nombre, p_clase, 900,
          coalesce(nullif(trim(p_sustento), ''), 'Agregada durante la evaluación'), auth.uid(),
          (select nombre from public.perfiles where id = auth.uid()), now())
  returning * into v;
  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'ESTUDIO_PODA', 'Etapa nueva', v.nombre || ' — ' || v.sustento);
  return v;
end;
$$;

create or replace function public.rpc_poda_editar_actividad(p_id smallint, p_nombre text, p_clase text)
returns public.poda_actividades language plpgsql security definer set search_path = public as $$
declare v public.poda_actividades; v_antes public.poda_actividades; v_nombre text := regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
begin
  -- En evaluación: edita quien registra (campo.poda.evaluar) o un admin, igual que los pasos bimanuales.
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_tiene_acceso('campo.poda.evaluar') then raise exception 'No tienes acceso a Estudio Poda · Evaluar.'; end if;
  select * into v_antes from public.poda_actividades where id = p_id;
  if not found then raise exception 'La etapa ya no existe.'; end if;
  if p_id = 20 then raise exception 'Esta etapa es fija y no se puede editar.'; end if;
  if length(v_nombre) < 3 then raise exception 'Escribe el nombre de la etapa.'; end if;
  if coalesce(p_clase, '') not in ('productiva', 'soporte', 'espera', 'personal') then raise exception 'Elige la categoría.'; end if;
  if p_id in (1, 2) and p_clase <> 'productiva' then raise exception 'La poda siempre es productiva.'; end if;
  if exists (select 1 from public.poda_actividades where lower(nombre) = lower(v_nombre) and id <> p_id) then
    raise exception 'Ya existe otra etapa llamada «%».', v_nombre;
  end if;
  update public.poda_actividades set nombre = v_nombre, clase = p_clase where id = p_id returning * into v;
  if v_antes.nombre <> v.nombre or v_antes.clase <> v.clase then
    insert into public.bitacora(usuario_id, modulo, accion, detalle)
      values (auth.uid(), 'ESTUDIO_PODA', 'Etapa editada', v_antes.nombre || ' (' || v_antes.clase || ') → ' || v.nombre || ' (' || v.clase || ')');
  end if;
  return v;
end;
$$;

create or replace function public.rpc_poda_guardar_reba(p jsonb)
returns public.poda_reba language plpgsql security definer set search_path = public as $$
declare v public.poda_reba; v_id bigint := nullif(p->>'id', '')::bigint; v_eval uuid := (p->>'evaluacion_id')::uuid;
begin
  perform public.exigir_rol('admin', 'captura');
  if v_id is not null then select evaluacion_id into v_eval from public.poda_reba where id = v_id; end if;
  if not public.fn_poda_puede_editar(v_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede editarla.'; end if;
  if v_id is null then
    if (select count(*) from public.poda_reba where evaluacion_id = v_eval) >= 6 then
      raise exception 'El REBA se evalúa hasta 6 veces por día: corrige uno de los registrados.';
    end if;
    insert into public.poda_reba (evaluacion_id, cuello, tronco, piernas, brazo, antebrazo, muneca) values (v_eval, 1, 1, 1, 1, 1, 1)
    returning id into v_id;
  end if;
  update public.poda_reba set
    actividad_id = nullif(p->>'actividad_id', '')::smallint, momento = nullif(trim(p->>'momento'), ''),
    cuello = (p->>'cuello')::smallint, cuello_mod = coalesce((p->>'cuello_mod')::boolean, false),
    tronco = (p->>'tronco')::smallint, tronco_mod = coalesce((p->>'tronco_mod')::boolean, false),
    piernas = (p->>'piernas')::smallint, piernas_mod = coalesce((p->>'piernas_mod')::smallint, 0),
    carga = coalesce((p->>'carga')::smallint, 0), carga_brusca = coalesce((p->>'carga_brusca')::boolean, false),
    brazo = (p->>'brazo')::smallint, brazo_elevado = coalesce((p->>'brazo_elevado')::boolean, false),
    brazo_apoyo = coalesce((p->>'brazo_apoyo')::boolean, false), antebrazo = (p->>'antebrazo')::smallint,
    muneca = (p->>'muneca')::smallint, muneca_mod = coalesce((p->>'muneca_mod')::boolean, false),
    agarre = coalesce((p->>'agarre')::smallint, 0), act_estatica = coalesce((p->>'act_estatica')::boolean, false),
    act_repetitiva = coalesce((p->>'act_repetitiva')::boolean, false), act_inestable = coalesce((p->>'act_inestable')::boolean, false),
    fotos = coalesce(array(select jsonb_array_elements_text(coalesce(p->'fotos', '[]'::jsonb))), '{}'),
    observacion = nullif(trim(p->>'observacion'), '')
  where id = v_id returning * into v;
  return v;
end;
$$;

create or replace function public.rpc_poda_borrar_reba(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_eval uuid;
begin
  perform public.exigir_rol('admin', 'captura');
  select evaluacion_id into v_eval from public.poda_reba where id = p_id;
  if not public.fn_poda_puede_editar(v_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede borrarla.'; end if;
  delete from public.poda_reba where id = p_id;
end;
$$;

create or replace function public.rpc_poda_guardar_encuesta(p_eval uuid, p jsonb)
returns public.poda_encuestas language plpgsql security definer set search_path = public as $$
declare v public.poda_encuestas;
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_poda_puede_editar(p_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede editarla.'; end if;
  insert into public.poda_encuestas (evaluacion_id, acepto, respuestas, actualizado_en)
  values (p_eval, coalesce((p->>'acepto')::boolean, true), coalesce(p->'respuestas', '{}'::jsonb), now())
  on conflict (evaluacion_id) do update set acepto = excluded.acepto, respuestas = excluded.respuestas, actualizado_en = now()
  returning * into v;
  return v;
end;
$$;

create or replace function public.rpc_poda_importar_podadores(p_filas jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_nuevos int := 0; v_total int := 0;
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_tiene_acceso('campo.poda.evaluar') then raise exception 'No tienes acceso a «Estudio Poda · Evaluar».'; end if;
  select count(distinct trim(x->>'dni')) into v_nuevos from jsonb_array_elements(p_filas) x
   where nullif(trim(x->>'dni'), '') is not null
     and not exists (select 1 from public.poda_podadores c where c.dni = trim(x->>'dni'));
  insert into public.poda_podadores (dni, nombre, fundo, supervisor, activo, actualizado_en)
  select distinct on (trim(x->>'dni')) trim(x->>'dni'), upper(trim(x->>'nombre')), nullif(upper(trim(x->>'fundo')), ''),
         nullif(upper(trim(x->>'supervisor')), ''), true, now()
  from jsonb_array_elements(p_filas) x
  where nullif(trim(x->>'dni'), '') is not null and nullif(trim(x->>'nombre'), '') is not null
  on conflict (dni) do update set nombre = excluded.nombre, fundo = coalesce(excluded.fundo, poda_podadores.fundo),
    supervisor = coalesce(excluded.supervisor, poda_podadores.supervisor), activo = true, actualizado_en = now();
  get diagnostics v_total = row_count;
  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'ESTUDIO_PODA', 'Podadores importados', v_total || ' filas (' || v_nuevos || ' nuevos)');
  return jsonb_build_object('nuevos', v_nuevos, 'actualizados', greatest(v_total - v_nuevos, 0));
end;
$$;

create or replace function public.rpc_poda_estado_podador(p_id bigint, p_activo boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_tiene_acceso('campo.poda.evaluar') then raise exception 'No tienes acceso a «Estudio Poda · Evaluar».'; end if;
  update public.poda_podadores set activo = p_activo, actualizado_en = now() where id = p_id;
end;
$$;

/** Crear o editar un paso del bimanual (cualquier evaluador): ambos tipos y la herramienta son obligatorios. */
create or replace function public.rpc_poda_guardar_paso(p jsonb)
returns public.poda_bim_pasos language plpgsql security definer set search_path = public as $$
declare v public.poda_bim_pasos; v_id int := nullif(p->>'id', '')::int;
  v_izq text := regexp_replace(trim(coalesce(p->>'desc_izq', '')), '\s+', ' ', 'g');
  v_der text := regexp_replace(trim(coalesce(p->>'desc_der', '')), '\s+', ' ', 'g');
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_tiene_acceso('campo.poda.evaluar') then raise exception 'No tienes acceso a Estudio Poda · Evaluar.'; end if;
  if length(v_izq) < 1 or length(v_der) < 1 then raise exception 'Describe lo que hace cada mano (usa «—» si una mano no hace nada).'; end if;
  if coalesce(p->>'tipo_izq', '') not in ('O', 'T', 'D', 'S') or coalesce(p->>'tipo_der', '') not in ('O', 'T', 'D', 'S') then
    raise exception 'Elige el tipo de operación de cada mano.';
  end if;
  if coalesce(p->>'contexto', '') not in ('TIJERA', 'TIJERON', 'GENERAL') then raise exception 'Elige la herramienta del paso.'; end if;
  if v_id is null then
    insert into public.poda_bim_pasos (orden, desc_izq, desc_der, tipo_izq, tipo_der, contexto, frecuencia, creado_txt)
    values (coalesce(nullif(p->>'orden', '')::smallint, (select coalesce(max(orden), 0) + 1 from public.poda_bim_pasos)),
            v_izq, v_der, p->>'tipo_izq', p->>'tipo_der', p->>'contexto', coalesce(nullif(p->>'frecuencia', ''), 'CICLO'),
            (select nombre from public.perfiles where id = auth.uid()))
    returning * into v;
    insert into public.bitacora(usuario_id, modulo, accion, detalle) values (auth.uid(), 'ESTUDIO_PODA', 'Paso bimanual nuevo', v.id || ' · ' || v.desc_izq || ' | ' || v.desc_der);
  else
    update public.poda_bim_pasos set desc_izq = v_izq, desc_der = v_der, tipo_izq = p->>'tipo_izq', tipo_der = p->>'tipo_der',
      contexto = p->>'contexto', frecuencia = coalesce(nullif(p->>'frecuencia', ''), frecuencia),
      activo = coalesce((p->>'activo')::boolean, activo), actualizado_en = now()
    where id = v_id returning * into v;
    if v.id is null then raise exception 'El paso ya no existe.'; end if;
    insert into public.bitacora(usuario_id, modulo, accion, detalle) values (auth.uid(), 'ESTUDIO_PODA', 'Paso bimanual editado', v.id || ' · ' || v.desc_izq || ' | ' || v.desc_der || case when v.activo then '' else ' (quitado)' end);
  end if;
  return v;
end;
$$;

/** Orden de los pasos: el n.° de cada id es su posición en la lista. */
create or replace function public.rpc_poda_ordenar_pasos(p_ids integer[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_rol('admin', 'captura');
  if not public.fn_tiene_acceso('campo.poda.evaluar') then raise exception 'No tienes acceso a Estudio Poda · Evaluar.'; end if;
  update public.poda_bim_pasos s set orden = x.n, actualizado_en = now()
  from unnest(p_ids) with ordinality as x(id, n) where s.id = x.id;
end;
$$;

/**
 * Guarda una muestra con todos sus tiempos (upsert por id + reemplazo de sus tiempos, en una transacción).
 * p: { id, evaluacion_id, sesion, numero, herramienta, inicio, fin, estado, nota,
 *      tiempos: [{ paso_id, mano: 'I'|'D', ms, tipo, descripcion, orden, interrumpido }] }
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
  insert into public.poda_bim_tiempos (muestra_id, evaluacion_id, paso_id, mano, ms, tipo, descripcion, orden, interrumpido)
  select distinct on ((x->>'paso_id')::int, x->>'mano') v_id, v_eval, (x->>'paso_id')::int, x->>'mano', round((x->>'ms')::numeric)::int,
         x->>'tipo', nullif(x->>'descripcion', ''), nullif(x->>'orden', '')::smallint, coalesce((x->>'interrumpido')::boolean, false)
  from jsonb_array_elements(coalesce(p->'tiempos', '[]'::jsonb)) with ordinality as t(x, n)
  order by (x->>'paso_id')::int, x->>'mano', n desc;   -- si un paso se midió dos veces, vale la última
  return v;
end;
$$;

create or replace function public.rpc_poda_descartar_muestra(p_id uuid, p_descartar boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare v_eval uuid;
begin
  perform public.exigir_rol('admin', 'captura');
  select evaluacion_id into v_eval from public.poda_bim_muestras where id = p_id;
  if v_eval is null then raise exception 'La muestra ya no existe.'; end if;
  if not public.fn_poda_puede_editar(v_eval) then raise exception 'Solo quien creó la evaluación (o un admin) puede descartar muestras.'; end if;
  update public.poda_bim_muestras set descartada = p_descartar, actualizado_en = now() where id = p_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['fn_poda_puede_editar(uuid)', 'rpc_poda_guardar_evaluacion(jsonb)', 'rpc_poda_anular_evaluacion(uuid, boolean)',
    'rpc_poda_borrar_evaluacion(uuid)', 'rpc_poda_guardar_jornada(uuid, timestamptz, timestamptz)', 'rpc_poda_guardar_tiempo(jsonb)',
    'rpc_poda_borrar_tiempo(bigint)', 'rpc_poda_crear_actividad(text, text, text)', 'rpc_poda_editar_actividad(smallint, text, text)',
    'rpc_poda_guardar_reba(jsonb)', 'rpc_poda_borrar_reba(bigint)', 'rpc_poda_guardar_encuesta(uuid, jsonb)',
    'rpc_poda_importar_podadores(jsonb)', 'rpc_poda_estado_podador(bigint, boolean)', 'rpc_poda_guardar_paso(jsonb)',
    'rpc_poda_ordenar_pasos(integer[])', 'rpc_poda_guardar_muestra(jsonb)', 'rpc_poda_descartar_muestra(uuid, boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ================================================================ fotos (Storage privado)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('estudio-poda', 'estudio-poda', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists poda_fotos_insertar on storage.objects;
create policy poda_fotos_insertar on storage.objects for insert to authenticated
  with check (bucket_id = 'estudio-poda' and public.rol_actual() in ('admin', 'captura'));
drop policy if exists poda_fotos_leer on storage.objects;
create policy poda_fotos_leer on storage.objects for select to authenticated
  using (bucket_id = 'estudio-poda' and public.rol_actual() in ('admin', 'captura', 'visor'));
drop policy if exists poda_fotos_borrar on storage.objects;
create policy poda_fotos_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'estudio-poda' and public.rol_actual() in ('admin', 'captura'));
