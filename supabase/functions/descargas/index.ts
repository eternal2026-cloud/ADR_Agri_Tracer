/* ============================================================================
 * descargas — Módulo «Descargas» de Integra (solo admin). Reemplaza al Google Sheet.
 * POST { pestanas: string[] | 'todo', desde?: 'YYYY-MM-DD', hasta?: 'YYYY-MM-DD', fundos?: string[], plantas?: string[] }
 * POST { opciones: true } → { ok, fundos: string[], plantas: string[], detalle } para llenar los selectores.
 * Lee solo los módulos de las pestañas pedidas, filtra por fecha en la base cuando se puede y
 * devuelve las hojas ya armadas (mismas columnas que el Sheet) en JSON comprimido con gzip.
 * El navegador arma el Excel con ExcelJS (descargas/js/excel.js): aquí no se gasta CPU en el XLSX.
 * Egress: solo lo pedido, una vez, cuando un admin descarga (antes: ~22 MB × 24 veces al día).
 * Fundo / planta (filtros.ts): en memoria, sin distinguir mayúsculas, espacios ni tildes. Una pestaña
 * sin esa dimensión no se filtra por ella; hojas[i].filtros dice qué filtros se aplicaron en cada una.
 * ==========================================================================*/
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  type Col, type Fila, type Pestana, type Rango, TRAMOS, OBS_TRAMO, TS, TX, NU, DU, num, fechaHora,
  columnasDuracion, colsCampoPlanta, tabla, leerTodo, rpc, leerS5, leerMP, leerSCI, leerUva, leerTop,
  pestanasS5, pestanasMP, pestanasSCI, pestanasUva, pestanasTop,
} from './pestanas.ts';
import { type Filtros, armarFiltros, filtrar, opciones, valorPedido, CON_FUNDO, CON_PLANTA } from './filtros.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const responder = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, 'Content-Type': 'application/json' } });

function claveSecreta(): string {
  try {
    const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;
    if (k) return k;
  } catch (_) { /* sin claves nuevas: usar la legacy */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}

/** Catálogo: módulo → pestañas, en el orden del Sheet. La página usa la misma lista (descargas/js/catalogo.js). */
const CATALOGO: Record<string, string[]> = {
  arandano: ['Ciclos_BD', 'Resumen_Semanal'],
  acp: ['ACP_BD'],
  uva: ['UVA_Registros', 'UVA_CasaChica', 'UVA_Etapas'],
  top: ['TOP_Evaluaciones', 'TOP_Tiempos', 'TOP_Estandares', 'TOP_REBA', 'TOP_Ergonomia', 'TOP_Encuesta', 'TOP_Propuestas'],
  s5: ['5S_BD', '5S_Observaciones', '5S_Resumen'],
  mp: ['PM_Revisiones', 'PM_Hallazgos', 'PM_Resultados'],
  sci: ['SCI_BD', 'SCI_Resultados'],
  reub: ['Personal_Reubicacion', 'Auditoria_Escaneos'],
};
const TODAS = Object.values(CATALOGO).flat();
/** Pestañas que no se filtran por fecha (listas o resúmenes acumulados). */
const SIN_FECHA = new Set(['Resumen_Semanal', 'Personal_Reubicacion', 'TOP_Propuestas']);

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Corre `f`; si falla, guarda el motivo y sigue con las demás pestañas (como sync-sheets). */
async function aislado<T>(nombre: string, avisos: string[], f: () => Promise<T>): Promise<T | null> {
  try { return await f(); } catch (e) { avisos.push(`${nombre}: ${(e as Error).message || String(e)}`); return null; }
}

async function arandano(sb: SupabaseClient, F: Rango, X: Filtros, pide: Set<string>, quien: (id: unknown) => string): Promise<Pestana[]> {
  const out: Pestana[] = [];
  if (pide.has('Ciclos_BD')) {
    const ciclos = filtrar(await leerTodo(sb, 'ciclos_cosecha', [['fecha', true], ['codigo', true], ['id', true]], F.desde || F.hasta ? (q) => {
      if (F.desde) q = q.gte('fecha', F.desde);
      if (F.hasta) q = q.lte('fecha', F.hasta);
      return q;
    } : undefined), X.fundo, (f) => f.fundo);
    const colsCiclos: Col[] = [
      TX('fecha', 'Fecha'), NU('semana', 'Semana', 0), TX('codigo', 'Código'), TX('fundo', 'Fundo'), TX('lote', 'Lote'),
      TX('lider', 'Líder de grupo'), TX('presentacion', 'Presentación'), TX('variedad', 'Variedad'), TX('calibre', 'Calibre'),
      TS('inicio_cosecha', 'Inicio cosecha'), TS('fin_cosecha', 'Fin cosecha'),
      TS('inicio_jabero', 'Inicio jabero'), TS('fin_jabero', 'Fin jabero'), NU('num_jabas', 'N° jabas'),
      TX('placa', 'Placa motocarga'), TS('hora_llegada_moto', 'Llegada motocarga'), TS('inicio_carga_moto', 'Inicio carga moto'), TS('fin_carga_moto', 'Fin carga moto'),
      NU('jabas_bandeja', 'Jabas bandeja'), NU('jabas_jarra', 'Jabas jarra 0.5 kg'), NU('jabas_bulk', 'Jabas bulk 3.5'),
      TS('inicio_traslado_ca', 'Inicio traslado C.A.'), TS('fin_traslado_ca', 'Fin traslado C.A.'),
      NU('num_jabas_2', 'N° jabas (2)'),
      TS('inicio_descarga_ca', 'Inicio descarga C.A.'), TS('fin_descarga_ca', 'Fin descarga C.A.'),
      NU('num_pallets', 'N° pallets'), TX('presentaciones', 'Presentaciones'), TX('placa_camion', 'Placa camión'),
      TS('inicio_carga_camion', 'Inicio carga camión'), TS('fin_carga_camion', 'Fin carga camión'),
      TS('inicio_traslado_planta', 'Inicio traslado planta'), TS('fin_traslado_planta', 'Fin traslado planta'),
      TX('tareadora', 'Tareadora'),
      ...TRAMOS.flatMap(([k, t]): Col[] => OBS_TRAMO[k] ? [DU(k, 'T. ' + t + ' (min:seg)'), TX(OBS_TRAMO[k], 'Comentario ' + t)] : [DU(k, 'T. ' + t + ' (min:seg)')]),
      DU('t_ciclo_total', 'T. ciclo total (min:seg)'),
      ['Horas', (f) => (f.t_ciclo_total === null || f.t_ciclo_total === undefined) ? '' : num(Number(f.t_ciclo_total) / 60)],
      ['Estado', (f) => f.cerrado ? 'Cerrado' : 'En curso'],
      ['Registrado por', (f) => quien(f.creado_por)], TS('creado_en', 'Creado'), TS('actualizado_en', 'Actualizado'),
      TX('cultivo', 'Cultivo'),
    ];
    out.push({ titulo: 'Ciclos_BD', valores: tabla(colsCiclos, ciclos), duraciones: columnasDuracion(colsCiclos) });
  }
  if (pide.has('Resumen_Semanal')) {
    const [semanas, general] = await Promise.all([rpc(sb, 'fn_semanas_disponibles'), rpc(sb, 'fn_resumen_general')]);
    const resumen: Fila[] = [];
    for (const s of (semanas || []) as number[]) {
      const filas = (await rpc(sb, 'fn_resumen_semana', { p_semana: s })) as Fila[];
      (filas || []).forEach((f) => resumen.push({ ...f, _semana: s }));
    }
    ((general || []) as Fila[]).forEach((f) => resumen.push({ ...f, _semana: 'General' }));
    // Con fundo elegido quedan solo sus filas: «Total general» mezcla todos los fundos y sale.
    const resumenF = filtrar(resumen, X.fundo, (f) => f.fundo);
    const colsResumen: Col[] = [
      ['Semana', (f) => f._semana], TX('fundo', 'Fundo'), NU('n_muestras', 'N° muestras', 0),
      ...TRAMOS.map(([k, t]) => DU(k, t + ' (min:seg)')), DU('t_ciclo_total', 'Total ciclo (min:seg)'), NU('tiempo_horas', 'Horas'),
    ];
    out.push({ titulo: 'Resumen_Semanal', valores: tabla(colsResumen, resumenF), duraciones: columnasDuracion(colsResumen) });
  }
  return out;
}

async function campoPlanta(sb: SupabaseClient, F: Rango, X: Filtros, quien: (id: unknown) => string): Promise<Pestana[]> {
  const cp = filtrar(await leerTodo(sb, 'ciclos_cp', [['fecha', true], ['codigo', true], ['id', true]], F.desde || F.hasta ? (q) => {
    if (F.desde) q = q.gte('fecha', F.desde);
    if (F.hasta) q = q.lte('fecha', F.hasta);
    return q;
  } : undefined), X.fundo, (f) => f.fundo);
  const cols = colsCampoPlanta(quien);
  return [{ titulo: 'ACP_BD', valores: tabla(cols, cp), duraciones: columnasDuracion(cols) }];
}

async function reubicacion(sb: SupabaseClient, F: Rango, pide: Set<string>, quien: (id: unknown) => string): Promise<Pestana[]> {
  const out: Pestana[] = [];
  if (pide.has('Personal_Reubicacion')) {
    const personal = await leerTodo(sb, 'reub_personal', [['linea', true], ['nombre', true]]);
    const cols: Col[] = [
      TX('dni', 'DNI'), TX('nombre', 'Nombre'), TX('linea', 'Línea'), TX('lado', 'Lado'), TX('labor', 'Labor'),
      TX('supervisor', 'Supervisor'), TX('clasificacion', 'Clasificación'), TX('obs', 'Observación'),
      ['Activo', (f) => f.activo ? 'Sí' : 'No'], ['Actualizado por', (f) => quien(f.actualizado_por)], TS('actualizado_en', 'Actualizado'),
    ];
    out.push({ titulo: 'Personal_Reubicacion', valores: tabla(cols, personal) });
  }
  if (pide.has('Auditoria_Escaneos')) {
    const escaneos = await leerTodo(sb, 'reub_escaneos', [['ocurrido_en', false], ['id', false]], F.desde || F.hasta ? (q) => {
      if (F.desde) q = q.gte('ocurrido_en', F.desde + 'T00:00:00-05:00');
      if (F.hasta) q = q.lte('ocurrido_en', F.hasta + 'T23:59:59.999-05:00');
      return q;
    } : undefined);
    const cols: Col[] = [
      TS('ocurrido_en', 'Fecha y hora'), TX('dni_leido', 'DNI leído'), ['Encontrado', (f) => f.encontrado ? 'Sí' : 'No'],
      TX('nombre', 'Nombre'), TX('linea', 'Línea'), TX('lado', 'Lado'), TX('labor', 'Labor'), TX('origen', 'Origen'),
      TX('dispositivo_id', 'Dispositivo'), ['Usuario', (f) => quien(f.perfil_id)], TX('texto_crudo', 'Texto leído'),
    ];
    out.push({ titulo: 'Auditoria_Escaneos', valores: tabla(cols, escaneos) });
  }
  return out;
}

/** Una o varias columnas de una tabla, paginadas por id (orden único: no se salta filas). */
async function columnas(sb: SupabaseClient, nombre: string, cols: string, filtro?: (q: any) => any): Promise<Fila[]> {
  const filas: Fila[] = [];
  for (let desde = 0; desde < 200000; desde += 1000) {
    let q = sb.from(nombre).select(cols).order('id').range(desde, desde + 999);
    if (filtro) q = filtro(q);
    const { data, error } = await q;
    if (error) throw new Error(nombre + ': ' + error.message);
    filas.push(...((data || []) as Fila[]));
    if (!data || data.length < 1000) break;
  }
  return filas;
}

/** Valores de fundo y planta para los selectores: solo las columnas necesarias (pocos kB). */
async function leerOpciones(sb: SupabaseClient) {
  const [cc, cp, uva, top, s5a, s5o, ot, sci] = await Promise.all([
    columnas(sb, 'ciclos_cosecha', 'fundo'),
    columnas(sb, 'ciclos_cp', 'fundo'),
    columnas(sb, 'uva_ciclos', 'fundo,planta,planta_destino,rf:registro->>fundo,rp:registro->>planta,origen,vinculado',
      (q) => q.not('eliminado', 'is', true)),
    columnas(sb, 'top_evaluaciones', 'fundo,anulada'),
    columnas(sb, 's5_auditorias', 'planta'),
    columnas(sb, 's5_observaciones', 'planta'),
    columnas(sb, 'mp_ot', 'planta'),
    columnas(sb, 'sci_encuestas', 'planta'),
  ]);
  // Uva: solo las filas que salen en la descarga, con el mismo valor que la columna (pestanasUva).
  const uvaV = uva.filter((f) => f.origen !== 'apk' || f.vinculado);
  const fundos = opciones([
    { modulo: 'arandano', valores: cc.map((f) => f.fundo) },
    { modulo: 'acp', valores: cp.map((f) => f.fundo) },
    { modulo: 'uva', valores: uvaV.map((f) => f.fundo || f.rf) },
    { modulo: 'top', valores: top.filter((f) => !f.anulada).map((f) => f.fundo) },
  ]);
  const plantas = opciones([
    { modulo: 'uva', valores: uvaV.map((f) => f.planta || f.rp || f.planta_destino) },
    { modulo: 's5', valores: [...s5a, ...s5o].map((f) => f.planta) },
    { modulo: 'mp', valores: ot.map((f) => f.planta) },
    { modulo: 'sci', valores: sci.map((f) => f.planta) },
  ]);
  return { ok: true, fundos: fundos.map(valorPedido), plantas: plantas.map(valorPedido), detalle: { fundos, plantas } };
}

/** Lista de texto del pedido (fundos / plantas): hasta 200 valores de hasta 120 caracteres. */
const listaTexto = (v: unknown): string[] | null => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 200 || v.some((x) => typeof x !== 'string' || x.length > 120)) return null;
  return v as string[];
};

/** JSON → gzip (el navegador lo descomprime solo por Content-Encoding). */
function gzip(cuerpo: unknown): Response {
  const flujo = new Blob([JSON.stringify(cuerpo)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(flujo, { status: 200, headers: { ...CORS, 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'Método no permitido.' }, 405);
  const inicio = Date.now();
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, claveSecreta(), { auth: { persistSession: false, autoRefreshToken: false } });

  // --- Solo un admin activo, con su propia sesión.
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return responder({ error: 'No autorizado.' }, 401);
  const { data: u, error: eu } = await sb.auth.getUser(jwt);
  if (eu || !u || !u.user) return responder({ error: 'Sesión no válida. Vuelve a iniciar sesión.' }, 401);
  const { data: perfil } = await sb.from('perfiles').select('rol,activo,usuario').eq('id', u.user.id).maybeSingle();
  if (!perfil || !perfil.activo || perfil.rol !== 'admin') return responder({ error: 'Solo un administrador puede descargar reportes.' }, 403);

  // --- Pedido
  const cuerpo = await req.json().catch(() => ({})) as Fila;
  if (cuerpo.opciones) {
    try { return gzip(await leerOpciones(sb)); } catch (e) { return responder({ error: (e as Error).message || String(e) }, 500); }
  }
  const lista: string[] = cuerpo.pestanas === 'todo' ? TODAS : Array.isArray(cuerpo.pestanas) ? cuerpo.pestanas.map(String) : [];
  const pide = new Set(lista.filter((p) => TODAS.includes(p)));
  if (!pide.size) return responder({ error: 'Elige al menos una pestaña.' }, 400);
  const F: Rango = {};
  if (cuerpo.desde) { if (!FECHA.test(String(cuerpo.desde))) return responder({ error: 'Fecha «desde» no válida.' }, 400); F.desde = String(cuerpo.desde); }
  if (cuerpo.hasta) { if (!FECHA.test(String(cuerpo.hasta))) return responder({ error: 'Fecha «hasta» no válida.' }, 400); F.hasta = String(cuerpo.hasta); }
  if (F.desde && F.hasta && F.desde > F.hasta) return responder({ error: 'La fecha «desde» es posterior a «hasta».' }, 400);
  const fundosP = listaTexto(cuerpo.fundos), plantasP = listaTexto(cuerpo.plantas);
  if (!fundosP || !plantasP) return responder({ error: 'Filtro de fundo o planta no válido.' }, 400);
  const X: Filtros = armarFiltros({ fundos: fundosP, plantas: plantasP });
  const quiere = (m: string) => CATALOGO[m].some((p) => pide.has(p));

  const avisos: string[] = [];
  const perfiles = await leerTodo(sb, 'perfiles', [['creado_en', true]], (q) => q.order('id', { ascending: true }))
    .catch((e) => { avisos.push('Usuarios («Registrado por» vacío): ' + ((e as Error).message || String(e))); return [] as Fila[]; });
  const usuarios = new Map<string, string>(perfiles.map((p) => [p.id, p.usuario]));
  const quien = (id: unknown) => usuarios.get(String(id)) || '';
  let parametros: Record<string, string> = {};
  if (quiere('uva')) {
    const { data: prm } = await sb.from('parametros').select('clave,valor').eq('clave', 'UVA_CONFIG');
    parametros = Object.fromEntries((prm || []).map((r: Fila) => [r.clave, r.valor]));
  }

  const grupos = await Promise.all([
    quiere('arandano') ? aislado('Arándano', avisos, () => arandano(sb, F, X, pide, quien)) : null,
    quiere('acp') ? aislado('Arándano Campo-Planta', avisos, () => campoPlanta(sb, F, X, quien)) : null,
    quiere('uva') ? aislado('Uva', avisos, async () => pestanasUva(await leerUva(sb, parametros, F, X))) : null,
    quiere('top') ? aislado('Estudio TOP', avisos, async () => pestanasTop(await leerTop(sb, F, X))) : null,
    quiere('s5') ? aislado('Auditoría 5S', avisos, async () => {
      const d = await leerS5(sb, F, pide.has('5S_Observaciones'), X);
      if (d.fotosError) avisos.push('Auditoría 5S · fotos sin enlace: ' + d.fotosError);
      return pestanasS5(d);
    }) : null,
    quiere('mp') ? aislado('Plan de mantenimiento', avisos, async () => {
      const d = await leerMP(sb, F, pide.has('PM_Hallazgos'), X);
      if (d.fotosError) avisos.push('Plan de mantenimiento · fotos sin enlace: ' + d.fotosError);
      return pestanasMP(d);
    }) : null,
    quiere('sci') ? aislado('Cliente interno', avisos, async () => pestanasSCI(await leerSCI(sb, F, X))) : null,
    quiere('reub') ? aislado('Reubicación', avisos, () => reubicacion(sb, F, pide, quien)) : null,
  ]);

  // Solo las pestañas pedidas, en el orden del catálogo.
  const armadas = new Map<string, Pestana>();
  grupos.forEach((g) => (g || []).forEach((p) => armadas.set(p.titulo, p)));
  const hojas = TODAS.filter((t) => pide.has(t) && armadas.has(t)).map((t) => {
    const p = armadas.get(t)!;
    return { titulo: p.titulo, valores: p.valores, duraciones: p.duraciones || [], formatos: p.formatos || [], anchos: p.anchos || [],
      sinFecha: SIN_FECHA.has(t),
      // Qué filtros se aplicaron de verdad a esta pestaña (false = no se pidió o la pestaña no tiene esa columna).
      filtros: { fecha: !!(F.desde || F.hasta) && !SIN_FECHA.has(t), fundo: !!X.fundo && CON_FUNDO.has(t), planta: !!X.planta && CON_PLANTA.has(t) },
      tiene: { fecha: !SIN_FECHA.has(t), fundo: CON_FUNDO.has(t), planta: CON_PLANTA.has(t) } };
  });
  const filas: Record<string, number> = {};
  hojas.forEach((h) => { filas[h.titulo] = Math.max(0, h.valores.length - 1); });
  const total = Object.values(filas).reduce((a, b) => a + b, 0);
  const generado = new Date().toISOString();

  await sb.from('bitacora').insert({
    usuario_id: u.user.id, modulo: 'DESCARGAS', accion: avisos.length ? 'Descarga con avisos' : 'Descarga',
    detalle: `${F.desde || 'inicio'} → ${F.hasta || 'hoy'}${fundosP.length ? ' · fundos ' + fundosP.join(', ') : ''}${plantasP.length ? ' · plantas ' + plantasP.join(', ') : ''} · ${total} filas · ${JSON.stringify(filas)}${avisos.length ? ' · ' + avisos.join(' · ') : ''}`.slice(0, 900),
  });

  return gzip({
    ok: true, generado, generado_lima: fechaHora(generado), usuario: perfil.usuario, desde: F.desde || null, hasta: F.hasta || null,
    fundos: fundosP, plantas: plantasP,
    hojas, filas, total, avisos, duracion_ms: Date.now() - inicio,
  });
});
