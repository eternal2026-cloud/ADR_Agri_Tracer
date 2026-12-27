-- 0088 — Uva · SOLO Casa Chica: los ciclos tomados por separado se juntan solos.
-- En Casa Chica casi no hay señal: cada persona toma sus etapas en su celular sin ver el avance de las demás.
-- Al subir, dos ciclos de Integra se juntan si tienen el mismo FUNDO (Casa Chica), el mismo GRUPO (líder /
-- supervisor), el mismo N° DE PALLET y la misma FECHA (los N° de pallet se repiten cada día).
--   · N° de pallet: «0015» y «15» son el mismo (cada uno lo escribe a su manera).
--   · Las tres condiciones valen también para los creados con «Unirse a un pallet por su N°».
--   · Dos pallets iniciados por la misma persona en el mismo celular no se juntan (ella sí ve los suyos: es un
--     número repetido por error), salvo que uno se creara con «Unirse».
-- Los demás fundos siguen con la regla de 0066: dos inicios distintos nunca se unen.
-- La unión es la de siempre (fn_uva_fusionar): dato por dato, vale el que se tomó después; el estado anterior
-- queda en uva_ciclos_cambios. No toca datos guardados.
-- Revertir: volver a crear fn_uva_aplicar_campo de 0080 y aplicar de nuevo la última parte de 0087.
do $$
declare d text; a text; b text;
begin
  d := replace(pg_get_functiondef('public.fn_uva_aplicar_campo(jsonb,text,uuid)'::regprocedure), E'\r', '');
  if position('0088' in d) > 0 then return; end if;

  a := '        and public.fn_uva_pallet_llave(c.pallet) = v_pal and c.fecha = v_fecha
        and (v_union or coalesce(c.registro->>''union'', '''') = ''true'')
        and (v_fundo is null or public.fn_txt_llave(c.fundo) is null or public.fn_txt_llave(c.fundo) = v_fundo)
';
  b := '        and c.fecha = v_fecha
        -- 0088: Casa Chica se junta por fundo + grupo + N° de pallet; los demás fundos, solo con «Unirse».
        and case when ''CASA CHICA'' in (v_fundo, public.fn_txt_llave(c.fundo)) then
              public.fn_txt_llave(c.fundo) = v_fundo
              and public.fn_txt_llave(c.grupo) = public.fn_txt_llave(coalesce(nullif(btrim(r->>''grupo''), ''''), x.grupo))
              and ltrim(public.fn_uva_pallet_llave(c.pallet), ''0'') = ltrim(v_pal, ''0'')
              and (v_union or coalesce(c.registro->>''union'', '''') = ''true''
                   or c.usuario_id is distinct from coalesce(x.usuario_id, p_usuario)
                   or c.dispositivo is distinct from coalesce(nullif(x.dispositivo, ''''), v_disp))
            else
              public.fn_uva_pallet_llave(c.pallet) = v_pal
              and (v_union or coalesce(c.registro->>''union'', '''') = ''true'')
              and (v_fundo is null or public.fn_txt_llave(c.fundo) is null or public.fn_txt_llave(c.fundo) = v_fundo)
            end
';
  a := replace(a, E'\r', ''); b := replace(b, E'\r', '');
  if position(a in d) = 0 then raise exception '0088: fn_uva_aplicar_campo cambió; revisar.'; end if;
  execute replace(d, a, b);
end $$;
