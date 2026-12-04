-- 0076 · Auditoría 5S: jefes por área para el correo de resultados
--   Los jefes son los evaluadores de Cliente interno (perfiles.sci_area). perfiles solo lo lee un
--   administrador; esta función devuelve únicamente nombre y área (activos), para que quien
--   arma el correo desde Resultados vea a quién dirigirlo. La equivalencia área 5S → área de
--   Cliente interno vive en auditoria5s/js/correo.js (CORREO.MAPA).

create or replace function public.fn_s5_jefes_area()
returns table (area text, nombre text)
language sql stable security definer set search_path = public as $$
  select sa.nombre::text, p.nombre::text
  from public.perfiles p
  join public.sci_areas sa on sa.id = p.sci_area
  where p.activo and p.rol <> 'admin' and public.rol_actual() in ('admin', 'captura', 'visor')
  order by sa.nombre, p.nombre;
$$;
revoke all on function public.fn_s5_jefes_area() from public, anon;
grant execute on function public.fn_s5_jefes_area() to authenticated;
