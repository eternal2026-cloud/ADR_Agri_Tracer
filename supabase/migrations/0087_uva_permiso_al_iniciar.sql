-- 0087 — Uva: si el pallet se inició cuando el usuario tenía el fundo, se puede subir aunque hoy ya no lo tenga.
-- 0074 solo cubría pallets que ya estaban en Integra y a nombre del mismo usuario. Faltaban:
--   · los iniciados sin señal, que suben por primera vez después del cambio de fundo;
--   · los que empezó un compañero y este usuario continuó teniendo el fundo asignado.
-- Se guarda el historial de fundos por usuario y se compara con la hora de inicio del pallet.
-- Un pallet iniciado DESPUÉS de perder el fundo se sigue rechazando.

create table if not exists public.perfiles_fundos_hist (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.perfiles(id) on delete cascade,
  fundos text[] not null,
  desde timestamptz not null default now()
);
create index if not exists perfiles_fundos_hist_idx on public.perfiles_fundos_hist (usuario_id, desde desc);
alter table public.perfiles_fundos_hist enable row level security;  -- sin políticas: solo la usan las funciones
revoke all on public.perfiles_fundos_hist from anon, authenticated;

create or replace function public.fn_perfil_fundos_hist() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.fundos is distinct from old.fundos then
    insert into public.perfiles_fundos_hist (usuario_id, fundos) values (new.id, coalesce(new.fundos, '{}'));
  end if;
  return null;
end;
$$;
drop trigger if exists trg_perfil_fundos_hist on public.perfiles;
create trigger trg_perfil_fundos_hist after insert or update of fundos on public.perfiles
  for each row execute function public.fn_perfil_fundos_hist();

-- Historial pasado: los cambios de fundos anotados en la bitácora, y lo vigente hoy.
do $$
declare b record; j jsonb;
begin
  if exists (select 1 from public.perfiles_fundos_hist) then return; end if;
  for b in select p.id, x.creado_en, substring(x.detalle from position('{' in x.detalle)) js
           from public.bitacora x join public.perfiles p on p.usuario = split_part(x.detalle, ' · ', 1)
           where x.accion = 'Usuario actualizado' and x.detalle like '%"fundos"%' loop
    begin
      j := b.js::jsonb;
      if jsonb_typeof(j->'fundos') = 'array' then
        insert into public.perfiles_fundos_hist (usuario_id, fundos, desde)
        values (b.id, array(select jsonb_array_elements_text(j->'fundos')), b.creado_en);
      end if;
    exception when others then null;  -- detalle recortado: se omite
    end;
  end loop;
  insert into public.perfiles_fundos_hist (usuario_id, fundos) select id, coalesce(fundos, '{}') from public.perfiles;
end $$;

/** ¿El usuario de la sesión tenía asignado el fundo cuando se inició el pallet? */
create or replace function public.fn_uva_fundo_al_inicio(p_fundo text, p_registro jsonb, p_creado timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select cardinality(h.fundos) = 0
        or exists (select 1 from unnest(h.fundos) f where public.fn_txt_llave(f) = public.fn_txt_llave(p_fundo))
    from public.perfiles_fundos_hist h
    where h.usuario_id = auth.uid()
      and h.desde <= least(now(), coalesce(public.fn_uva_ts(p_registro->>'creado'), p_creado))
    order by h.desde desc, h.id desc limit 1
  ), false);
$$;
revoke all on function public.fn_uva_fundo_al_inicio(text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.fn_perfil_fundos_hist() from public, anon, authenticated;

-- Se agrega la condición a las dos funciones vigentes (si cambiaron, se detiene sin tocar nada).
do $$
declare d text; a text; b text;
begin
  d := replace(pg_get_functiondef('public.rpc_uva_guardar_campo(jsonb)'::regprocedure), E'\r', '');
  a := 'and public.fn_txt_llave(v_prev.fundo) = public.fn_txt_llave(v_fundo)) then';
  b := 'and public.fn_txt_llave(v_prev.fundo) = public.fn_txt_llave(v_fundo))
     -- 0087: tenía el fundo cuando se inició el pallet.
     and not public.fn_uva_fundo_al_inicio(v_fundo, coalesce(v_prev.registro, p_payload->''registro''), v_prev.creado_en) then';
  if position('fn_uva_fundo_al_inicio' in d) = 0 then
    if position(a in d) = 0 then raise exception '0087: rpc_uva_guardar_campo cambió; revisar.'; end if;
    execute replace(d, a, b);
  end if;

  d := replace(pg_get_functiondef('public.fn_uva_aplicar_campo(jsonb,text,uuid)'::regprocedure), E'\r', '');
  a := 'and x.usuario_id is distinct from p_usuario then
      raise exception ''El ciclo %';
  b := 'and x.usuario_id is distinct from p_usuario
       and not public.fn_uva_fundo_al_inicio(x.fundo, x.registro, x.creado_en) then
      raise exception ''El ciclo %';
  if position('fn_uva_fundo_al_inicio' in d) = 0 then
    if position(a in d) = 0 then raise exception '0087: fn_uva_aplicar_campo cambió; revisar.'; end if;
    execute replace(d, a, b);
  end if;
end $$;
