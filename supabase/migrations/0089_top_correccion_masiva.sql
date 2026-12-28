-- ============================================================================
-- 0089 · Estudio TOP · corrección masiva desde Excel (solo admin)
-- El admin descarga TODO el Estudio TOP en un Excel, corrige celdas y lo vuelve a
-- subir. El navegador envía solo las celdas cambiadas, con el valor que tenían al
-- descargar («antes») y el corregido («despues»).
--   · rpc_top_correccion_masiva(p_cambios, p_validar, p_archivo)
--       p_validar = true  → prueba todo y deja la base intacta.
--       p_validar = false → todo o nada: con un solo error no se guarda nada.
--   · Si en la base el dato ya no vale lo que valía al descargar → conflicto.
--   · Solo corrige filas existentes: no crea ni borra.
--   · Los campos no enviados no se tocan (las horas conservan sus milisegundos).
--   · Respuesta: filas y celdas = las que de verdad cambian (una celda que en la base
--     ya tiene el valor corregido no cuenta ni es error); errores = las primeras 200;
--     total_errores = cuántas hay en total.
--
-- Respaldo: top_correcciones_lote (una fila por carga) y top_correcciones_detalle (una por
-- fila corregida). «antes» y «despues» guardan todas las columnas que cambiaron, también las
-- que cambian solas (presentacion al cambiar el material, envases al dejar de ser Cosecha),
-- con el valor completo. No guardan los puntajes REBA: los recalcula el trigger.
--
-- Deshacer un lote (en el SQL Editor; cambiar 123 por el N° de lote). Ojo: también pisa lo que
-- se haya editado después en esos mismos campos.
--   begin;
--   update public.top_tiempos t set (actividad_id, inicio, fin, envases, nota) =
--     (select r.actividad_id, r.inicio, r.fin, r.envases, r.nota from jsonb_populate_record(t, d.antes) r)
--     from public.top_correcciones_detalle d
--    where d.lote_id = 123 and d.tabla = 'tiempos' and t.id = (d.clave->>'id')::bigint;
--   -- evaluaciones, cumplimiento y reba: igual, con sus columnas (evaluaciones incluye presentacion).
--   -- ergonomia y encuesta: las claves llevan prefijo («r:» respuestas, «d:» dolor):
--   update public.top_encuestas t set
--     acepto = coalesce((d.antes->>'acepto')::boolean, t.acepto),
--     respuestas = (t.respuestas - array(select substr(k, 3) from jsonb_object_keys(d.antes) k where k like 'r:%'))
--       || coalesce((select jsonb_object_agg(substr(key, 3), value) from jsonb_each(d.antes)
--                     where key like 'r:%' and value <> 'null'), '{}')
--     from public.top_correcciones_detalle d
--    where d.lote_id = 123 and d.tabla = 'encuesta' and t.evaluacion_id = (d.clave->>'evaluacion_id')::uuid;
--   -- ergonomia: la misma forma sobre top_ergonomia, para respuestas («r:») y otra vez para dolor («d:»).
--   commit;
--
-- Revertir:
--   drop function if exists public.rpc_top_correccion_masiva(jsonb, boolean, text);
--   drop function if exists public.fn_top_corr_leer(text, jsonb);
--   drop table if exists public.top_correcciones_detalle, public.top_correcciones_lote;  -- se pierde el respaldo
-- ============================================================================

create table if not exists public.top_correcciones_lote (
  id          bigint generated always as identity primary key,
  usuario_id  uuid references public.perfiles(id) on delete set null,
  usuario_txt text,
  archivo     text,
  filas       integer not null default 0,
  celdas      integer not null default 0,
  creado_en   timestamptz not null default now()
);

create table if not exists public.top_correcciones_detalle (
  id      bigint generated always as identity primary key,
  lote_id bigint not null references public.top_correcciones_lote(id) on delete cascade,
  tabla   text  not null,
  clave   jsonb not null,
  antes   jsonb not null,
  despues jsonb not null
);
create index if not exists top_correcciones_detalle_lote_idx on public.top_correcciones_detalle (lote_id);

alter table public.top_correcciones_lote    enable row level security;
alter table public.top_correcciones_detalle enable row level security;
revoke all on public.top_correcciones_lote, public.top_correcciones_detalle from public, anon, authenticated;
grant select on public.top_correcciones_lote, public.top_correcciones_detalle to authenticated;

drop policy if exists top_correcciones_lote_leer on public.top_correcciones_lote;
create policy top_correcciones_lote_leer on public.top_correcciones_lote
  for select to authenticated using ((select public.rol_actual()) = 'admin');
drop policy if exists top_correcciones_detalle_leer on public.top_correcciones_detalle;
create policy top_correcciones_detalle_leer on public.top_correcciones_detalle
  for select to authenticated using ((select public.rol_actual()) = 'admin');

-- Lee un valor y lo deja en una forma única para poder comparar (null, '' y [] → null).
-- Las horas quedan en hora de Lima y al segundo. No lanza errores: los devuelve en «error».
create or replace function public.fn_top_corr_leer(p_tipo text, p jsonb, out valor text, out error text)
language plpgsql stable set search_path = public as $$
declare v text;
begin
  if p is null or p in ('null', '""', '[]') then return; end if;

  if p_tipo in ('lista', 'conjunto') then           -- conjunto: el orden no importa (momentos del dolor)
    if jsonb_typeof(p) <> 'array' or exists (select 1 from jsonb_array_elements_text(p) e where e is null or e !~ '^\d$') then
      error := 'Debe ser una lista de números, por ejemplo 1, 3.'; return;
    end if;
    select jsonb_agg(e::int order by case when p_tipo = 'conjunto' then e::int end, pos)::text into valor
      from jsonb_array_elements_text(p) with ordinality x(e, pos);
    return;
  end if;

  if jsonb_typeof(p) in ('array', 'object') then error := 'El valor no tiene el formato esperado.'; return; end if;
  v := nullif(btrim(replace(p #>> '{}', E'\r\n', E'\n'), E' \t\r\n' || chr(160)), '');
  if v is null then return; end if;

  case p_tipo
    when 'fecha' then
      if v !~ '^\d{4}-\d{2}-\d{2}$' or not pg_input_is_valid(v, 'date') then
        error := 'La fecha no es válida.'; return;
      end if;
      valor := v;
    when 'hora' then                                 -- la zona es obligatoria: sin ella se correría 5 horas
      if v !~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)$'
         or not pg_input_is_valid(v, 'timestamptz') then
        error := 'La fecha y hora no es válida.'; return;
      end if;
      valor := to_char(v::timestamptz at time zone 'America/Lima', 'YYYY-MM-DD"T"HH24:MI:SS') || '-05:00';
    when 'num', 'int' then
      v := replace(v, ',', '.');
      if v !~ '^-?\d{1,9}(\.\d+)?$' then error := 'Debe ser un número.'; return; end if;
      if p_tipo = 'int' and v::numeric <> trunc(v::numeric) then error := 'Debe ser un número entero.'; return; end if;
      valor := trim_scale(round(v::numeric, 2))::text;
    when 'bool' then
      if lower(v) not in ('true', 'false') then error := 'Debe ser Sí o No.'; return; end if;
      valor := lower(v);
    else
      valor := v;
  end case;
end;
$$;
revoke all on function public.fn_top_corr_leer(text, jsonb) from public, anon, authenticated;

create or replace function public.rpc_top_correccion_masiva(p_cambios jsonb, p_validar boolean default true, p_archivo text default null)
returns jsonb
language plpgsql security definer
set search_path = public
set statement_timeout = '60s'
as $$
declare
  c_max constant int := 20000;
  -- Lista blanca: tabla → campo → [tipo, obligatorio, límites u opciones]
  c_campos constant jsonb := $j${
    "evaluaciones": {
      "fecha": ["fecha", true], "fundo": ["texto", false], "lote": ["mayus", false], "material": ["mayus", true],
      "variedad": ["mayus", false], "cosechador": ["texto", true], "dni": ["texto", false], "lider": ["texto", false],
      "labor": ["texto", true], "herramienta": ["texto", false], "observaciones": ["texto", false],
      "jornada_inicio": ["hora", false], "jornada_fin": ["hora", false], "anulada": ["bool", true]},
    "tiempos": {
      "actividad_id": ["int", true, [1, 32767]], "inicio": ["hora", true], "fin": ["hora", false],
      "envases": ["num", false, [0, 5000]], "nota": ["texto", false]},
    "cumplimiento": {
      "resultado": ["opcion", false, ["C", "NC", "NA"]], "observacion": ["texto", false], "practica_top": ["texto", false]},
    "reba": {
      "actividad_id": ["int", false, [1, 32767]], "momento": ["texto", false], "observacion": ["texto", false],
      "cuello": ["int", true, [1, 2]], "cuello_mod": ["bool", true], "tronco": ["int", true, [1, 4]], "tronco_mod": ["bool", true],
      "piernas": ["int", true, [1, 2]], "piernas_mod": ["int", true, [0, 2]], "carga": ["int", true, [0, 2]], "carga_brusca": ["bool", true],
      "brazo": ["int", true, [1, 4]], "brazo_elevado": ["bool", true], "brazo_apoyo": ["bool", true],
      "antebrazo": ["int", true, [1, 2]], "muneca": ["int", true, [1, 2]], "muneca_mod": ["bool", true], "agarre": ["int", true, [0, 3]],
      "act_estatica": ["bool", true], "act_repetitiva": ["bool", true], "act_inestable": ["bool", true]},
    "ergonomia": {},
    "encuesta": {
      "acepto": ["bool", true],
      "r:presentaciones": ["opcion", false, ["GRANEL", "JARRA", "AMBAS"]], "r:momento": ["opcion", false, ["ALMUERZO", "FIN", "OTRO"]],
      "r:momento_otro": ["texto", false], "r:p1": ["opcion", false, ["<1", "1-2", "3-5", ">5"]], "r:p2": ["texto", false],
      "r:p3": ["opcion", false, ["SI", "PARTE", "NO"]], "r:p3_que": ["texto", false],
      "r:p4": ["opcion", false, ["GRANEL", "JARRA", "IGUAL", "NA"]], "r:p5_granel": ["texto", false], "r:p5_jarra": ["texto", false],
      "r:p6": ["lista", false, [1, 2, 3, 4, 6, 7, 8]], "r:p6_otro": ["texto", false], "r:p7": ["texto", false],
      "r:p8": ["opcion", false, ["CAPACITACION", "COMPANERO", "CUENTA", "OTRA"]], "r:p9": ["texto", false], "r:p10": ["texto", false],
      "r:obs": ["texto", false]}
  }$j$;
  -- Columnas que calcula la base: no van al respaldo
  c_calculadas constant text[] := array['actualizado_en', 'duracion_seg', 'tabla_a', 'puntaje_a', 'tabla_b', 'puntaje_b',
                                        'puntaje_c', 'puntaje_final', 'nivel', 'riesgo'];
  v_validar boolean := coalesce(p_validar, true);
  v_lote bigint; v_filas int := 0; v_celdas int := 0;
  v_errores jsonb := '[]'; v_total int := 0; v_ini int;
  x record; f record; cfg jsonb; v_tipo text; v_tabla text; k jsonb; v_ref text;
  v_flat jsonb; v_flat2 jsonb; n jsonb; v_act text; v_ant text; v_des text; v_err text; v_msj text; v_nc int;
  v_antes jsonb; v_despues jsonb;
  ev public.top_evaluaciones; ti public.top_tiempos; cu public.top_cumplimiento;
  re public.top_reba; er public.top_ergonomia; en public.top_encuestas;
begin
  perform public.exigir_rol('admin');
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'array' or jsonb_array_length(p_cambios) = 0 then
    raise exception 'El archivo no trae ningún cambio.';
  end if;
  if jsonb_array_length(p_cambios) > c_max then
    raise exception 'Son demasiadas filas de una vez (%). El máximo es %: divide la corrección en varias cargas.', jsonb_array_length(p_cambios), c_max;
  end if;

  begin  -- subtransacción: todo o nada
    for x in
      select e, pos, count(*) over (partition by e->'t', e->'k') as veces
        from jsonb_array_elements(p_cambios) with ordinality q(e, pos) order by pos
    loop
      v_ini := v_total; v_msj := null; v_ref := null;
      begin  -- una fila con problemas no impide revisar las demás
        v_tabla := x.e->>'t'; k := x.e->'k'; n := '{}'; v_nc := 0; v_flat := null;
        v_ref := left(coalesce(nullif(x.e->>'ref', ''), 'Cambio ' || x.pos), 200);

        if v_tabla is null or not c_campos ? v_tabla then
          v_msj := 'Esta hoja no se puede corregir desde el Excel.';
        elsif x.veces > 1 then
          v_msj := 'Este registro está repetido en el Excel: deja una sola fila.';
        elsif coalesce(jsonb_typeof(x.e->'antes'), '') <> 'object' or coalesce(jsonb_typeof(x.e->'despues'), '') <> 'object' then
          v_msj := 'La fila no trae los valores a corregir.';
        elsif v_tabla in ('tiempos', 'reba') then
          if not coalesce(pg_input_is_valid(k->>'id', 'bigint'), false) then v_msj := 'La fila perdió su identificador: descarga el Excel otra vez.'; end if;
        elsif not coalesce(pg_input_is_valid(k->>case when v_tabla = 'evaluaciones' then 'id' else 'evaluacion_id' end, 'uuid'), false)
           or (v_tabla = 'cumplimiento' and not (coalesce(pg_input_is_valid(k->>'item_id', 'int4'), false)
                                             and coalesce(pg_input_is_valid(k->>'ronda', 'int2'), false))) then
          v_msj := 'La fila perdió su identificador: descarga el Excel otra vez.';
        end if;

        -- 1. Bloquear la fila y aplanarla: campo → valor real
        if v_msj is null then
          case v_tabla
            when 'evaluaciones' then
              select * into ev from public.top_evaluaciones where id = (k->>'id')::uuid for update;
              if found then v_flat := to_jsonb(ev); end if;
            when 'tiempos' then
              select * into ti from public.top_tiempos where id = (k->>'id')::bigint for update;
              if found then v_flat := to_jsonb(ti); end if;
            when 'cumplimiento' then
              select * into cu from public.top_cumplimiento
               where evaluacion_id = (k->>'evaluacion_id')::uuid and item_id = (k->>'item_id')::int and ronda = (k->>'ronda')::smallint for update;
              if found then v_flat := to_jsonb(cu); end if;
            when 'reba' then
              select * into re from public.top_reba where id = (k->>'id')::bigint for update;
              if found then v_flat := to_jsonb(re); end if;
            when 'ergonomia' then
              select * into er from public.top_ergonomia where evaluacion_id = (k->>'evaluacion_id')::uuid for update;
              if found then
                select coalesce(jsonb_object_agg(c, v), '{}') into v_flat from (
                  select 'r:' || key c, value v from jsonb_each(er.respuestas) union all select 'd:' || key, value from jsonb_each(er.dolor)) q;
              end if;
            when 'encuesta' then
              select * into en from public.top_encuestas where evaluacion_id = (k->>'evaluacion_id')::uuid for update;
              if found then
                select coalesce(jsonb_object_agg('r:' || key, value), '{}') || jsonb_build_object('acepto', en.acepto) into v_flat from jsonb_each(en.respuestas);
              end if;
          end case;
          if v_flat is null then v_msj := 'Este registro ya no existe en el sistema.'; end if;
        end if;

        if v_msj is not null then
          v_total := v_total + 1;
          if v_total <= 200 then v_errores := v_errores || jsonb_build_object('ref', v_ref, 'campo', null, 'tipo', 'error', 'mensaje', v_msj); end if;
          continue;
        end if;

        -- 2. Campo por campo: permitido, sin conflicto y con un valor válido
        for f in select key as campo, (x.e->'despues') ? key as cambia from jsonb_each((x.e->'antes') || (x.e->'despues')) loop
          v_err := null;
          cfg := c_campos->v_tabla->f.campo;
          if v_tabla = 'ergonomia' then
            cfg := case when f.campo ~ '^r:(1\.[1-7]|2\.([1-9]|1[0-3])|3\.[1-5]|8\.[1-4]|8\.5\.[1-4])$' then '["opcion", false, ["SI", "NO", "NS"]]'
                        when f.campo ~ '^d:2\.([1-9]|1[0-3])$' then '["conjunto", false, [1, 2, 3, 4, 5]]' end::jsonb;
          end if;
          if cfg is null then
            v_err := 'Este dato no se puede corregir desde el Excel.';
          elsif not (x.e->'antes') ? f.campo then
            v_err := 'Falta el valor original de este dato: descarga el Excel otra vez.';
          else
            v_tipo := cfg->>0;
            select valor, error into v_act, v_msj from public.fn_top_corr_leer(v_tipo, v_flat->f.campo);
            if v_msj is not null then v_act := v_flat->>f.campo; v_msj := null; end if;
            select valor, error into v_ant, v_err from public.fn_top_corr_leer(v_tipo, x.e->'antes'->f.campo);
            if v_err is not null then v_ant := x.e->'antes'->>f.campo; v_err := null; end if;
            v_des := v_ant;
            if f.cambia then
              select valor, error into v_des, v_err from public.fn_top_corr_leer(v_tipo, x.e->'despues'->f.campo);
              if v_tipo = 'mayus' then v_des := upper(v_des); end if;
            end if;

            if v_err is null and f.cambia and v_des is not distinct from v_act then
              continue;  -- ya vale lo corregido
            elsif v_act is distinct from v_ant then
              v_total := v_total + 1;
              if v_total <= 200 then
                v_errores := v_errores || jsonb_build_object('ref', v_ref, 'campo', f.campo, 'tipo', 'conflicto',
                  'mensaje', 'Este dato cambió en el sistema después de descargar el Excel. Descarga el archivo otra vez y repite la corrección.',
                  'actual', case when v_act is null then null when v_tipo in ('hora', 'fecha') then to_jsonb(v_act) else v_flat->f.campo end);
              end if;
              continue;
            elsif not f.cambia then
              continue;
            end if;

            if v_err is not null then null;
            elsif v_des is null then
              if (cfg->>1)::boolean then v_err := 'Este dato es obligatorio: no puede quedar vacío.'; end if;
            elsif v_tipo in ('int', 'num') then
              if v_des::numeric < (cfg->2->>0)::numeric or v_des::numeric > (cfg->2->>1)::numeric then
                v_err := case when f.campo = 'actividad_id' then 'Esa etapa no existe.'
                              else format('Debe estar entre %s y %s.', cfg->2->>0, cfg->2->>1) end;
              elsif f.campo = 'actividad_id' then
                if not exists (select 1 from public.top_actividades where id = v_des::smallint) then v_err := 'Esa etapa no existe.';
                elsif v_tabla = 'tiempos' and v_des in ('3', '11') then
                  v_err := 'Inicio y Fin de jornada no se registran como etapa: se corrigen en la hora de jornada de la evaluación.';
                end if;
              end if;
            elsif v_tipo = 'opcion' then
              if not (cfg->2) ? v_des then
                v_err := 'Valor no válido. Opciones: ' || (select string_agg(o, ', ') from jsonb_array_elements_text(cfg->2) o) || '.';
              end if;
            elsif v_tipo in ('lista', 'conjunto') then
              if not v_des::jsonb <@ (cfg->2) then
                v_err := 'Solo se aceptan estos números: ' || (select string_agg(o, ', ') from jsonb_array_elements_text(cfg->2) o) || '.';
              elsif (select count(*) <> count(distinct o) from jsonb_array_elements(v_des::jsonb) o) then
                v_err := 'Hay números repetidos.';
              elsif v_tipo = 'lista' and jsonb_array_length(v_des::jsonb) > 3 then
                v_err := 'Se eligen como máximo 3.';
              end if;
            end if;
          end if;

          if v_err is not null then
            v_total := v_total + 1;
            if v_total <= 200 then
              v_errores := v_errores || jsonb_build_object('ref', v_ref, 'campo', f.campo, 'tipo', 'error', 'mensaje', v_err);
            end if;
          else
            n := n || jsonb_build_object(f.campo, v_des); v_nc := v_nc + 1;
          end if;
        end loop;
        if v_total > v_ini or v_nc = 0 then continue; end if;

        -- 3. Reglas entre campos y guardado
        v_err := null; v_msj := null;  -- v_err: campo con el problema; v_msj: mensaje
        case v_tabla
          when 'evaluaciones' then
            ev := jsonb_populate_record(ev, n);
            -- mismo segundo que un inicio con milisegundos: cuenta como igual, no como anterior
            if n ? 'jornada_fin' and date_trunc('second', ev.jornada_inicio) = ev.jornada_fin then ev.jornada_fin := ev.jornada_inicio; end if;
            if ev.jornada_fin < ev.jornada_inicio then
              v_err := case when n ? 'jornada_fin' then 'jornada_fin' else 'jornada_inicio' end;
              v_msj := 'El fin de jornada no puede ser antes del inicio.';
            else
              if n ? 'material' then ev.presentacion := public.fn_top_familia(ev.material); end if;
              update public.top_evaluaciones set fecha = ev.fecha, fundo = ev.fundo, lote = ev.lote, material = ev.material,
                presentacion = ev.presentacion, variedad = ev.variedad, cosechador = ev.cosechador, dni = ev.dni, lider = ev.lider,
                labor = ev.labor, herramienta = ev.herramienta, observaciones = ev.observaciones, jornada_inicio = ev.jornada_inicio,
                jornada_fin = ev.jornada_fin, anulada = ev.anulada, actualizado_en = now()
              where id = ev.id returning * into ev;
              v_flat2 := to_jsonb(ev);
            end if;
          when 'tiempos' then
            ti := jsonb_populate_record(ti, n);
            if n ? 'fin' and date_trunc('second', ti.inicio) = ti.fin then ti.fin := ti.inicio; end if;
            if ti.fin < ti.inicio then
              v_err := case when n ? 'fin' then 'fin' else 'inicio' end;
              v_msj := 'El fin no puede ser antes del inicio.';
            elsif ti.actividad_id <> 4 and n->>'envases' is not null then
              v_err := 'envases'; v_msj := 'Los envases solo se registran en la etapa Cosecha.';
            elsif ti.actividad_id = 4 and ti.fin is not null and ti.envases is null and n ?| array['actividad_id', 'envases', 'fin'] then
              v_err := 'envases'; v_msj := 'Indica la cantidad de envases (bandejas o jarras) de la cosecha.';
            else
              if ti.actividad_id <> 4 then ti.envases := null; end if;
              update public.top_tiempos set actividad_id = ti.actividad_id, inicio = ti.inicio, fin = ti.fin, envases = ti.envases, nota = ti.nota
              where id = ti.id returning * into ti;
              v_flat2 := to_jsonb(ti);
            end if;
          when 'cumplimiento' then
            cu := jsonb_populate_record(cu, n);
            update public.top_cumplimiento set resultado = cu.resultado, observacion = cu.observacion, practica_top = cu.practica_top, actualizado_en = now()
            where evaluacion_id = cu.evaluacion_id and item_id = cu.item_id and ronda = cu.ronda returning * into cu;
            v_flat2 := to_jsonb(cu);
          when 'reba' then  -- el puntaje lo recalcula trg_top_reba_calcular
            re := jsonb_populate_record(re, n);
            update public.top_reba set actividad_id = re.actividad_id, momento = re.momento, observacion = re.observacion,
              cuello = re.cuello, cuello_mod = re.cuello_mod, tronco = re.tronco, tronco_mod = re.tronco_mod,
              piernas = re.piernas, piernas_mod = re.piernas_mod, carga = re.carga, carga_brusca = re.carga_brusca,
              brazo = re.brazo, brazo_elevado = re.brazo_elevado, brazo_apoyo = re.brazo_apoyo, antebrazo = re.antebrazo,
              muneca = re.muneca, muneca_mod = re.muneca_mod, agarre = re.agarre,
              act_estatica = re.act_estatica, act_repetitiva = re.act_repetitiva, act_inestable = re.act_inestable
            where id = re.id returning * into re;
            v_flat2 := to_jsonb(re);
          when 'ergonomia' then
            for f in select left(key, 1) as parte, substr(key, 3) as clave, value from jsonb_each_text(n) loop
              if f.parte = 'r' then
                er.respuestas := (er.respuestas - f.clave) || case when f.value is null then '{}' else jsonb_build_object(f.clave, f.value) end;
              else
                er.dolor := (er.dolor - f.clave) || case when f.value is null then '{}' else jsonb_build_object(f.clave, f.value::jsonb) end;
              end if;
            end loop;
            update public.top_ergonomia set respuestas = er.respuestas, dolor = er.dolor, actualizado_en = now()
            where evaluacion_id = er.evaluacion_id returning * into er;
            select coalesce(jsonb_object_agg(c, v), '{}') into v_flat2 from (
              select 'r:' || key c, value v from jsonb_each(er.respuestas) union all select 'd:' || key, value from jsonb_each(er.dolor)) q;
          when 'encuesta' then
            en.acepto := coalesce((n->>'acepto')::boolean, en.acepto);
            for f in select substr(key, 3) as clave, value from jsonb_each_text(n) where key like 'r:%' loop
              en.respuestas := (en.respuestas - f.clave) || case when f.value is null then '{}'
                else jsonb_build_object(f.clave, case when f.clave = 'p6' then f.value::jsonb else to_jsonb(f.value) end) end;
            end loop;
            update public.top_encuestas set acepto = en.acepto, respuestas = en.respuestas, actualizado_en = now()
            where evaluacion_id = en.evaluacion_id returning * into en;
            select coalesce(jsonb_object_agg('r:' || key, value), '{}') || jsonb_build_object('acepto', en.acepto) into v_flat2 from jsonb_each(en.respuestas);
        end case;

        if v_err is not null then
          v_total := v_total + 1;
          if v_total <= 200 then v_errores := v_errores || jsonb_build_object('ref', v_ref, 'campo', v_err, 'tipo', 'error', 'mensaje', v_msj); end if;
          continue;
        end if;

        -- 4. Respaldo con el valor real previo
        if not v_validar and v_total = 0 then
          if v_lote is null then
            insert into public.top_correcciones_lote (usuario_id, usuario_txt, archivo)
            values (auth.uid(), (select nombre from public.perfiles where id = auth.uid()), left(nullif(trim(p_archivo), ''), 300))
            returning id into v_lote;
          end if;
          select jsonb_object_agg(key, a.value), jsonb_object_agg(key, d.value) into v_antes, v_despues
            from jsonb_each(v_flat) a full join jsonb_each(v_flat2) d using (key)
           where a.value is distinct from d.value and key <> all (c_calculadas);
          insert into public.top_correcciones_detalle (lote_id, tabla, clave, antes, despues) values (v_lote, v_tabla, k, v_antes, v_despues);
        end if;
        v_filas := v_filas + 1; v_celdas := v_celdas + v_nc;

      exception
        when others then
          v_msj := case
            when sqlstate = '23505' then 'Ya existe otra evaluación activa de ese cosechador en esa fecha.'
            when sqlstate = '23514' then 'Un valor de la fila está fuera de lo permitido.'
            when sqlstate = '23503' then 'La fila apunta a un registro que no existe.'
            when sqlstate = '23502' then 'Falta un dato obligatorio en la fila.'
            when sqlstate in ('22P02', '22007', '22008', '22003') then 'Un número o una fecha de la fila no es válido.'
            when sqlstate = 'P0001' then sqlerrm  -- avisos propios de la app (accesos, horarios)
            else 'No se pudo corregir esta fila (código ' || sqlstate || ').' end;
          v_total := v_total + 1;
          if v_total <= 200 then
            v_errores := v_errores || jsonb_build_object('ref', v_ref, 'campo', null, 'tipo', 'error', 'mensaje', v_msj);
          end if;
      end;
    end loop;

    if v_validar or v_total > 0 then
      raise exception using errcode = 'ZT089', message = 'deshacer';
    end if;
    if v_lote is not null then
      update public.top_correcciones_lote set filas = v_filas, celdas = v_celdas where id = v_lote;
      insert into public.bitacora(usuario_id, modulo, accion, detalle)
        values (auth.uid(), 'ESTUDIO_TOP', 'Corrección masiva',
                'Lote ' || v_lote || ' · ' || v_filas || ' filas · ' || v_celdas || ' celdas' || coalesce(' · ' || left(nullif(trim(p_archivo), ''), 300), ''));
    end if;
  exception when sqlstate 'ZT089' then
    v_lote := null;  -- la base queda como estaba; los errores juntados se conservan
  end;

  return jsonb_build_object('ok', v_total = 0, 'aplicado', not v_validar and v_total = 0, 'filas', v_filas, 'celdas', v_celdas,
                            'lote', v_lote, 'errores', v_errores, 'total_errores', v_total);
end;
$$;

revoke all on function public.rpc_top_correccion_masiva(jsonb, boolean, text) from public, anon;
grant execute on function public.rpc_top_correccion_masiva(jsonb, boolean, text) to authenticated;
