-- 0078 · Auditoría 5S: planta de una lista fija y conteo independiente por planta
--
--   · La planta ya no se escribe: solo Planta Don Carlos, Planta Los Molinos o
--     Planta Casa Chica (más «Fundo Santa Rosa», caso único de Servicios Generales).
--     fn_s5_planta_norm() convierte lo escrito antes («Casa Chica» → «Planta Casa Chica»).
--   · N° de auditoría por cultivo + área + PLANTA + campaña: la 1.ª auditoría de un área
--     en otra planta vuelve a ser la N° 1.
--   · s5_observaciones.planta: las observaciones de una planta no aparecen como
--     pendientes en otra (aunque compartan cultivo, área y zona) y su N° se cuenta
--     por zona + planta. Si se cambia la planta de una auditoría, sus observaciones la siguen.
--   · Gantt: «Uva PDC» y «Uva PLM» quedan amarrados a su planta.

-- ================================================================ normalizador
create or replace function public.fn_s5_planta_norm(t text)
returns text language sql immutable as $$
  select case
    when nullif(btrim(t), '') is null then null
    when lower(t) ~ 'don\s*carlos|\mpdc\M' then 'Planta Don Carlos'
    when lower(t) ~ 'molinos|\mplm\M' then 'Planta Los Molinos'
    when lower(t) ~ 'casa\s*chica|\mpcc\M' then 'Planta Casa Chica'
    when lower(t) ~ 'santa\s*rosa' then 'Fundo Santa Rosa'
  end;
$$;

create or replace function public.fn_s5_planta_valida(t text)
returns text language plpgsql immutable as $$
declare v text := public.fn_s5_planta_norm(t);
begin
  if v is null then
    raise exception 'Planta inválida «%». Elige Planta Don Carlos, Planta Los Molinos o Planta Casa Chica.', coalesce(t, '');
  end if;
  return v;
end;
$$;

-- ================================================================ datos anteriores
update public.s5_auditorias set planta = public.fn_s5_planta_norm(planta)
 where public.fn_s5_planta_norm(planta) is not null and planta is distinct from public.fn_s5_planta_norm(planta);
update public.s5_cultivos set planta = public.fn_s5_planta_norm(planta)
 where public.fn_s5_planta_norm(planta) is not null and planta is distinct from public.fn_s5_planta_norm(planta);
update public.s5_jefes_area set planta = public.fn_s5_planta_norm(planta)
 where public.fn_s5_planta_norm(planta) is not null and planta is distinct from public.fn_s5_planta_norm(planta);
update public.s5_gantt_grupos set planta = public.fn_s5_planta_norm(planta)
 where public.fn_s5_planta_norm(planta) is not null and planta is distinct from public.fn_s5_planta_norm(planta);
update public.s5_gantt_grupos set planta = 'Planta Don Carlos' where planta is null and nombre ~* '\mPDC\M';
update public.s5_gantt_grupos set planta = 'Planta Los Molinos' where planta is null and nombre ~* '\mPLM\M';

-- ================================================================ planta en cada observación
alter table public.s5_observaciones add column if not exists planta text;

update public.s5_observaciones o set planta = a.planta
  from public.s5_auditorias a where a.id = o.auditoria_id and o.planta is distinct from a.planta;

-- Las registradas sin auditoría: la planta de la auditoría más cercana de su cultivo y área.
update public.s5_observaciones o set planta = coalesce(
    (select a.planta from public.s5_auditorias a
      where a.cultivo_id = o.cultivo_id and a.area_id = o.area_id and a.estado <> 'anulada'
      order by abs(a.fecha - o.fecha_registro), a.fecha desc limit 1),
    (select a.planta from public.s5_auditorias a
      where a.cultivo_id = o.cultivo_id and a.estado <> 'anulada'
      order by abs(a.fecha - o.fecha_registro), a.fecha desc limit 1),
    (select public.fn_s5_planta_norm(c.planta) from public.s5_cultivos c where c.id = o.cultivo_id))
 where o.auditoria_id is null and o.planta is null;

alter table public.s5_observaciones alter column planta set not null;
create index if not exists s5_observaciones_zona_planta_idx on public.s5_observaciones (zona_id, planta);

-- ================================================================ triggers
create or replace function public.fn_s5_auditoria_antes()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.codigo is null then
    new.codigo := 'A5S-' || lpad(nextval('public.s5_auditorias_codigo_seq')::text, 5, '0');
  end if;
  new.planta := public.fn_s5_planta_valida(new.planta);
  new.semana := extract(week from new.fecha)::int;
  new.actualizado_en := now();
  return new;
end;
$$;

create or replace function public.fn_s5_auditoria_planta_obs()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  update public.s5_observaciones set planta = new.planta where auditoria_id = new.id and planta is distinct from new.planta;
  return null;
end;
$$;
drop trigger if exists trg_s5_auditoria_planta_obs on public.s5_auditorias;
create trigger trg_s5_auditoria_planta_obs after update of planta on public.s5_auditorias
  for each row when (old.planta is distinct from new.planta) execute function public.fn_s5_auditoria_planta_obs();

create or replace function public.fn_s5_obs_normalizar()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare z public.s5_zonas; v_planta text;
begin
  select * into z from public.s5_zonas where id = new.zona_id;
  if z.id is null then raise exception 'La zona de la observación no existe.'; end if;
  new.area_id := z.area_id;
  new.cultivo_id := z.cultivo_id;

  -- planta: la de su auditoría; sin auditoría, la indicada o la del cultivo
  if new.auditoria_id is not null then
    select planta into v_planta from public.s5_auditorias where id = new.auditoria_id;
  end if;
  v_planta := coalesce(v_planta, public.fn_s5_planta_norm(new.planta),
                       (select public.fn_s5_planta_norm(c.planta) from public.s5_cultivos c where c.id = z.cultivo_id));
  new.planta := public.fn_s5_planta_valida(v_planta);

  if coalesce(array_length(new.fotos_antes, 1), 0) = 0 and coalesce(new.foto_antes, '') <> ''
     and (tg_op = 'INSERT' or new.foto_antes is distinct from old.foto_antes) then
    new.fotos_antes := array[new.foto_antes];
  end if;
  new.foto_antes := new.fotos_antes[1];

  if coalesce(array_length(new.fotos_despues, 1), 0) = 0 and coalesce(new.foto_despues, '') <> ''
     and (tg_op = 'INSERT' or new.foto_despues is distinct from old.foto_despues) then
    new.fotos_despues := array[new.foto_despues];
  end if;
  new.foto_despues := new.fotos_despues[1];

  if new.estado not in ('Cerrado', 'Cancelado') then new.fecha_cierre := null; end if;
  return new;
end;
$$;

-- planta opcional (cultivos, jefes, gantt): si se escribe, debe ser de la lista
create or replace function public.fn_s5_planta_opcional()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  new.planta := case when nullif(btrim(new.planta), '') is null then null else public.fn_s5_planta_valida(new.planta) end;
  return new;
end;
$$;
drop trigger if exists trg_s5_planta_opcional on public.s5_cultivos;
create trigger trg_s5_planta_opcional before insert or update of planta on public.s5_cultivos
  for each row execute function public.fn_s5_planta_opcional();
drop trigger if exists trg_s5_planta_opcional on public.s5_jefes_area;
create trigger trg_s5_planta_opcional before insert or update of planta on public.s5_jefes_area
  for each row execute function public.fn_s5_planta_opcional();
drop trigger if exists trg_s5_planta_opcional on public.s5_gantt_grupos;
create trigger trg_s5_planta_opcional before insert or update of planta on public.s5_gantt_grupos
  for each row execute function public.fn_s5_planta_opcional();

-- ================================================================ N° de auditoría por planta
drop index if exists public.s5_auditorias_numero_uidx;
create unique index s5_auditorias_numero_uidx on public.s5_auditorias (cultivo_id, area_id, planta, campana, numero_auditoria)
  where estado <> 'anulada';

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
  if not exists (select 1 from public.s5_zonas where cultivo_id = v_cul.id and area_id = v_area.id and activo) then
    raise exception 'El área % no tiene zonas activas para %. Agrégalas antes de iniciar.', v_area.nombre, v_cul.nombre;
  end if;

  v_tipo := coalesce(nullif(p->>'tipo', ''), 'Inopinada');
  if v_tipo not in ('Opinada', 'Inopinada') then raise exception 'Tipo de auditoría inválido: %.', v_tipo; end if;

  v_fecha := coalesce(nullif(p->>'fecha', '')::date, public.fn_hoy_lima());
  if v_fecha > public.fn_hoy_lima() then raise exception 'La fecha de la auditoría no puede estar en el futuro.'; end if;

  v_campana := coalesce(nullif(btrim(p->>'campana'), ''), nullif(btrim(v_cul.campana), ''));
  if v_campana is null then raise exception 'Falta la campaña de %.', v_cul.nombre; end if;
  if nullif(btrim(p->>'planta'), '') is null then raise exception 'Elige la planta.'; end if;
  v_planta := public.fn_s5_planta_valida(p->>'planta');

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

-- ================================================================ observaciones: N° por zona + planta
create or replace function public.rpc_s5_guardar_observacion(p jsonb)
returns public.s5_observaciones language plpgsql security definer set search_path to 'public' as $$
declare
  o public.s5_observaciones; a public.s5_auditorias; z public.s5_zonas;
  v_id uuid; v_num integer; v_estado text; v_sref smallint; v_fecha date; v_planta text;
  v_antes text[]; v_despues text[]; v_quitadas text[];
begin
  perform public.exigir_rol('admin', 'captura');
  if coalesce(p->>'id', '') !~ '^[0-9a-fA-F-]{36}$' then raise exception 'Falta el identificador de la observación.'; end if;
  v_id := (p->>'id')::uuid;
  if coalesce(btrim(p->>'descripcion'), '') = '' then raise exception 'Describe la observación.'; end if;
  v_sref := case when coalesce(p->>'s_referencia', '') ~ '^[1-5]$' then (p->>'s_referencia')::smallint end;
  v_antes := public.fn_s5_fotos(p->'fotos_antes', p->>'foto_antes', 6);
  v_despues := public.fn_s5_fotos(p->'fotos_despues', p->>'foto_despues', 6);

  if coalesce(p->>'auditoria_id', '') ~ '^[0-9a-fA-F-]{36}$' then
    select * into a from public.s5_auditorias where id = (p->>'auditoria_id')::uuid;
    if a.id is null or a.estado = 'anulada' then raise exception 'La auditoría no existe o está anulada.'; end if;
  end if;

  select * into o from public.s5_observaciones where id = v_id for update;
  if o.id is not null then
    if public.rol_actual() is distinct from 'admin' and public.fn_hoy_lima() > o.fecha_registro + public.fn_s5_dias_correccion() then
      raise exception 'La observación N° % ya no se puede editar (plazo vencido). Registra un seguimiento.', o.numero;
    end if;
    if a.id is not null and o.auditoria_id is not null and a.id <> o.auditoria_id then
      raise exception 'La observación N° % ya pertenece a otra auditoría.', o.numero;
    end if;
    if a.id is not null and o.auditoria_id is null and a.planta <> o.planta then
      raise exception 'La observación N° % es de %, no de %.', o.numero, o.planta, a.planta;
    end if;
    if coalesce(jsonb_typeof(p->'fotos_antes'), '') <> 'array' and cardinality(v_antes) = 0 then v_antes := o.fotos_antes; end if;
    if coalesce(jsonb_typeof(p->'fotos_despues'), '') <> 'array' and cardinality(v_despues) = 0 then v_despues := o.fotos_despues; end if;
    select coalesce(array_agg(f), '{}') into v_quitadas
      from unnest(o.fotos_antes || o.fotos_despues) f
     where not (f = any (v_antes || v_despues)) and not (f = any (o.fotos_quitadas));
    update public.s5_observaciones set
      descripcion = btrim(p->>'descripcion'),
      accion_correctiva = nullif(btrim(p->>'accion_correctiva'), ''),
      s_referencia = v_sref,
      auditoria_id = coalesce(auditoria_id, a.id),
      fotos_antes = v_antes,
      fotos_despues = v_despues,
      fotos_quitadas = fotos_quitadas || v_quitadas,
      actualizado_por = auth.uid(), actualizado_en = now()
    where id = v_id returning * into o;
    insert into public.bitacora(usuario_id, modulo, accion, detalle)
      values (auth.uid(), 'AUDITORIA_5S', 'Observación editada', 'N° ' || o.numero || ' · zona ' || o.zona_id ||
              case when cardinality(v_quitadas) > 0 then ' · ' || cardinality(v_quitadas) || ' foto(s) eliminada(s)' else '' end);
    return o;
  end if;

  select * into z from public.s5_zonas where id = case when coalesce(p->>'zona_id', '') ~ '^[0-9]+$' then (p->>'zona_id')::integer end;
  if z.id is null then raise exception 'Elige la zona de la observación.'; end if;
  if not z.activo then raise exception 'La zona % está desactivada.', z.nombre; end if;
  if a.id is not null and (z.area_id <> a.area_id or z.cultivo_id <> a.cultivo_id) then
    raise exception 'La zona no pertenece al área y cultivo de esta auditoría.';
  end if;
  if cardinality(v_antes) = 0 then raise exception 'Toma la foto «Antes» de la observación.'; end if;
  v_estado := coalesce(nullif(p->>'estado', ''), 'Pendiente');
  if v_estado not in ('Pendiente', 'Recomendación') then
    raise exception 'Una observación nueva empieza como Pendiente o Recomendación.';
  end if;
  v_fecha := coalesce(a.fecha, public.fn_hoy_lima());
  if a.id is not null then
    v_planta := a.planta;
  elsif nullif(btrim(p->>'planta'), '') is not null then
    v_planta := public.fn_s5_planta_valida(p->>'planta');
  else
    raise exception 'Elige la planta de la observación.';
  end if;

  perform pg_advisory_xact_lock(hashtext('s5_observaciones_zona'), z.id);
  select coalesce(max(o2.numero), 0) + 1 into v_num
  from public.s5_observaciones o2
  left join public.s5_auditorias a2 on a2.id = o2.auditoria_id
  where o2.zona_id = z.id and o2.planta = v_planta and coalesce(a2.estado, 'suelta') <> 'anulada';

  insert into public.s5_observaciones (id, auditoria_id, zona_id, planta, numero, fecha_registro, semana, s_referencia,
    descripcion, accion_correctiva, estado, fotos_antes, fotos_despues, auditor, creado_por, actualizado_por)
  values (v_id, a.id, z.id, v_planta, v_num, v_fecha, public.weeknum_excel_sistema1(v_fecha), v_sref,
    btrim(p->>'descripcion'), nullif(btrim(p->>'accion_correctiva'), ''), v_estado, v_antes, v_despues,
    public.fn_s5_mi_nombre(), auth.uid(), auth.uid())
  returning * into o;

  insert into public.s5_seguimientos (observacion_id, estado_anterior, estado_nuevo, nota, foto, fotos, usuario_id, usuario_nombre)
    values (o.id, null, o.estado, 'Registro inicial', o.foto_antes, o.fotos_antes, auth.uid(), o.auditor);
  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'AUDITORIA_5S', 'Observación registrada',
            coalesce(a.codigo || ' · ', '') || v_planta || ' · ' || z.numero || '. ' || z.nombre || ' · N° ' || v_num);
  return o;
end;
$$;

create or replace function public.rpc_s5_importar_obs_pasada(p jsonb)
returns public.s5_observaciones language plpgsql security definer set search_path to 'public' as $$
declare
  o public.s5_observaciones; z public.s5_zonas;
  v_id uuid; v_num integer; v_estado text; v_fecha date; v_cierre date; v_desc text; v_dup integer; v_planta text;
  v_antes text[]; v_despues text[];
begin
  perform public.exigir_rol('admin', 'captura');
  if coalesce(p->>'id', '') !~ '^[0-9a-fA-F-]{36}$' then raise exception 'Falta el identificador de la observación.'; end if;
  v_id := (p->>'id')::uuid;
  if exists (select 1 from public.s5_observaciones where id = v_id) then raise exception 'La observación ya fue registrada.'; end if;
  v_desc := btrim(coalesce(p->>'descripcion', ''));
  if v_desc = '' then raise exception 'Falta el texto de la observación.'; end if;

  select * into z from public.s5_zonas where id = case when coalesce(p->>'zona_id', '') ~ '^[0-9]+$' then (p->>'zona_id')::integer end;
  if z.id is null then raise exception 'La zona no existe.'; end if;
  if not z.activo then raise exception 'La zona % está desactivada.', z.nombre; end if;
  if nullif(btrim(p->>'planta'), '') is null then raise exception 'Falta la planta de la observación.'; end if;
  v_planta := public.fn_s5_planta_valida(p->>'planta');

  if coalesce(p->>'fecha_registro', '') !~ '^\d{4}-\d{2}-\d{2}' then raise exception 'Falta la fecha de registro.'; end if;
  v_fecha := (p->>'fecha_registro')::date;
  if v_fecha > public.fn_hoy_lima() then raise exception 'La fecha de registro % está en el futuro.', to_char(v_fecha, 'DD/MM/YYYY'); end if;

  v_estado := coalesce(nullif(btrim(p->>'estado'), ''), 'Pendiente');
  if v_estado not in ('Pendiente', 'En ejecución', 'Cerrado', 'Cancelado', 'Stand By', 'Recomendación') then
    raise exception 'Estado inválido: %.', v_estado;
  end if;
  v_cierre := case when coalesce(p->>'fecha_cierre', '') ~ '^\d{4}-\d{2}-\d{2}' then (p->>'fecha_cierre')::date end;
  if v_estado = 'Pendiente' then v_cierre := null; end if;
  v_antes := public.fn_s5_fotos(p->'fotos_antes', null, 6);
  v_despues := public.fn_s5_fotos(p->'fotos_despues', null, 6);

  perform pg_advisory_xact_lock(hashtext('s5_observaciones_zona'), z.id);
  select o2.numero into v_dup
  from public.s5_observaciones o2
  left join public.s5_auditorias a2 on a2.id = o2.auditoria_id
  where o2.zona_id = z.id and o2.planta = v_planta and coalesce(a2.estado, 'suelta') <> 'anulada'
    and lower(regexp_replace(o2.descripcion, '\s+', ' ', 'g')) = lower(regexp_replace(v_desc, '\s+', ' ', 'g'))
  limit 1;
  if v_dup is not null then raise exception 'La zona % ya tiene esta observación en % (N° %).', z.nombre, v_planta, v_dup; end if;

  v_num := case when coalesce(p->>'numero', '') ~ '^[0-9]+$' and (p->>'numero')::integer > 0 then (p->>'numero')::integer end;
  if v_num is null or exists (
    select 1 from public.s5_observaciones o2 left join public.s5_auditorias a2 on a2.id = o2.auditoria_id
    where o2.zona_id = z.id and o2.planta = v_planta and o2.numero = v_num and coalesce(a2.estado, 'suelta') <> 'anulada'
  ) then
    select coalesce(max(o2.numero), 0) + 1 into v_num
    from public.s5_observaciones o2
    left join public.s5_auditorias a2 on a2.id = o2.auditoria_id
    where o2.zona_id = z.id and o2.planta = v_planta and coalesce(a2.estado, 'suelta') <> 'anulada';
  end if;

  insert into public.s5_observaciones (id, auditoria_id, zona_id, planta, numero, fecha_registro, semana, descripcion, accion_correctiva,
    estado, fecha_cierre, fotos_antes, fotos_despues, importada, auditor, creado_por, actualizado_por)
  values (v_id, null, z.id, v_planta, v_num, v_fecha, public.weeknum_excel_sistema1(v_fecha), v_desc, nullif(btrim(p->>'accion_correctiva'), ''),
    v_estado, v_cierre, v_antes, v_despues, true, public.fn_s5_mi_nombre(), auth.uid(), auth.uid())
  returning * into o;

  insert into public.s5_seguimientos (observacion_id, estado_anterior, estado_nuevo, nota, foto, fotos, usuario_id, usuario_nombre)
    values (o.id, null, o.estado, 'Registro inicial', o.foto_antes, o.fotos_antes, auth.uid(), o.auditor);

  insert into public.bitacora(usuario_id, modulo, accion, detalle)
    values (auth.uid(), 'AUDITORIA_5S', 'Observación de auditoría pasada',
            v_planta || ' · ' || z.numero || '. ' || z.nombre || ' · N° ' || v_num || ' · ' || to_char(v_fecha, 'DD/MM/YYYY') || ' · ' || v_estado);
  return o;
end;
$$;

-- La evaluación que sustenta una observación sin auditoría: la última de su zona EN SU PLANTA.
create or replace function public.fn_s5_evaluacion_de_obs(p_observacion uuid)
returns public.s5_evaluaciones language sql stable security definer set search_path to 'public' as $$
  select e.* from public.s5_evaluaciones e
    join public.s5_auditorias au on au.id = e.auditoria_id
    join public.s5_observaciones o on o.zona_id = e.zona_id and o.id = p_observacion
   where au.estado <> 'anulada'
     and (case when o.auditoria_id is null then au.planta = o.planta else e.auditoria_id = o.auditoria_id end)
   order by au.fecha desc, au.creado_en desc
   limit 1;
$$;

-- Gantt: la planta del grupo se compara exacta (ya normalizada).
create or replace function public.fn_s5_gantt()
returns table(programa_id integer, grupo_id integer, numero_auditoria integer, semana_inicio date, semanas smallint, fecha_fin date, estado text, nota text, recordatorios integer, ultimo_recordatorio timestamp with time zone, ultimo_destino text, area_id integer, area text, auditoria_id uuid, codigo text, fecha date, estado_auditoria text, pct numeric, manual boolean, manual_cumplido boolean, manual_semana date, manual_nota text, manual_por text, manual_en timestamp with time zone)
language sql stable set search_path to 'public' as $$
  select p.id, p.grupo_id, p.numero_auditoria, p.semana_inicio, p.semanas,
         (p.semana_inicio + p.semanas * 7 - 1), p.estado, p.nota, p.recordatorios, p.ultimo_recordatorio, p.ultimo_destino,
         ar.id, ar.nombre, au.id, au.codigo, au.fecha, au.estado,
         (select avg(v) from public.fn_s5_resumen(au.id) r, unnest(array[r.p1, r.p2, r.p3, r.p4, r.p5]) v),
         m.programa_id is not null, m.cumplido, m.semana, m.nota, pf.nombre, m.marcado_en
  from public.s5_gantt_programas p
  join public.s5_gantt_grupos g on g.id = p.grupo_id
  join public.s5_gantt_areas ga on ga.grupo_id = g.id
  join public.s5_areas ar on ar.id = ga.area_id
  left join public.s5_gantt_cumplimientos m on m.programa_id = p.id and m.area_id = ar.id
  left join public.perfiles pf on pf.id = m.marcado_por
  left join lateral (
    select a.id, a.codigo, a.fecha, a.estado
    from public.s5_auditorias a
    where g.auto_integra and a.cultivo_id = g.cultivo_id and a.area_id = ar.id and a.estado <> 'anulada'
      and (g.planta is null or a.planta = g.planta)
      and a.fecha between p.semana_inicio - 7 and p.semana_inicio + p.semanas * 7 - 1 + 14
    order by (a.estado = 'cerrada') desc, abs(a.fecha - p.semana_inicio), a.fecha
    limit 1
  ) au on true
  order by g.orden, p.numero_auditoria, ar.orden;
$$;
