-- 0082: Tiempo de ciclo · Arándano Campo-Planta (ciclos_cp)
--
--   Réplica del Excel «5.1. TIEMPOS DE CICLO - firmeza de baya.xlsx» (hoja «BD »): el ciclo va desde
--   el inicio de cosecha hasta el inicio del enfriamiento en túnel, pasando por PDC, pesado, gasificado
--   y antecámara. Tabla hermana de ciclos_cosecha (como uva_ciclos en 0053): datos aparte, mismo estilo.
--
--   · ciclos_cp: cabecera + 24 marcas de hora (con segundos). El trigger pone el código CP-000001,
--     la semana (WEEKNUM sistema 1, como 0002), normaliza el lote (fn_lote_normalizado, 0042/0045),
--     calcula los 22 tramos en minutos (columnas K…BD del Excel), la estadía de la motocarga en C.S.
--     (informativa, no suma), el tiempo de ciclo total (inicio enfriamiento − inicio cosecha) y sus horas,
--     y marca cerrado cuando hay inicio de enfriamiento en túnel.
--   · Acceso: módulo campo.arandano_cp (campo.arandano_cp.captura registra; horario de Config › Accesos).
--     Fundos asignados (0018) y «solo sus ciclos» (0042) igual que Arándano.
--   · Escritura solo por RPC security definer:
--       rpc_iniciar_ciclo_cp(p)                         crea el ciclo con los campos de «cosecha»
--       rpc_agregar_etapa_cp(codigo, etapa, datos)      escribe solo las claves de esa etapa que vengan ('' → vacío)
--       rpc_firmeza_cp(codigo, pct)                     % firmeza de baya 0..100 (null la borra), también con ciclo cerrado
--       rpc_eliminar_ciclo_cp(codigo, motivo)           solo admin; copia a ciclos_cp_papelera
--   · Lectura: RLS (rol + acceso campo.arandano_cp + fundo + solo propios). sync-sheets (service_role) lo
--     lleva completo a la pestaña ACP_BD.
--
-- Revertir:
--   drop table if exists public.ciclos_cp, public.ciclos_cp_papelera cascade;
--   drop sequence if exists public.ciclos_cp_codigo_seq;
--   drop function if exists public.fn_ciclos_cp_calcular(), public.fn_ciclo_cp_a_papelera(),
--     public.fn_ciclos_cp_datos(jsonb, text[]), public.fn_ciclos_cp_claves(text),
--     public.rpc_iniciar_ciclo_cp(jsonb), public.rpc_agregar_etapa_cp(text, text, jsonb),
--     public.rpc_firmeza_cp(text, numeric), public.rpc_eliminar_ciclo_cp(text, text);

-- ================================================================ tabla
create sequence if not exists public.ciclos_cp_codigo_seq start 1;

create table if not exists public.ciclos_cp (
  id bigserial primary key,
  codigo text unique,
  origen text not null default 'app',

  -- Cabecera (etapa «cosecha»)
  fecha date not null,
  semana integer,
  fundo text not null,
  lote text,
  lider text,
  presentacion text,
  variedad text,
  calibre text,
  diseno_cs text check (diseno_cs in ('CS ANTIGUA', 'CS NUEVA')),
  num_jabas numeric(8,2),
  placa text,
  observacion text,
  firmeza_pct numeric(5,2) check (firmeza_pct between 0 and 100),

  -- Marcas de hora (con segundos)
  inicio_cosecha timestamptz,
  fin_cosecha timestamptz,
  inicio_jabero timestamptz,
  fin_jabero timestamptz,
  hora_llegada_moto timestamptz,
  inicio_carga_moto timestamptz,
  fin_carga_moto timestamptz,
  inicio_traslado_pdc timestamptz,
  fin_traslado_pdc timestamptz,
  inicio_descarga_armado timestamptz,
  fin_descarga_armado timestamptz,
  inicio_traslado_pesado timestamptz,
  fin_traslado_pesado timestamptz,
  inicio_pesado timestamptz,
  fin_pesado timestamptz,
  inicio_traslado_gasif timestamptz,
  fin_traslado_gasif timestamptz,
  inicio_gasificado timestamptz,
  fin_gasificado timestamptz,
  inicio_traslado_antecamara timestamptz,
  fin_traslado_antecamara timestamptz,
  inicio_traslado_tunel timestamptz,
  fin_traslado_tunel timestamptz,
  inicio_enfriamiento_tunel timestamptz,

  -- Tramos en minutos: los llena el trigger, nunca el cliente (orden = columnas K…BD del Excel)
  t_cosecha numeric,
  t_espera_jabero numeric,
  t_jabero numeric,
  t_estadia_cs numeric,
  t_carga_moto numeric,
  t_espera_traslado numeric,
  t_traslado_pdc numeric,
  t_espera_descarga numeric,
  t_descarga_armado numeric,
  t_espera_traslado_pesado numeric,
  t_traslado_pesado numeric,
  t_espera_pesado numeric,
  t_pesado numeric,
  t_espera_traslado_gasif numeric,
  t_traslado_gasif numeric,
  t_espera_gasificado numeric,
  t_gasificado numeric,
  t_espera_traslado_antecamara numeric,
  t_traslado_antecamara numeric,
  t_estadia_antecamara numeric,
  t_traslado_tunel numeric,
  t_espera_enfriamiento numeric,
  t_estadia_moto_cs numeric,          -- informativo (no suma)
  t_ciclo_total numeric,
  t_ciclo_horas numeric,
  cerrado boolean not null default false,

  creado_por uuid references public.perfiles(id),
  creado_en timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id),
  actualizado_en timestamptz not null default now()
);

create index if not exists ciclos_cp_semana_fundo_idx on public.ciclos_cp (semana, fundo);
create index if not exists ciclos_cp_fecha_idx on public.ciclos_cp (fecha desc);
create index if not exists ciclos_cp_abiertos_idx on public.ciclos_cp (fecha desc) where not cerrado;
create index if not exists ciclos_cp_creado_por_idx on public.ciclos_cp (creado_por);

-- ================================================================ fórmulas (trigger)
create or replace function public.fn_ciclos_cp_calcular()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.codigo is null then
      new.codigo := 'CP-' || lpad(nextval('public.ciclos_cp_codigo_seq')::text, 6, '0');
    end if;
  else
    new.codigo := old.codigo;            -- el código no cambia nunca
  end if;

  new.semana := public.weeknum_excel_sistema1(new.fecha);
  new.lote   := public.fn_lote_normalizado(new.lote);

  -- Diferencia en minutos con decimales; null si falta alguna de las dos marcas.
  new.t_cosecha                    := extract(epoch from (new.fin_cosecha                - new.inicio_cosecha)) / 60;
  new.t_espera_jabero              := extract(epoch from (new.inicio_jabero              - new.fin_cosecha)) / 60;
  new.t_jabero                     := extract(epoch from (new.fin_jabero                 - new.inicio_jabero)) / 60;
  new.t_estadia_cs                 := extract(epoch from (new.inicio_carga_moto          - new.fin_jabero)) / 60;
  new.t_carga_moto                 := extract(epoch from (new.fin_carga_moto             - new.inicio_carga_moto)) / 60;
  new.t_espera_traslado            := extract(epoch from (new.inicio_traslado_pdc        - new.fin_carga_moto)) / 60;
  new.t_traslado_pdc               := extract(epoch from (new.fin_traslado_pdc           - new.inicio_traslado_pdc)) / 60;
  new.t_espera_descarga            := extract(epoch from (new.inicio_descarga_armado     - new.fin_traslado_pdc)) / 60;
  new.t_descarga_armado            := extract(epoch from (new.fin_descarga_armado        - new.inicio_descarga_armado)) / 60;
  new.t_espera_traslado_pesado     := extract(epoch from (new.inicio_traslado_pesado     - new.fin_descarga_armado)) / 60;
  new.t_traslado_pesado            := extract(epoch from (new.fin_traslado_pesado        - new.inicio_traslado_pesado)) / 60;
  new.t_espera_pesado              := extract(epoch from (new.inicio_pesado              - new.fin_traslado_pesado)) / 60;
  new.t_pesado                     := extract(epoch from (new.fin_pesado                 - new.inicio_pesado)) / 60;
  new.t_espera_traslado_gasif      := extract(epoch from (new.inicio_traslado_gasif      - new.fin_pesado)) / 60;
  new.t_traslado_gasif             := extract(epoch from (new.fin_traslado_gasif         - new.inicio_traslado_gasif)) / 60;
  new.t_espera_gasificado          := extract(epoch from (new.inicio_gasificado          - new.fin_traslado_gasif)) / 60;
  new.t_gasificado                 := extract(epoch from (new.fin_gasificado             - new.inicio_gasificado)) / 60;
  new.t_espera_traslado_antecamara := extract(epoch from (new.inicio_traslado_antecamara - new.fin_gasificado)) / 60;
  new.t_traslado_antecamara        := extract(epoch from (new.fin_traslado_antecamara    - new.inicio_traslado_antecamara)) / 60;
  new.t_estadia_antecamara         := extract(epoch from (new.inicio_traslado_tunel      - new.fin_traslado_antecamara)) / 60;
  new.t_traslado_tunel             := extract(epoch from (new.fin_traslado_tunel         - new.inicio_traslado_tunel)) / 60;
  new.t_espera_enfriamiento        := extract(epoch from (new.inicio_enfriamiento_tunel  - new.fin_traslado_tunel)) / 60;
  new.t_estadia_moto_cs            := extract(epoch from (new.inicio_traslado_pdc        - new.hora_llegada_moto)) / 60;

  -- Igual que la columna «TIEMPO DE CICLO» del Excel (= suma de los 22 tramos cuando están todas las marcas).
  new.t_ciclo_total := extract(epoch from (new.inicio_enfriamiento_tunel - new.inicio_cosecha)) / 60;
  new.t_ciclo_horas := new.t_ciclo_total / 60;
  new.cerrado := new.inicio_enfriamiento_tunel is not null;

  new.actualizado_en := now();
  return new;
end;
$$;
revoke execute on function public.fn_ciclos_cp_calcular() from public, anon, authenticated;

drop trigger if exists trg_ciclos_cp_calcular on public.ciclos_cp;
create trigger trg_ciclos_cp_calcular before insert or update on public.ciclos_cp
  for each row execute function public.fn_ciclos_cp_calcular();

-- Fundos asignados (0018): mismo trigger que ciclos_cosecha.
drop trigger if exists trg_ciclo_cp_fundo_permitido on public.ciclos_cp;
create trigger trg_ciclo_cp_fundo_permitido before insert or update on public.ciclos_cp
  for each row execute function public.fn_ciclo_fundo_permitido();

-- Acceso y horario al registrar (0024 / 0050).
drop trigger if exists trg_ciclo_cp_acceso on public.ciclos_cp;
create trigger trg_ciclo_cp_acceso before insert or update on public.ciclos_cp
  for each row execute function public.fn_exigir_acceso('campo.arandano_cp.captura', 'Toma de tiempos · Arándano Campo-Planta');

-- ================================================================ papelera y bloqueos (como 0011)
create table if not exists public.ciclos_cp_papelera (
  id bigserial primary key,
  codigo text,
  ciclo jsonb not null,
  motivo text,
  eliminado_por uuid references public.perfiles(id) on delete set null,
  eliminado_en timestamptz not null default now()
);
alter table public.ciclos_cp_papelera enable row level security;
drop policy if exists ciclos_cp_papelera_select_admin on public.ciclos_cp_papelera;
create policy ciclos_cp_papelera_select_admin on public.ciclos_cp_papelera for select
  to authenticated using (public.rol_actual() = 'admin');
revoke insert, update, delete on public.ciclos_cp_papelera from anon, authenticated;
revoke select on public.ciclos_cp_papelera from anon;

create or replace function public.fn_ciclo_cp_a_papelera()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.ciclos_cp_papelera (codigo, ciclo, motivo, eliminado_por)
  values (old.codigo, to_jsonb(old),
          coalesce(nullif(current_setting('agritracer.motivo', true), ''), 'Borrado directo en la base de datos (fuera de la app)'),
          (select id from public.perfiles where id = auth.uid()));
  return old;
end;
$$;
revoke execute on function public.fn_ciclo_cp_a_papelera() from public, anon, authenticated;

drop trigger if exists trg_ciclos_cp_a_papelera on public.ciclos_cp;
create trigger trg_ciclos_cp_a_papelera after delete on public.ciclos_cp
  for each row execute function public.fn_ciclo_cp_a_papelera();

do $$
declare t text;
begin
  foreach t in array array['ciclos_cp', 'ciclos_cp_papelera'] loop
    execute format('drop trigger if exists trg_bloquear_truncate on public.%I', t);
    execute format('create trigger trg_bloquear_truncate before truncate on public.%I for each statement execute function public.fn_bloquear_vaciado()', t);
  end loop;
end $$;

-- ================================================================ RLS: solo lectura
alter table public.ciclos_cp enable row level security;
drop policy if exists ciclos_cp_select on public.ciclos_cp;
create policy ciclos_cp_select on public.ciclos_cp for select to authenticated
  using (public.rol_actual() in ('admin', 'captura', 'visor')
         and (select public.fn_tiene_acceso('campo.arandano_cp'))
         and public.fn_fundo_permitido(fundo)
         and ((select public.fn_ciclos_ver_todos()) or creado_por = (select auth.uid())));
revoke insert, update, delete on public.ciclos_cp from anon, authenticated;
revoke select on public.ciclos_cp from anon;

-- ================================================================ RPC
/** Claves que acepta cada etapa (contrato). «observacion» vale en todas. Etapa desconocida → null. */
create or replace function public.fn_ciclos_cp_claves(p_etapa text)
returns text[] language sql immutable set search_path = public as $$
  select s.c || array['observacion'] from (select case p_etapa
    when 'cosecha'             then array['fecha', 'fundo', 'lote', 'lider', 'presentacion', 'variedad', 'calibre', 'diseno_cs', 'inicio_cosecha', 'fin_cosecha']
    when 'jabero'              then array['inicio_jabero', 'fin_jabero', 'num_jabas']
    when 'motocarga'           then array['hora_llegada_moto', 'placa', 'inicio_carga_moto', 'fin_carga_moto']
    when 'traslado_pdc'        then array['inicio_traslado_pdc', 'fin_traslado_pdc']
    when 'descarga_armado'     then array['inicio_descarga_armado', 'fin_descarga_armado']
    when 'traslado_pesado'     then array['inicio_traslado_pesado', 'fin_traslado_pesado']
    when 'pesado'              then array['inicio_pesado', 'fin_pesado']
    when 'traslado_gasif'      then array['inicio_traslado_gasif', 'fin_traslado_gasif']
    when 'gasificado'          then array['inicio_gasificado', 'fin_gasificado']
    when 'traslado_antecamara' then array['inicio_traslado_antecamara', 'fin_traslado_antecamara']
    when 'traslado_tunel'      then array['inicio_traslado_tunel', 'fin_traslado_tunel']
    when 'enfriamiento_tunel'  then array['inicio_enfriamiento_tunel']
  end as c) s
  where s.c is not null;   -- sin esto, null || array['observacion'] daría {observacion} y aceptaría cualquier etapa
$$;

/** Deja solo las claves permitidas que vengan en p_datos, limpias: texto sin espacios al borde,
 *  '' → null, N° de jabas con coma decimal → punto, diseño de casa sombra en mayúsculas. */
create or replace function public.fn_ciclos_cp_datos(p_datos jsonb, p_claves text[])
returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(e.key,
    case
      when jsonb_typeof(e.value) <> 'string' then e.value
      when nullif(trim(e.value #>> '{}'), '') is null then 'null'::jsonb
      when e.key = 'num_jabas' then to_jsonb(replace(trim(e.value #>> '{}'), ',', '.'))
      when e.key = 'diseno_cs' then to_jsonb(upper(trim(e.value #>> '{}')))
      else to_jsonb(trim(e.value #>> '{}'))
    end), '{}'::jsonb)
  from jsonb_each(coalesce(p_datos, '{}'::jsonb)) e
  where e.key = any (p_claves);
$$;
revoke execute on function public.fn_ciclos_cp_claves(text) from public, anon, authenticated;
revoke execute on function public.fn_ciclos_cp_datos(jsonb, text[]) from public, anon, authenticated;

create or replace function public.rpc_iniciar_ciclo_cp(p jsonb)
returns public.ciclos_cp language plpgsql security definer set search_path = public as $$
declare
  v_d jsonb := public.fn_ciclos_cp_datos(p, public.fn_ciclos_cp_claves('cosecha'));
  v public.ciclos_cp := jsonb_populate_record(null::public.ciclos_cp, v_d);
  v_fila public.ciclos_cp;
begin
  perform public.exigir_rol('admin', 'captura');
  if v.fecha is null then raise exception 'Indica la fecha del ciclo.'; end if;
  if v.fundo is null then raise exception 'Indica el fundo del ciclo.'; end if;

  insert into public.ciclos_cp (
    fecha, fundo, lote, lider, presentacion, variedad, calibre, diseno_cs,
    inicio_cosecha, fin_cosecha, observacion, creado_por, actualizado_por
  ) values (
    v.fecha, v.fundo, v.lote, v.lider, v.presentacion, v.variedad, v.calibre, v.diseno_cs,
    v.inicio_cosecha, v.fin_cosecha, v.observacion, auth.uid(), auth.uid()
  ) returning * into v_fila;

  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'CICLOS_CP', 'Iniciado', v_fila.codigo);
  return v_fila;
end;
$$;

create or replace function public.rpc_agregar_etapa_cp(p_codigo text, p_etapa text, p_datos jsonb)
returns public.ciclos_cp language plpgsql security definer set search_path = public as $$
declare
  v_claves text[] := public.fn_ciclos_cp_claves(p_etapa);
  v_d jsonb; v_set text; v_fila public.ciclos_cp;
begin
  perform public.exigir_rol('admin', 'captura');
  if v_claves is null then raise exception 'Etapa desconocida: %', p_etapa; end if;
  if not exists (select 1 from public.ciclos_cp where codigo = p_codigo) then
    raise exception 'Ciclo % no encontrado', p_codigo;
  end if;

  v_d := public.fn_ciclos_cp_datos(p_datos, v_claves);
  -- Fecha y fundo son obligatorios: vacíos no borran lo que ya hay.
  if v_d ? 'fecha' and jsonb_typeof(v_d->'fecha') = 'null' then v_d := v_d - 'fecha'; end if;
  if v_d ? 'fundo' and jsonb_typeof(v_d->'fundo') = 'null' then v_d := v_d - 'fundo'; end if;

  -- Solo las columnas que vinieron (nombres ya filtrados por la lista de la etapa).
  select string_agg(format('%I = r.%I', k, k), ', ') into v_set from jsonb_object_keys(v_d) k;
  v_set := coalesce(v_set || ', ', '') || 'actualizado_por = auth.uid()';

  execute format('update public.ciclos_cp c set %s from jsonb_populate_record(null::public.ciclos_cp, $1) r
                  where c.codigo = $2 returning c.*', v_set)
    into v_fila using v_d, p_codigo;

  if v_fila.id is null then raise exception 'Ciclo % no encontrado', p_codigo; end if;

  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'CICLOS_CP', 'Etapa guardada: ' || p_etapa, p_codigo);
  return v_fila;
end;
$$;

create or replace function public.rpc_firmeza_cp(p_codigo text, p_pct numeric)
returns public.ciclos_cp language plpgsql security definer set search_path = public as $$
declare v_fila public.ciclos_cp;
begin
  perform public.exigir_rol('admin', 'captura');
  if p_pct is not null and (p_pct < 0 or p_pct > 100) then
    raise exception 'El %% de firmeza de baya debe estar entre 0 y 100.';
  end if;
  update public.ciclos_cp set firmeza_pct = round(p_pct, 2), actualizado_por = auth.uid()
    where codigo = p_codigo returning * into v_fila;
  if v_fila.id is null then raise exception 'Ciclo % no encontrado', p_codigo; end if;

  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'CICLOS_CP', 'Firmeza de baya', p_codigo || ' · ' || coalesce(round(p_pct, 2)::text || ' %', 'borrada'));
  return v_fila;
end;
$$;

create or replace function public.rpc_eliminar_ciclo_cp(p_codigo text, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_motivo text := coalesce(nullif(trim(p_motivo), ''), 'Dato de prueba');
begin
  perform public.exigir_rol('admin');
  select id into v_id from public.ciclos_cp where codigo = p_codigo;
  if v_id is null then raise exception 'No existe el ciclo %.', p_codigo; end if;
  perform set_config('agritracer.motivo', v_motivo, true);
  delete from public.ciclos_cp where id = v_id;   -- trg_ciclos_cp_a_papelera lo copia a ciclos_cp_papelera
  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'CICLOS_CP', 'Ciclo eliminado (papelera)', p_codigo || ' · ' || v_motivo);
end;
$$;

revoke execute on function public.rpc_iniciar_ciclo_cp(jsonb) from public, anon;
revoke execute on function public.rpc_agregar_etapa_cp(text, text, jsonb) from public, anon;
revoke execute on function public.rpc_firmeza_cp(text, numeric) from public, anon;
revoke execute on function public.rpc_eliminar_ciclo_cp(text, text) from public, anon;
grant execute on function public.rpc_iniciar_ciclo_cp(jsonb) to authenticated;
grant execute on function public.rpc_agregar_etapa_cp(text, text, jsonb) to authenticated;
grant execute on function public.rpc_firmeza_cp(text, numeric) to authenticated;
grant execute on function public.rpc_eliminar_ciclo_cp(text, text) to authenticated;

-- ================================================================ prueba (no se ejecuta)
-- Fila 2 de la hoja «BD » del Excel. Como postgres / SQL Editor: auth.uid() es nulo, así que los triggers
-- de acceso y de fundo no aplican. Código fijo para no gastar la secuencia. Todo se deshace con rollback.
-- Esperado (min): cosecha 11.48 · espera jabero 21.32 · jabero 4.60 · estadía C.S. 46.42 · carga moto 0.22
--   espera traslado 0.75 · traslado PDC 2.10 · espera descarga 0.27 · descarga y armado 1.85
--   espera traslado pesado 38.72 · traslado pesado 1.20 · espera pesado 40.23 · pesado 1.03
--   espera traslado gasif. 2.20 · traslado gasif. 0.50 · espera gasificado 22.90 · gasificado 12.07
--   espera traslado antecámara 6.23 · traslado antecámara 1.20 · estadía antecámara 7.87 · traslado túnel 0.50
--   espera enfriamiento 1.40 · estadía moto C.S. 1.93 · ciclo 225.05 (3.7508 h) · semana 48 · cerrado true
--
-- begin;
-- insert into public.ciclos_cp (codigo, fecha, fundo, lote, lider, presentacion, variedad, calibre, diseno_cs, num_jabas, placa,
--   inicio_cosecha, fin_cosecha, inicio_jabero, fin_jabero, hora_llegada_moto, inicio_carga_moto, fin_carga_moto,
--   inicio_traslado_pdc, fin_traslado_pdc, inicio_descarga_armado, fin_descarga_armado,
--   inicio_traslado_pesado, fin_traslado_pesado, inicio_pesado, fin_pesado,
--   inicio_traslado_gasif, fin_traslado_gasif, inicio_gasificado, fin_gasificado,
--   inicio_traslado_antecamara, fin_traslado_antecamara, inicio_traslado_tunel, fin_traslado_tunel, inicio_enfriamiento_tunel)
-- values ('CP-PRUEBA', '2026-11-24', 'DON CARLOS', 'Ca 3', 'LIZETH AURIS', 'JARRA 0.5 KG', 'MAGICA', '14+', 'CS ANTIGUA', 8, 'DCA-06',
--   '2026-11-24 07:30:33-05', '2026-11-24 07:42:02-05', '2026-11-24 08:03:21-05', '2026-11-24 08:07:57-05',
--   '2026-11-24 08:53:24-05', '2026-11-24 08:54:22-05', '2026-11-24 08:54:35-05',
--   '2026-11-24 08:55:20-05', '2026-11-24 08:57:26-05', '2026-11-24 08:57:42-05', '2026-11-24 08:59:33-05',
--   '2026-11-24 09:38:16-05', '2026-11-24 09:39:28-05', '2026-11-24 10:19:42-05', '2026-11-24 10:20:44-05',
--   '2026-11-24 10:22:56-05', '2026-11-24 10:23:26-05', '2026-11-24 10:46:20-05', '2026-11-24 10:58:24-05',
--   '2026-11-24 11:04:38-05', '2026-11-24 11:05:50-05', '2026-11-24 11:13:42-05', '2026-11-24 11:14:12-05',
--   '2026-11-24 11:15:36-05');
-- select codigo, semana, lote, cerrado,
--   round(t_cosecha, 2) cosecha, round(t_espera_jabero, 2) esp_jabero, round(t_jabero, 2) jabero, round(t_estadia_cs, 2) estadia_cs,
--   round(t_carga_moto, 2) carga_moto, round(t_espera_traslado, 2) esp_traslado, round(t_traslado_pdc, 2) traslado_pdc,
--   round(t_espera_descarga, 2) esp_descarga, round(t_descarga_armado, 2) descarga_armado,
--   round(t_espera_traslado_pesado, 2) esp_tr_pesado, round(t_traslado_pesado, 2) tr_pesado, round(t_espera_pesado, 2) esp_pesado,
--   round(t_pesado, 2) pesado, round(t_espera_traslado_gasif, 2) esp_tr_gasif, round(t_traslado_gasif, 2) tr_gasif,
--   round(t_espera_gasificado, 2) esp_gasif, round(t_gasificado, 2) gasificado,
--   round(t_espera_traslado_antecamara, 2) esp_tr_antec, round(t_traslado_antecamara, 2) tr_antec,
--   round(t_estadia_antecamara, 2) estadia_antec, round(t_traslado_tunel, 2) tr_tunel, round(t_espera_enfriamiento, 2) esp_enfr,
--   round(t_estadia_moto_cs, 2) estadia_moto_cs, round(t_ciclo_total, 2) ciclo, round(t_ciclo_horas, 4) horas,
--   round(t_cosecha + t_espera_jabero + t_jabero + t_estadia_cs + t_carga_moto + t_espera_traslado + t_traslado_pdc
--     + t_espera_descarga + t_descarga_armado + t_espera_traslado_pesado + t_traslado_pesado + t_espera_pesado + t_pesado
--     + t_espera_traslado_gasif + t_traslado_gasif + t_espera_gasificado + t_gasificado + t_espera_traslado_antecamara
--     + t_traslado_antecamara + t_estadia_antecamara + t_traslado_tunel + t_espera_enfriamiento, 2) suma_22
-- from public.ciclos_cp where codigo = 'CP-PRUEBA';
-- -- Filtro de claves por etapa (las RPC exigen sesión de admin/captura; estas dos funciones no):
-- select public.fn_ciclos_cp_datos('{"num_jabas":"8,5","observacion":"","placa":"X","inicio_pesado":"x"}', public.fn_ciclos_cp_claves('jabero'));
-- --   → {"num_jabas": "8.5", "observacion": null}  (placa e inicio_pesado no son de «jabero»)
-- select public.fn_ciclos_cp_claves('otra');   -- → null (etapa desconocida)
-- rollback;
