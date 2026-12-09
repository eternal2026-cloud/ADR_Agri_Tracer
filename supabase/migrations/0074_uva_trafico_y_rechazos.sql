-- ============================================================================
-- 0074 · Uva campo: menos tráfico y pallets rechazados que no se pierden
--
-- 1) Índice en uva_ciclos(actualizado_en): la app ya no baja toda la tabla cada 30 s,
--    solo lo que cambió desde la última vez (campo/uva/js/nube.js).
--
-- 2) Rotación de fundos: el administrador cambia el fundo de un usuario casi a diario
--    (bitácora). Un pallet que el usuario empezó con permiso y terminó sin señal ya no
--    podía subir su parte final («No tienes asignado el fundo…») y quedaba «en proceso»
--    en Integra mientras el celular lo reenviaba cada 30 s (30-nov: 2 939 rechazos de un
--    solo celular). Ahora:
--    · Un pallet que YA está en Integra a nombre del mismo usuario y con el mismo fundo
--      se puede seguir completando aunque hoy ese fundo no esté asignado.
--    · Un pallet eliminado en Integra responde «eliminado» antes de revisar el fundo
--      (el celular lo quita en lugar de reintentarlo para siempre).
--    · Si igual se rechaza, el paquete completo queda en uva_campo_rechazos con el motivo
--      (el dato no se pierde y el administrador ve qué pasó). Los celulares con la versión
--      nueva (envían soporta_rechazo) reciben {ok:false, rechazado:true, motivo} y
--      espacian los reintentos; los antiguos siguen recibiendo el error de siempre.
--
-- Reversión:
--   drop index if exists public.uva_ciclos_actualizado_idx;
--   drop function if exists public.rpc_uva_rechazos(boolean);
--   drop function if exists public.rpc_uva_rechazo_resolver(text);
--   drop table if exists public.uva_campo_rechazos;
--   y volver a crear rpc_uva_guardar_campo como estaba en 0058.
-- ============================================================================

create index if not exists uva_ciclos_actualizado_idx on public.uva_ciclos (actualizado_en);

-- ---------------------------------------------------------------- rechazos
create table if not exists public.uva_campo_rechazos (
  ciclo_id    text primary key,
  usuario_id  uuid,
  usuario     text,
  fundo       text,
  motivo      text not null,
  payload     jsonb not null,
  veces       integer not null default 1,
  primero     timestamptz not null default now(),
  ultimo      timestamptz not null default now(),
  resuelto_en timestamptz,
  resuelto_como text
);
create index if not exists uva_campo_rechazos_pend_idx on public.uva_campo_rechazos (ultimo desc) where resuelto_en is null;

alter table public.uva_campo_rechazos enable row level security;
drop policy if exists uva_campo_rechazos_leer on public.uva_campo_rechazos;
create policy uva_campo_rechazos_leer on public.uva_campo_rechazos for select to authenticated
  using (public.rol_actual() = 'admin' or usuario_id = (select auth.uid()));
revoke insert, update, delete on public.uva_campo_rechazos from anon, authenticated;
grant select on public.uva_campo_rechazos to authenticated;

/** Guarda (o suma) un rechazo con el paquete completo. Solo la llama rpc_uva_guardar_campo. */
create or replace function public.fn_uva_registrar_rechazo(p_payload jsonb, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.uva_campo_rechazos as x (ciclo_id, usuario_id, usuario, fundo, motivo, payload)
  values (p_payload->'registro'->>'id', auth.uid(),
          coalesce((select usuario from public.perfiles where id = auth.uid()), p_payload->>'registrador'),
          p_payload->'registro'->>'fundo', p_motivo, p_payload)
  on conflict (ciclo_id) do update set
    usuario_id = excluded.usuario_id, usuario = excluded.usuario, fundo = excluded.fundo,
    motivo = excluded.motivo, payload = excluded.payload,
    veces = x.veces + 1, ultimo = now(), resuelto_en = null, resuelto_como = null;
end;
$$;
revoke execute on function public.fn_uva_registrar_rechazo(jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- guardar (reemplaza 0058)
create or replace function public.rpc_uva_guardar_campo(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id text; c public.uva_ciclos; v_prev public.uva_ciclos;
  v_fundo text := p_payload->'registro'->>'fundo';
  v_motivo text;
  v_nuevo boolean := coalesce(p_payload->>'soporta_rechazo', '') = 'si';
begin
  perform public.fn_uva_exigir('campo.uva', 'Tiempo de ciclo Uva');
  if coalesce(p_payload->'registro'->>'id', '') !~ '^UV-IN-' then raise exception 'Los registros de Integra empiezan con UV-IN-.'; end if;
  if p_payload->>'accion' = 'eliminar' then
    return jsonb_build_object('ok', true, 'resultado', public.fn_uva_quitar_campo(p_payload->'registro'->>'id', 'integra'));
  end if;

  select * into v_prev from public.uva_ciclos where id = p_payload->'registro'->>'id';
  -- Eliminado en Integra (no unido a otro): el celular lo quita, sin importar el fundo.
  if found and v_prev.eliminado and v_prev.fusionado_en is null then
    update public.uva_campo_rechazos set resuelto_en = now(), resuelto_como = 'eliminado en Integra'
      where ciclo_id = v_prev.id and resuelto_en is null;
    return jsonb_build_object('ok', true, 'id', v_prev.id, 'eliminado', true);
  end if;

  if coalesce(btrim(v_fundo), '') <> '' and not public.fn_uva_fundo_permitido(v_fundo)
     -- Pallet propio que ya está en Integra con ese mismo fundo: se deja terminar (rotación de fundos).
     and not (v_prev.id is not null and v_prev.usuario_id = auth.uid()
              and public.fn_txt_llave(v_prev.fundo) = public.fn_txt_llave(v_fundo)) then
    v_motivo := format('No tienes asignado el fundo «%s». Pide a un administrador que te lo asigne en Config › Usuarios › Fundos.', v_fundo);
    if v_nuevo then
      perform public.fn_uva_registrar_rechazo(p_payload, v_motivo);
      return jsonb_build_object('ok', false, 'rechazado', true, 'motivo', v_motivo, 'id', p_payload->'registro'->>'id');
    end if;
    raise exception '%', v_motivo;
  end if;

  v_id := public.fn_uva_aplicar_campo(p_payload, 'integra', auth.uid());
  update public.uva_campo_rechazos set resuelto_en = now(), resuelto_como = 'subió'
    where ciclo_id in (p_payload->'registro'->>'id', v_id) and resuelto_en is null;
  select * into c from public.uva_ciclos where id = v_id;
  if c.eliminado and c.fusionado_en is null then
    return jsonb_build_object('ok', true, 'id', v_id, 'eliminado', true);
  end if;
  if not public.fn_uva_ver_todos() and c.usuario_id is distinct from auth.uid() then
    return jsonb_build_object('ok', true, 'id', v_id, 'ajeno', true, 'registrador', c.registrador);
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'llegada', c.hora_llegada, 'llegada_por', c.llegada_por,
    'planta', coalesce(c.planta_destino, c.planta),
    'fila', to_jsonb(c) - 'planta_detalle' - 'planta_obs');
end;
$$;
revoke execute on function public.rpc_uva_guardar_campo(jsonb) from public, anon;
grant execute on function public.rpc_uva_guardar_campo(jsonb) to authenticated;

-- ---------------------------------------------------------------- consulta para el administrador
/** Rechazos (pendientes o todos) con lo esencial del pallet. Solo admin. */
create or replace function public.rpc_uva_rechazos(p_todos boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.rol_actual() <> 'admin' then raise exception 'Solo el administrador ve los pallets rechazados.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'ciclo_id', r.ciclo_id, 'usuario', r.usuario, 'fundo', r.fundo, 'motivo', r.motivo, 'veces', r.veces,
      'primero', r.primero, 'ultimo', r.ultimo, 'resuelto_en', r.resuelto_en, 'resuelto_como', r.resuelto_como,
      'fecha', r.payload->'registro'->>'fecha', 'lote', r.payload->'registro'->>'lote',
      'pallet', r.payload->'registro'->>'pallet', 'estado', r.payload->'registro'->>'estado'
    ) order by r.ultimo desc)
    from public.uva_campo_rechazos r where p_todos or r.resuelto_en is null
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.rpc_uva_rechazos(boolean) from public, anon;
grant execute on function public.rpc_uva_rechazos(boolean) to authenticated;

/** Marca un rechazo como revisado (ej. se asignó el fundo o se descartó el pallet). Solo admin. */
create or replace function public.rpc_uva_rechazo_resolver(p_ciclo_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.rol_actual() <> 'admin' then raise exception 'Solo el administrador.'; end if;
  update public.uva_campo_rechazos set resuelto_en = now(), resuelto_como = 'revisado por admin'
    where ciclo_id = p_ciclo_id and resuelto_en is null;
end;
$$;
revoke execute on function public.rpc_uva_rechazo_resolver(text) from public, anon;
grant execute on function public.rpc_uva_rechazo_resolver(text) to authenticated;
