-- ============================================================================
-- 0080 · Uva campo: los pallets ya no «desaparecen» del celular
--
-- Caso 09-dic (Stephany Salazar, Ariana Arias · LA MÁQUINA): el celular mostró
-- «2 pallet(s) quitados de este equipo: ya no están en Integra o son de otra persona».
-- Era falso: seguían en Integra y eran suyos. El celular borra la copia de un pallet
-- ya subido cuando la base no se lo devuelve al leer, y la base no se los devolvía:
--
--   A) Pallet empezado SIN fundo (etapas 1–3 permiten datos libres): se guarda con
--      fundo '' y la lectura solo dejaba pasar fundo NULL o un fundo asignado
--      (fn_txt_llave('') = NULL → falso). Desde 29-oct: 83 pallets, 17 usuarios.
--   B) El administrador cambia los fundos del usuario: sus pallets EN PROCESO de un
--      fundo que se le quitó dejaban de verse (y no podían terminar de subir).
--
-- Ahora:
--   1) Lectura: quien creó el pallet lo sigue viendo si no tiene fundo, o si está en
--      proceso aunque ya no tenga ese fundo. Los cerrados siguen la regla normal.
--   2) Guardar: quien creó el pallet puede seguir completándolo aunque hoy no tenga ese
--      fundo (antes fn_uva_aplicar_campo lo rechazaba aunque 0074 lo permitiera).
--   3) rpc_uva_por_que(ids): el celular pregunta POR QUÉ un pallet ya no le llega antes
--      de quitarlo, y muestra el motivo exacto. Si el motivo es de permisos queda en la
--      bitácora para el administrador.
--   4) rpc_uva_en_proceso_fuera(usuario, fundos): Config › Usuarios avisa al admin, antes
--      de guardar, qué pallets en proceso tiene el usuario en los fundos que le quita.
--
-- Requiere 0074 aplicada antes (rpc_uva_guardar_campo con soporta_rechazo).
--
-- Reversión: volver a crear la política uva_ciclos_leer y fn_uva_aplicar_campo como
-- estaban (0058/0066) y
--   drop function if exists public.rpc_uva_por_que(text[]);
--   drop function if exists public.rpc_uva_en_proceso_fuera(uuid, text[]);
--   drop function if exists public.fn_uva_motivo_oculto(public.uva_ciclos);
-- ============================================================================

-- ---------------------------------------------------------------- 1) lectura
drop policy if exists uva_ciclos_leer on public.uva_ciclos;
create policy uva_ciclos_leer on public.uva_ciclos for select to authenticated using (
  public.rol_actual() = any (array['admin'::rol_app, 'captura'::rol_app, 'visor'::rol_app])
  and (public.fn_tiene_acceso('campo.uva') or public.fn_tiene_acceso('planta.uva'))
  and (
    fundo is null
    or public.fn_uva_fundo_permitido(fundo)
    -- Lo propio: sin fundo todavía, o en proceso aunque le hayan quitado el fundo.
    or (usuario_id = (select auth.uid()) and (btrim(fundo) = '' or coalesce(estado, '') !~* 'cerrad'))
  )
  and ((select public.fn_uva_ver_todos()) or usuario_id = (select auth.uid()) or planta_usuario_id = (select auth.uid()))
);

-- ---------------------------------------------------------------- 2) guardar
-- Igual que antes salvo la revisión del fundo del ciclo existente: el creador puede seguir.
create or replace function public.fn_uva_aplicar_campo(p jsonb, p_origen text, p_usuario uuid)
returns text language plpgsql security definer set search_path = public as $function$
declare
  r jsonb := p->'registro';
  et jsonb := coalesce(p->'etapas', '[]'::jsonb);
  v_id text := r->>'id';
  v_reg text := coalesce(p->>'registrador', r->>'registrador', '');
  v_disp text := coalesce(p->>'dispositivo', r->>'dispositivo', '');
  v_fin timestamptz;
  v_lleg timestamptz;
  v_por text;
  v_pal text;
  v_fecha date;
  v_fundo text;
  v_union boolean := coalesce(r->>'union', '') = 'true';
  v_todos boolean := p_origen <> 'integra' or public.fn_uva_ver_todos();
  v_f jsonb;
  x public.uva_ciclos;
  y public.uva_ciclos;
  s public.uva_ciclos;
  o public.uva_ciclos;
  hay boolean;
  n int := 0;
begin
  if r is null or coalesce(v_id, '') = '' then raise exception 'Solicitud no válida: falta el registro.'; end if;
  if v_id !~ '^UV-[A-Z0-9-]+$' then raise exception 'ID no válido: %', v_id; end if;
  select * into x from public.uva_ciclos where id = v_id for update;
  hay := found;
  while hay and x.fusionado_en is not null and n < 5 loop
    v_id := x.fusionado_en; n := n + 1;
    select * into x from public.uva_ciclos where id = v_id for update;
    hay := found;
  end loop;
  if hay and x.eliminado and x.fusionado_en is null then return v_id; end if;
  if hay then
    if x.origen <> p_origen then raise exception 'El registro % ya existe con otro origen (%). No se sobrescribe.', v_id, x.origen; end if;
    if p_origen = 'apk' and (x.registrador is distinct from v_reg or x.dispositivo is distinct from v_disp) then
      raise exception 'El registro % ya fue enviado por % (%). No se sobrescribe.', v_id, x.registrador, x.dispositivo;
    end if;
    -- 0080: el creador del pallet puede terminarlo aunque hoy no tenga asignado ese fundo.
    if p_origen = 'integra' and coalesce(btrim(x.fundo), '') <> '' and not public.fn_uva_fundo_permitido(x.fundo)
       and x.usuario_id is distinct from p_usuario then
      raise exception 'El ciclo % es del fundo «%», que no tienes asignado. No se sobrescribe.', v_id, x.fundo;
    end if;
    if not v_todos and x.usuario_id is distinct from p_usuario then return v_id; end if;
    v_union := v_union or coalesce(x.registro->>'union', '') = 'true';
  end if;

  if p_origen = 'integra' then
    v_pal := public.fn_uva_pallet_llave(r->>'pallet');
    v_fecha := case when coalesce(r->>'fecha', '') ~ '^\d{4}-\d{2}-\d{2}$' then (r->>'fecha')::date end;
    v_fundo := public.fn_txt_llave(coalesce(nullif(r->>'fundo', ''), x.fundo));
    if v_pal is not null and v_fecha is not null then
      select * into y from public.uva_ciclos c
      where c.origen = 'integra' and not c.eliminado and c.fusionado_en is null and c.id <> v_id
        and public.fn_uva_pallet_llave(c.pallet) = v_pal and c.fecha = v_fecha
        and (v_union or coalesce(c.registro->>'union', '') = 'true')
        and (v_fundo is null or public.fn_txt_llave(c.fundo) is null or public.fn_txt_llave(c.fundo) = v_fundo)
        and (coalesce(btrim(c.fundo), '') = '' or public.fn_uva_fundo_permitido(c.fundo))
        and (v_todos or c.usuario_id = p_usuario)
      order by c.creado_en limit 1 for update;
      if found then
        if not hay then
          x := y; hay := true; v_id := y.id;
        elsif not (x.vinculado and y.vinculado) then
          if x.vinculado or (not y.vinculado and x.creado_en <= y.creado_en) then s := x; o := y; else s := y; o := x; end if;
          v_f := public.fn_uva_fusionar(s.registro, s.etapas, o.registro, o.etapas);
          update public.uva_ciclos set eliminado = true, fusionado_en = s.id where id = o.id;
          update public.uva_ciclos set registro = v_f->'registro', etapas = v_f->'etapas' where id = s.id;
          select * into x from public.uva_ciclos where id = s.id;
          v_id := s.id;
        end if;
      end if;
    end if;
    r := jsonb_set(r, '{id}', to_jsonb(v_id));
    if hay then
      v_f := public.fn_uva_fusionar(x.registro, x.etapas, r, et);
    else
      v_f := public.fn_uva_fusionar('{}'::jsonb, '[]'::jsonb, r, et);
    end if;
    r := v_f->'registro'; et := v_f->'etapas';
  end if;
  v_fin := public.fn_uva_hora_etapa(et, 8, 'fin');

  v_lleg := x.hora_llegada; v_por := x.llegada_por;
  if v_fin is distinct from x.llegada_campo then
    if v_fin is null then
      if v_por = 'campo' then v_lleg := null; v_por := null; end if;
    elsif v_lleg is null or v_por = 'campo' or x.llegada_campo is not null then
      v_lleg := v_fin; v_por := 'campo';
    end if;
  end if;

  insert into public.uva_ciclos as c (id, origen, registrador, dispositivo, usuario_id, registro, etapas, fecha, campana, zona, fundo, lote,
    variedad, grupo, pallet, placa, planta, estado, ini_cosecha, fin_carga, fin_traslado, campo_recibido, eliminado,
    llegada_campo, hora_llegada, llegada_por)
  values (v_id, p_origen, v_reg, v_disp, p_usuario, r, et,
    case when coalesce(r->>'fecha', '') ~ '^\d{4}-\d{2}-\d{2}$' then (r->>'fecha')::date end,
    r->>'campana', upper(btrim(r->>'zona')), upper(btrim(r->>'fundo')), upper(btrim(r->>'lote')), upper(btrim(r->>'variedad')),
    upper(btrim(r->>'grupo')), btrim(r->>'pallet'), nullif(upper(regexp_replace(coalesce(r->>'placa', ''), '\s+', '', 'g')), ''),
    upper(btrim(r->>'planta')), r->>'estado',
    public.fn_uva_inicio_ciclo(et), public.fn_uva_hora_etapa(et, 7, 'fin'), v_fin, now(), false,
    v_fin, v_lleg, v_por)
  on conflict (id) do update set
    registrador = case when c.origen = 'integra' then coalesce(nullif(c.registrador, ''), excluded.registrador) else excluded.registrador end,
    dispositivo = case when c.origen = 'integra' then coalesce(nullif(c.dispositivo, ''), excluded.dispositivo) else excluded.dispositivo end,
    usuario_id = coalesce(c.usuario_id, excluded.usuario_id),
    registro = excluded.registro, etapas = excluded.etapas, fecha = excluded.fecha, campana = excluded.campana,
    zona = excluded.zona, fundo = excluded.fundo, lote = excluded.lote, variedad = excluded.variedad, grupo = excluded.grupo,
    pallet = excluded.pallet, placa = excluded.placa, planta = excluded.planta, estado = excluded.estado,
    ini_cosecha = excluded.ini_cosecha, fin_carga = excluded.fin_carga,
    campo_recibido = excluded.campo_recibido, eliminado = false,
    llegada_campo = excluded.llegada_campo, hora_llegada = excluded.hora_llegada, llegada_por = excluded.llegada_por;
  return v_id;
end;
$function$;

-- ---------------------------------------------------------------- 3) por qué ya no le llega
/** Motivo por el que el usuario actual NO ve un ciclo (o 'visible'). Misma lógica que uva_ciclos_leer. */
create or replace function public.fn_uva_motivo_oculto(c public.uva_ciclos)
returns text language sql stable security definer set search_path = public as $$
  select case
    when c.fusionado_en is not null then 'unido'
    when c.eliminado then 'eliminado'
    when public.rol_actual() is null or not (public.rol_actual() = any (array['admin'::rol_app, 'captura'::rol_app, 'visor'::rol_app]))
      or not (public.fn_tiene_acceso('campo.uva') or public.fn_tiene_acceso('planta.uva')) then 'sin_acceso'
    when not (c.fundo is null or public.fn_uva_fundo_permitido(c.fundo)
              or (c.usuario_id = auth.uid() and (btrim(c.fundo) = '' or coalesce(c.estado, '') !~* 'cerrad'))) then 'fundo'
    when not (public.fn_uva_ver_todos() or c.usuario_id = auth.uid() or c.planta_usuario_id = auth.uid()) then 'ajeno'
    else 'visible'
  end;
$$;
revoke execute on function public.fn_uva_motivo_oculto(public.uva_ciclos) from public, anon, authenticated;

/**
 * El celular la llama con los pallets que tiene copiados y que la base ya no le devuelve.
 * Responde, por cada uno, el motivo y lo necesario para explicarlo. Solo datos mínimos
 * (pallet, lote, fundo, estado, quién lo registró / eliminó). Los motivos de permisos
 * (fundo, ajeno, sin_acceso) quedan en la bitácora para el administrador.
 */
create or replace function public.rpc_uva_por_que(p_ids text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v jsonb := '[]'::jsonb; c public.uva_ciclos; v_id text; v_m text; v_quien text; v_cuando timestamptz;
begin
  perform public.fn_uva_exigir('campo.uva', 'Tiempo de ciclo Uva');
  foreach v_id in array (coalesce(p_ids, '{}'::text[]))[1:200] loop
    select * into c from public.uva_ciclos where id = v_id;
    if not found then
      v := v || jsonb_build_object('id', v_id, 'motivo', 'no_existe');
      continue;
    end if;
    v_m := public.fn_uva_motivo_oculto(c);
    v_quien := null; v_cuando := null;
    if v_m = 'eliminado' then
      select x.usuario, x.cuando into v_quien, v_cuando from public.uva_ciclos_cambios x
       where x.ciclo_id = c.id and x.accion = 'eliminado' order by x.cuando desc limit 1;
      v_cuando := coalesce(v_cuando, c.actualizado_en);
    end if;
    if v_m in ('fundo', 'ajeno', 'sin_acceso') then
      insert into public.bitacora(usuario_id, modulo, accion, detalle)
      values (auth.uid(), 'UVA', 'Pallet quitado del celular',
              format('%s · pallet %s · %s · %s · motivo: %s', c.id, coalesce(nullif(c.pallet, ''), '—'),
                     coalesce(nullif(c.fundo, ''), 'sin fundo'), coalesce(c.estado, ''), v_m));
    end if;
    v := v || jsonb_build_object('id', c.id, 'motivo', v_m, 'fundo', c.fundo, 'estado', c.estado, 'pallet', c.pallet,
      'lote', c.lote, 'registrador', c.registrador, 'propio', c.usuario_id = auth.uid(), 'unido_en', c.fusionado_en,
      'eliminado_por', v_quien, 'eliminado_en', v_cuando);
  end loop;
  return v;
end;
$$;
revoke execute on function public.rpc_uva_por_que(text[]) from public, anon;
grant execute on function public.rpc_uva_por_que(text[]) to authenticated;

-- ---------------------------------------------------------------- 4) aviso al admin
/** Pallets en proceso (últimos 3 días) del usuario cuyo fundo NO está en la lista nueva. Solo admin. */
create or replace function public.rpc_uva_en_proceso_fuera(p_usuario uuid, p_fundos text[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.rol_actual() <> 'admin' then raise exception 'Solo el administrador.'; end if;
  if cardinality(coalesce(p_fundos, '{}'::text[])) = 0 then return '[]'::jsonb; end if;  -- todos los fundos
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'pallet', c.pallet, 'lote', c.lote, 'fundo', c.fundo, 'fecha', c.fecha,
             'etapas', (select count(*) from jsonb_array_elements(c.etapas) e where coalesce(e->>'fin', '') <> ''))
           order by c.fundo, c.fecha, c.pallet)
    from public.uva_ciclos c
    where c.usuario_id = p_usuario and c.origen = 'integra' and not c.eliminado and c.fusionado_en is null
      and coalesce(c.estado, '') !~* 'cerrad' and c.fecha >= current_date - 3
      and coalesce(btrim(c.fundo), '') <> ''
      and not exists (select 1 from unnest(p_fundos) f where public.fn_txt_llave(f) = public.fn_txt_llave(c.fundo))
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.rpc_uva_en_proceso_fuera(uuid, text[]) from public, anon;
grant execute on function public.rpc_uva_en_proceso_fuera(uuid, text[]) to authenticated;
