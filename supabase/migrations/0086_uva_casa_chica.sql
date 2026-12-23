-- 0086 · Tiempo de ciclo Uva: flujo de Casa Chica (Villacurí), 10 etapas.
-- Casa Chica agrega dos etapas (n = 9 remontado, n = 10 enzunchado C.A.) y seis datos propios. fn_uva_fusionar
-- solo recorría las etapas 1 a 8, así que al guardar las nuevas se habrían perdido sin aviso.
-- Las etapas 1 a 8 conservan su número (carga = 7, traslado = 8): placa, llegada y planta no cambian.
-- Para los demás fundos el resultado es idéntico al anterior. No toca datos guardados.
-- APLICAR ANTES de publicar campo/uva 1.6.0.

create or replace function public.fn_uva_fusionar(a_reg jsonb, a_et jsonb, b_reg jsonb, b_et jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  am jsonb := coalesce(a_reg->'marcas', '{}'::jsonb);
  bm jsonb := coalesce(b_reg->'marcas', '{}'::jsonb);
  reg jsonb := coalesce(b_reg, '{}'::jsonb);
  m jsonb := '{}'::jsonb;
  et jsonb := '[]'::jsonb;
  k text; ea jsonb; eb jsonb; e jsonb; idx text; mk text; i int; c text[];
  campos text[][] := array[['inicio', 'ini'], ['fin', 'fin'], ['comentario', 'com'], ['causa', 'causa']];
begin
  a_reg := coalesce(a_reg, '{}'::jsonb);
  foreach k in array array['fecha', 'zona', 'fundo', 'lote', 'sublote', 'pasada', 'color', 'variedad', 'grupo', 'pallet', 'jabas', 'zunchos',
    'palletsTot', 'palletsCarg', 'cargaTot', 'cargaCarg', 'placa', 'planta', 'observacion', 'estado',
    'jabasLec', 'jabasRem', 'jabasTot', 'zunchosCA', 'sinRemontado', 'sinZunchoCA'] loop
    -- Datos de Casa Chica: si ninguno de los dos los trae (los demás fundos), no se agregan vacíos.
    if k in ('jabasLec', 'jabasRem', 'jabasTot', 'zunchosCA', 'sinRemontado', 'sinZunchoCA') and not (a_reg ? k) and not (b_reg ? k) then continue; end if;
    -- Estado sin marcas: manda el que llega, salvo que borre un «Cerrado» (al final se ajusta a las etapas).
    if k = 'estado' and not (am ? k) and not (bm ? k) then
      reg := jsonb_set(reg, '{estado}', to_jsonb(case when a_reg->>'estado' = 'Cerrado' then 'Cerrado' else coalesce(b_reg->>'estado', a_reg->>'estado', '') end));
    elsif public.fn_uva_gana(a_reg->>k, am->>k, b_reg->>k, bm->>k) then
      reg := jsonb_set(reg, array[k], coalesce(b_reg->k, '""'::jsonb));
      if bm ? k then m := m || jsonb_build_object(k, bm->k); end if;
    else
      reg := jsonb_set(reg, array[k], coalesce(a_reg->k, '""'::jsonb));
      if am ? k then m := m || jsonb_build_object(k, am->k); end if;
    end if;
  end loop;
  if a_reg ? 'creado' then reg := jsonb_set(reg, '{creado}', a_reg->'creado'); end if;
  -- «Unido por N° de pallet» (sin datos iniciales) deja de serlo al juntarse con un ciclo que sí los tiene.
  if a_reg ? 'id' and not (coalesce(a_reg->>'union', '') = 'true' and coalesce(b_reg->>'union', '') = 'true') then reg := reg - 'union'; end if;

  for i in 1..10 loop  -- 1–8 las de siempre · 9 remontado · 10 enzunchado C.A. (Casa Chica)
    select x.value into ea from jsonb_array_elements(coalesce(a_et, '[]'::jsonb)) x where (x.value->>'n')::int = i limit 1;
    select x.value into eb from jsonb_array_elements(coalesce(b_et, '[]'::jsonb)) x where (x.value->>'n')::int = i limit 1;
    if ea is null and eb is null then continue; end if;
    e := coalesce(eb, ea);
    -- Posición en el flujo de Casa Chica: no se pierde si el otro equipo aún no sabía el fundo.
    if not (e ? 'orden') and coalesce(ea ? 'orden', false) then e := jsonb_set(e, '{orden}', ea->'orden'); end if;
    idx := coalesce(eb->>'id', ea->>'id', i::text);
    foreach c slice 1 in array campos loop
      mk := idx || '.' || c[2];
      if public.fn_uva_gana(ea->>c[1], am->>mk, eb->>c[1], bm->>mk) then
        e := jsonb_set(e, array[c[1]], coalesce(eb->c[1], '""'::jsonb));
        if bm ? mk then m := m || jsonb_build_object(mk, bm->mk); end if;
        if c[1] = 'fin' then e := jsonb_set(e, '{editado}', coalesce(eb->'editado', '""'::jsonb)); end if;
      else
        e := jsonb_set(e, array[c[1]], coalesce(ea->c[1], '""'::jsonb));
        if am ? mk then m := m || jsonb_build_object(mk, am->mk); end if;
        if c[1] = 'fin' then e := jsonb_set(e, '{editado}', coalesce(ea->'editado', '""'::jsonb)); end if;
      end if;
    end loop;
    e := jsonb_set(e, '{minutos}', coalesce(to_jsonb(round(public.fn_uva_min(public.fn_uva_ts(e->>'inicio'), public.fn_uva_ts(e->>'fin')), 1)), '""'::jsonb));
    et := et || jsonb_build_array(e);
    ea := null; eb := null;
  end loop;
  if coalesce(reg->>'estado', '') <> 'Cerrado' then
    reg := jsonb_set(reg, '{estado}', to_jsonb(case when exists (select 1 from jsonb_array_elements(et) z where coalesce(z.value->>'inicio', '') <> '')
      then 'En proceso' else 'Sin iniciar' end));
  end if;
  reg := jsonb_set(reg, '{marcas}', m);
  return jsonb_build_object('registro', reg, 'etapas', et);
end;
$$;
