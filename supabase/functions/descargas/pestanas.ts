/* ============================================================================
 * pestanas.ts — Lectura y armado de pestañas para la Edge Function `descargas`.
 * Copia de las columnas de sync-sheets (mismos encabezados, orden y formatos que el Google Sheet),
 * con dos diferencias para Excel: las fotos van como enlace { l: url } (no =IMAGE) y los textos no
 * llevan el apóstrofo de USER_ENTERED. Los lectores aceptan un rango de fechas (F) para bajar solo
 * lo necesario. Si se cambia una columna aquí, cambiarla también en sync-sheets mientras siga activa.
 * ==========================================================================*/
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { type Filtros, filtrar, pasa, pasaLista, fundoUva, plantaUva } from './filtros.ts';

/* ------------------------------------------------------------ formato de celdas */
const FMT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
export const fechaHora = (v: unknown) => {
  if (!v) return '';
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? String(v) : FMT.format(d);
};
export const num = (v: unknown, dec = 2) => (v === null || v === undefined || v === '') ? '' : Math.round(Number(v) * 10 ** dec) / 10 ** dec;
export const txt = (v: unknown) => (v === null || v === undefined) ? '' : String(v);

export type Fila = Record<string, any>;
/** Tercer elemento 'dur': la columna es una duración (ver DU). */
export type Col = [string, (f: Fila) => unknown, string?];
export const TS = (k: string, t: string): Col => [t, (f) => fechaHora(f[k])];
export const TX = (k: string, t: string): Col => [t, (f) => txt(f[k])];
export const NU = (k: string, t: string, d = 2): Col => [t, (f) => num(f[k], d)];
/** Minutos con decimales → duración de Sheets (fracción de día, redondeada al segundo). Se muestra como [m]:ss
 *  y sigue siendo número: SUMA, PROMEDIO y tablas dinámicas funcionan. */
export const DU = (k: string, t: string): Col => [t, (f) => (f[k] === null || f[k] === undefined || f[k] === '') ? '' : Math.round(Number(f[k]) * 60) / 86400, 'dur'];
export const columnasDuracion = (cols: Col[]) => cols.map((c, i) => (c[2] === 'dur' ? i : -1)).filter((i) => i >= 0);

export const TRAMOS: [string, string][] = [
  ['t_cosecha', 'Cosecha'], ['t_espera_jabero', 'Espera Jabero'], ['t_jabero', 'Jabero'],
  ['t_estadia_cs', 'Estadía C. Sombra'], ['t_carga_moto', 'Carga Motocarga'], ['t_espera_traslado', 'Espera Traslado a C.A.'],
  ['t_traslado_ca', 'Traslado a C.A.'], ['t_espera_descarga', 'Espera Descarga/Armado'], ['t_descarga_ca', 'Descarga y Armado'],
  ['t_estadia_ca', 'Estadía en C.A.'], ['t_carga_camion', 'Carga al Camión'], ['t_espera_traslado_planta', 'Espera Traslado a Planta'],
  ['t_traslado_planta', 'Traslado a Planta'],
];

/** Arándano Campo-Planta (0082, v19): columnas en el orden de la hoja «BD » del Excel
 *  «5.1. TIEMPOS DE CICLO - firmeza de baya»; los tramos como duración [m]:ss, igual que Ciclos_BD. */
export const colsCampoPlanta = (quien: (id: unknown) => string): Col[] => [
  NU('semana', 'Semana', 0), TX('fecha', 'Fecha'), TX('fundo', 'Fundo'), TX('lote', 'Lote'),
  TX('lider', 'Líder de grupo'), TX('presentacion', 'Presentación'), TX('variedad', 'Variedad'), TX('calibre', 'Calibre'),
  TS('inicio_cosecha', 'Inicio cosecha'), TS('fin_cosecha', 'Fin cosecha'),
  DU('t_cosecha', 'T. Cosecha (min:seg)'), DU('t_espera_jabero', 'T. Espera de jabero (min:seg)'),
  TS('inicio_jabero', 'Inicio jabero'), TS('fin_jabero', 'Fin jabero'),
  DU('t_jabero', 'T. Jabero (min:seg)'), DU('t_estadia_cs', 'T. Estadía de fruta en casa sombra (min:seg)'),
  NU('num_jabas', 'N° de jabas'), TX('placa', 'Placa'),
  TS('hora_llegada_moto', 'Hora llegada motocarga'), TS('inicio_carga_moto', 'Inicio carga a motocarga'), TS('fin_carga_moto', 'Fin carga a motocarga'),
  DU('t_carga_moto', 'T. Carga a motocarga (min:seg)'), DU('t_estadia_moto_cs', 'T. Estadía de motocarga en CS (min:seg)'),
  DU('t_espera_traslado', 'T. Espera para el traslado (min:seg)'),
  TS('inicio_traslado_pdc', 'Inicio traslado motocarga a PDC'), TS('fin_traslado_pdc', 'Fin traslado motocarga a PDC'),
  DU('t_traslado_pdc', 'T. Traslado a PDC (min:seg)'), DU('t_espera_descarga', 'T. Espera de descarga y armado (min:seg)'),
  TS('inicio_descarga_armado', 'Inicio descarga y armado'), TS('fin_descarga_armado', 'Fin descarga y armado'),
  DU('t_descarga_armado', 'T. Descarga y armado (min:seg)'), DU('t_espera_traslado_pesado', 'T. Espera para el traslado a pesado (min:seg)'),
  TS('inicio_traslado_pesado', 'Inicio traslado a pesado'), TS('fin_traslado_pesado', 'Fin traslado a pesado'),
  DU('t_traslado_pesado', 'T. Traslado a pesado (min:seg)'), DU('t_espera_pesado', 'T. Espera para pesado (min:seg)'),
  TS('inicio_pesado', 'Inicio pesado'), TS('fin_pesado', 'Fin pesado'),
  DU('t_pesado', 'T. Pesado (min:seg)'), DU('t_espera_traslado_gasif', 'T. Espera para traslado a gasificado (min:seg)'),
  TS('inicio_traslado_gasif', 'Inicio traslado a gasificado'), TS('fin_traslado_gasif', 'Fin traslado a gasificado'),
  DU('t_traslado_gasif', 'T. Traslado a gasificado (min:seg)'), DU('t_espera_gasificado', 'T. Espera para gasificado (min:seg)'),
  TS('inicio_gasificado', 'Inicio gasificado'), TS('fin_gasificado', 'Fin gasificado'),
  DU('t_gasificado', 'T. Gasificado (min:seg)'), DU('t_espera_traslado_antecamara', 'T. Espera para el traslado a antecámara (min:seg)'),
  TS('inicio_traslado_antecamara', 'Inicio traslado a antecámara'), TS('fin_traslado_antecamara', 'Fin traslado a antecámara'),
  DU('t_traslado_antecamara', 'T. Traslado a antecámara (min:seg)'), DU('t_estadia_antecamara', 'T. Estadía en antecámara (min:seg)'),
  TS('inicio_traslado_tunel', 'Inicio traslado a túnel'), TS('fin_traslado_tunel', 'Fin traslado a túnel'),
  DU('t_traslado_tunel', 'T. Traslado a túnel (min:seg)'), DU('t_espera_enfriamiento', 'T. Espera para el enfriamiento en túnel (min:seg)'),
  TS('inicio_enfriamiento_tunel', 'Inicio enfriamiento en túnel'),
  DU('t_ciclo_total', 'T. ciclo (min:seg)'), NU('t_ciclo_horas', 'T. ciclo (h)', 4),
  NU('firmeza_pct', '% Firmeza de baya'), TX('observacion', 'Observación'), TX('diseno_cs', 'Diseño de casa sombra'),
  TX('codigo', 'Código'), ['Estado', (f) => f.cerrado ? 'Cerrado' : 'En curso'],
  ['Registrado por', (f) => quien(f.creado_por)], TS('creado_en', 'Creado'), TS('actualizado_en', 'Actualizado'),
];

export const tabla = (cols: Col[], filas: Fila[]) => [cols.map((c) => c[0]), ...filas.map((f) => cols.map((c) => c[1](f)))];

/** formulas: la pestaña se escribe con USER_ENTERED (miniaturas =IMAGE); altoFila y anchos en píxeles. */
/** formatos: [columna, tipo de Sheets (DATE, TIME, DATE_TIME), patrón] para números de fecha/hora (UVA_*). */
export type Pestana = { titulo: string; valores: unknown[][]; formulas?: boolean; altoFila?: number; anchos?: [number, number][]; duraciones?: number[]; formatos?: [number, string, string][] };

/* ------------------------------------------------------------ rango de fechas */
/** desde / hasta: 'YYYY-MM-DD' (ambos incluidos, hora de Lima). Sin ninguno = todo. */
export type Rango = { desde?: string; hasta?: string };
const conRango = (F: Rango) => !!(F.desde || F.hasta);
/** ¿La fecha (date o timestamp ISO) cae en el rango? Sin fecha: solo entra si no hay rango. */
const enRango = (F: Rango, v: unknown) => {
  if (!conRango(F)) return true;
  const s = String(v ?? '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return false;
  const d = s.length > 10 ? fechaHora(s).slice(0, 10) : s.slice(0, 10);
  return (!F.desde || d >= F.desde) && (!F.hasta || d <= F.hasta);
};
// deno-lint-ignore no-explicit-any
type Filtro = (q: any) => any;
/** Filtro de servidor sobre una columna date. */
const fRangoFecha = (F: Rango, col: string): Filtro | undefined => !conRango(F) ? undefined : (q) => {
  if (F.desde) q = q.gte(col, F.desde);
  if (F.hasta) q = q.lte(col, F.hasta);
  return q;
};
/** Filtro de servidor sobre una columna timestamptz, con los días en hora de Lima (UTC−5). */
const fRangoHora = (F: Rango, col: string): Filtro | undefined => !conRango(F) ? undefined : (q) => {
  if (F.desde) q = q.gte(col, F.desde + 'T00:00:00-05:00');
  if (F.hasta) q = q.lte(col, F.hasta + 'T23:59:59.999-05:00');
  return q;
};

/* ------------------------------------------------------------ Supabase */
export async function leerTodo(sb: SupabaseClient, nombre: string, orden: [string, boolean][], filtro?: Filtro, maximo = 100000): Promise<Fila[]> {
  const filas: Fila[] = [];
  const paso = 1000;
  for (let desde = 0; desde < maximo; desde += paso) {
    let q = sb.from(nombre).select('*').range(desde, desde + paso - 1);
    if (filtro) q = filtro(q);
    for (const [c, asc] of orden) q = q.order(c, { ascending: asc });
    const { data, error } = await q;
    if (error) throw new Error(nombre + ': ' + error.message);
    filas.push(...(data || []));
    if (!data || data.length < paso) return filas;
  }
  throw new Error(`${nombre}: más de ${maximo} filas; la descarga se cortaría. Usa un rango de fechas.`);
}

/** Filas cuyo `col` está en `ids` (en lotes de 150 para no pasar el largo de la URL). */
async function leerPorIds(sb: SupabaseClient, nombre: string, col: string, ids: string[], orden: [string, boolean][]): Promise<Fila[]> {
  const filas: Fila[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const lote = ids.slice(i, i + 150);
    filas.push(...await leerTodo(sb, nombre, orden, (q) => q.in(col, lote)));
  }
  return filas;
}

export async function rpc(sb: SupabaseClient, nombre: string, args?: Record<string, unknown>) {
  const { data, error } = await sb.rpc(nombre, args || {});
  if (error) throw new Error(nombre + ': ' + error.message);
  return data;
}

/** RPC que devuelve filas, paginada (PostgREST corta en 1000). */
async function leerRpc(sb: SupabaseClient, nombre: string, maximo = 100000): Promise<Fila[]> {
  const filas: Fila[] = [];
  for (let desde = 0; desde < maximo; desde += 1000) {
    const { data, error } = await sb.rpc(nombre, {}).range(desde, desde + 999);
    if (error) throw new Error(nombre + ': ' + error.message);
    const lote = (data || []) as Fila[];
    filas.push(...lote);
    if (lote.length < 1000) return filas;
  }
  throw new Error(`${nombre}: más de ${maximo} filas; la descarga se cortaría. Usa un rango de fechas.`);
}

/* ------------------------------------------------------------ Auditoría 5S */
type S5Datos = {
  bd: Fila[]; resumen: Fila[]; obs: Fila[]; auds: Map<string, Fila>; zonas: Map<number, Fila>; areas: Map<number, Fila>;
  cultivos: Map<number, Fila>; segs: Map<string, Fila[]>; fotos: Map<string, string>; fotosError: string;
};

/** URLs firmadas por 7 días del bucket privado; se renuevan en cada sincronización. */
async function firmarFotos(sb: SupabaseClient, rutas: string[], bucket = 'auditoria-5s'): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  const unicas = [...new Set(rutas.filter(Boolean))];
  for (let i = 0; i < unicas.length; i += 100) {
    const { data, error } = await sb.storage.from(bucket).createSignedUrls(unicas.slice(i, i + 100), 7 * 24 * 3600);
    if (error) throw new Error(error.message);
    (data || []).forEach((d: Fila) => { if (d.signedUrl && d.path) mapa.set(d.path, d.signedUrl); });
  }
  return mapa;
}

export async function leerS5(sb: SupabaseClient, F: Rango, conFotos: boolean, X: Filtros): Promise<S5Datos> {
  const [bdT, resumenT, obsT, auds, zonas, areas, segs, cultivos] = await Promise.all([
    leerRpc(sb, 'fn_s5_bd'),
    leerRpc(sb, 'fn_s5_resumen'),
    leerTodo(sb, 's5_observaciones', [['fecha_registro', true], ['zona_id', true], ['numero', true], ['id', true]]),
    leerTodo(sb, 's5_auditorias', [['fecha', true], ['id', true]]),
    leerTodo(sb, 's5_zonas', [['id', true]]),
    leerTodo(sb, 's5_areas', [['id', true]]),
    leerTodo(sb, 's5_seguimientos', [['fecha', true], ['id', true]]),
    leerTodo(sb, 's5_cultivos', [['orden', true]]),
  ]);
  const bd = bdT.filter((f) => enRango(F, f.fecha) && pasa(X.planta, f.planta));
  const resumen = resumenT.filter((f) => enRango(F, f.fecha) && pasa(X.planta, f.planta));
  const mapaAuds = new Map<string, Fila>(auds.map((a) => [a.id, a]));
  // Planta de la observación; si no la tiene, la de su auditoría.
  const obs = obsT.filter((o) => enRango(F, o.fecha_registro) &&
    pasa(X.planta, o.planta || (mapaAuds.get(o.auditoria_id) || {}).planta));
  // La observación vive en la zona/área: sin auditoría también cuenta; con auditoría anulada, no.
  const validas = obs.filter((o) => {
    if (!o.auditoria_id) return true;
    const a = mapaAuds.get(o.auditoria_id);
    return a && a.estado !== 'anulada';
  });
  const porObs = new Map<string, Fila[]>();
  segs.forEach((s) => { const l = porObs.get(s.observacion_id) || []; l.push(s); porObs.set(s.observacion_id, l); });
  let fotos = new Map<string, string>();
  let fotosError = '';
  if (conFotos) {
    try {
      fotos = await firmarFotos(sb, validas.flatMap((o) => [
        ...((o.fotos_antes || []) as string[]), ...((o.fotos_despues || []) as string[]), o.foto_antes, o.foto_despues,
      ]));
    } catch (e) { fotosError = (e as Error).message || String(e); }
  }
  return {
    bd, resumen, obs: validas, auds: mapaAuds, segs: porObs, fotos, fotosError,
    zonas: new Map<number, Fila>(zonas.map((z) => [z.id, z])), areas: new Map<number, Fila>(areas.map((a) => [a.id, a])),
    cultivos: new Map<number, Fila>(cultivos.map((c) => [c.id, c])),
  };
}

/** En Excel el texto se escribe como texto (no se interpreta como fórmula): sin apóstrofo. */
const seguro = (v: unknown) => txt(v);
/** Foto: el navegador la convierte en hipervínculo «Ver foto» (la URL firmada vence a los 7 días). */
const imagen = (url?: string) => (url ? { l: url } : '');

export function pestanasS5(d: S5Datos | null): Pestana[] {
  if (!d) return [];
  const aud = (f: Fila): Fila => d.auds.get(f.auditoria_id) || {};
  const segsDe = (f: Fila): Fila[] => d.segs.get(f.id) || [];
  /** Una columna =IMAGE por foto (hasta 3): «Antes», «Antes 2», «Antes 3». */
  const listaFotos = (f: Fila, campo: string, principal: string): string[] => {
    const l = ((f[campo] || []) as string[]).filter(Boolean);
    return l.length ? l : (f[principal] ? [f[principal] as string] : []);
  };
  const fotoCols = (titulo: string, campo: string, principal: string): Col[] =>
    [0, 1, 2].map((i) => [i ? `${titulo} ${i + 1}` : titulo, (f: Fila) => imagen(d.fotos.get(listaFotos(f, campo, principal)[i]))] as Col);

  // Mismos 19 encabezados que la hoja BD del Excel; las columnas extra (incluido CULTIVO, para no mezclar) van al final.
  const colsBd: Col[] = [
    TX('fecha', 'FECHA'), TX('campana', 'CAMPAÑA'), TX('planta', 'PLANTA'), NU('semana', 'SEMANA', 0), NU('numero_auditoria', 'N° AUDITORIA', 0),
    TX('tipo_auditoria', 'TIPO AUDITORIA'), TX('area', 'ÁREA'), NU('numero_zona', 'N° ZONA', 0), TX('sub_area', 'SUB ÁREA'), TX('zona', 'ZONA'), TX('s', 'S'),
    NU('i1', '1', 1), NU('i2', '2', 1), NU('i3', '3', 1), NU('i4', '4', 1), NU('i5', '5', 1), NU('i6', '6', 1),
    NU('suma', 'SUMA', 1), NU('puntaje', 'PUNTAJE %', 4),
    TX('codigo', 'CÓDIGO'), ['ESTADO AUDITORÍA', (f) => f.estado_auditoria === 'cerrada' ? 'Cerrada' : 'En curso'],
    ['ESTADO ZONA', (f) => f.estado_zona === 'completa' ? 'Completa' : 'En curso'], TX('cultivo', 'CULTIVO'),
  ];

  // Formato de la hoja Observaciones: solo Observación y Acción correctiva (sin notas de seguimiento).
  const colsObs: Col[] = [
    ['N°', (f) => f.numero], ['Semana', (f) => f.semana ?? ''], ['Fecha de Registro', (f) => txt(f.fecha_registro)],
    ['Cultivo', (f) => seguro((d.cultivos.get(f.cultivo_id ?? aud(f).cultivo_id) || {}).nombre)],
    ['Área', (f) => seguro((d.areas.get(f.area_id ?? aud(f).area_id) || {}).nombre)], ['Zona', (f) => seguro((d.zonas.get(f.zona_id) || {}).nombre)],
    ['Observaciones', (f) => seguro(f.descripcion)],
    ['Acción correctiva', (f) => seguro(f.accion_correctiva || '')],
    ['Estado', (f) => txt(f.estado)], ['Fecha de cierre', (f) => txt(f.fecha_cierre)],
    ...fotoCols('Antes', 'fotos_antes', 'foto_antes'), ...fotoCols('Después', 'fotos_despues', 'foto_despues'),
    ['Código auditoría', (f) => txt(aud(f).codigo)], ['N° auditoría', (f) => aud(f).numero_auditoria ?? ''],
    ['S relacionada', (f) => f.s_referencia ? f.s_referencia + 'S' : ''], ['Auditor', (f) => seguro(f.auditor)],
    ['Correcciones de puntaje', (f) => segsDe(f).flatMap((s) => (s.cambios_puntaje || []).map((c: Fila) => `${c.s}S-${c.numero}: ${num(c.antes, 1)}→${num(c.despues, 1)}`)).join(' · ')],
    TS('actualizado_en', 'Actualizado'),
  ];

  const colsRes: Col[] = [
    TX('codigo', 'Código'), TX('cultivo', 'Cultivo'), TX('campana', 'Campaña'), TX('fecha', 'Fecha'), NU('semana', 'Semana', 0), TX('area', 'Área'), NU('numero_auditoria', 'N° auditoría', 0), TX('tipo', 'Tipo'),
    ['Estado auditoría', (f) => f.estado_auditoria === 'cerrada' ? 'Cerrada' : 'En curso'], NU('numero_zona', 'N° zona', 0), TX('zona', 'Zona'),
    ['Estado zona', (f) => f.estado_zona === 'completa' ? 'Completa' : 'En curso'],
    NU('p1', '1S %', 4), NU('p2', '2S %', 4), NU('p3', '3S %', 4), NU('p4', '4S %', 4), NU('p5', '5S %', 4), NU('total', 'Total %', 4), TX('madurez', 'Madurez'),
  ];

  return [
    { titulo: '5S_BD', valores: tabla(colsBd, d.bd) },
    { titulo: '5S_Observaciones', valores: tabla(colsObs, d.obs), formulas: true, altoFila: 110,
      anchos: [[6, 320], [7, 320], [10, 150], [11, 150], [12, 150], [13, 150], [14, 150], [15, 150]] },
    { titulo: '5S_Resumen', valores: tabla(colsRes, d.resumen) },
  ];
}

/* ------------------------------------------------------------ Revisión del plan de mantenimiento */
type MPDatos = { revs: Fila[]; hallazgos: Fila[]; resultados: Fila[]; resultadosRev: Fila[]; fotos: Map<string, string>; fotosError: string };
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** La revisión es de un mes: entra si ese mes toca el rango. */
const mesEnRango = (F: Rango, anio: unknown, mes: unknown) => {
  if (!conRango(F)) return true;
  const a = Number(anio), m = Number(mes);
  if (!a || !m) return false;
  const ini = `${a}-${String(m).padStart(2, '0')}-01`;
  const fin = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  return (!F.hasta || ini <= F.hasta) && (!F.desde || fin >= F.desde);
};

export async function leerMP(sb: SupabaseClient, F: Rango, conFotos: boolean, X: Filtros): Promise<MPDatos> {
  const [revs, resultadosT] = await Promise.all([
    leerTodo(sb, 'mp_revisiones', [['anio', true], ['mes', true], ['creado_en', true], ['id', true]]),
    leerRpc(sb, 'fn_mp_resultados'),
  ]);
  const validas = new Set(revs.filter((r) => r.estado !== 'anulada' && mesEnRango(F, r.anio, r.mes)).map((r) => r.id));
  const resultadosRev = resultadosT.filter((r) => r.revision_id ? validas.has(r.revision_id) : mesEnRango(F, r.anio, r.mes));
  // PM_Resultados: una fila por encargado con sus plantas («PLM, PY»); entra si alguna está elegida.
  const resultados = resultadosRev.filter((r) => pasaLista(X.planta, r.plantas));
  // Solo las OT con hallazgo: el plan completo ya está en el Excel original.
  const hallazgos: Fila[] = [];
  for (let desde = 0; ; desde += 1000) {
    if (desde >= 100000) throw new Error('mp_ot: más de 100000 filas con hallazgo; la descarga se cortaría.');
    const { data, error } = await sb.from('mp_ot').select('*')
      .or('observacion.not.is.null,no_conformidad.not.is.null')
      .order('revision_id').order('fila').order('id').range(desde, desde + 999);
    if (error) throw new Error('mp_ot: ' + error.message);
    hallazgos.push(...(data || []).filter((o: Fila) => validas.has(o.revision_id) && pasa(X.planta, o.planta)));
    if (!data || data.length < 1000) break;
  }
  let fotos = new Map<string, string>();
  let fotosError = '';
  if (conFotos) {
    try {
      fotos = await firmarFotos(sb, hallazgos.flatMap((o) => (o.fotos || []) as string[]), 'plan-mantenimiento');
    } catch (e) { fotosError = (e as Error).message || String(e); }
  }
  // PM_Revisiones no tiene planta: salen todas las del rango con sus totales completos (resultadosRev).
  return { revs: revs.filter((r) => validas.has(r.id)), hallazgos, resultados, resultadosRev, fotos, fotosError };
}

export function pestanasMP(d: MPDatos | null): Pestana[] {
  if (!d) return [];
  const revs = new Map<string, Fila>(d.revs.map((r) => [r.id, r]));
  const rev = (f: Fila): Fila => revs.get(f.revision_id) || {};
  const mes = (r: Fila) => MESES[(Number(r.mes) || 1) - 1];
  const puntaje = (nc: number) => Math.max(0, 100 - 0.5 * nc);  // igual que fn_mp_puntaje

  const totales = new Map<string, { n: number; obs: number; nc: number }>();
  d.resultadosRev.forEach((f) => {
    const t = totales.get(f.revision_id) || { n: 0, obs: 0, nc: 0 };
    t.n += Number(f.total_ot); t.obs += Number(f.n_obs); t.nc += Number(f.n_nc);
    totales.set(f.revision_id, t);
  });
  const tot = (f: Fila) => totales.get(f.id) || { n: 0, obs: 0, nc: 0 };

  const colsRev: Col[] = [
    TX('codigo', 'Código'), ['Mes', (f) => mes(f)], NU('anio', 'Año', 0), TX('hoja', 'Hoja'), TX('archivo', 'Archivo'),
    TX('fecha_revision', 'Fecha revisión'), TX('revisor', 'Revisor'),
    ['Estado', (f) => f.estado === 'cerrada' ? 'Cerrada' : 'En curso'],
    ['# OT', (f) => tot(f).n], ['Observaciones', (f) => tot(f).obs], ['No conformidades', (f) => tot(f).nc],
    ['Resultado %', (f) => puntaje(tot(f).nc)], TS('cerrada_en', 'Cerrada'), TS('actualizado_en', 'Actualizado'),
  ];

  // Formato del correo: una fila por no conformidad y otra por observación.
  const filasHall: Fila[] = [];
  for (const [k, tipo] of [['no_conformidad', 'No conformidad'], ['observacion', 'Observación']]) {
    d.hallazgos.forEach((o) => { if (o[k]) filasHall.push({ ...o, _tipo: tipo, _detalle: o[k] }); });
  }
  const colsHall: Col[] = [
    ['Código revisión', (f) => txt(rev(f).codigo)], ['Mes', (f) => mes(rev(f))], ['Año', (f) => rev(f).anio ?? ''],
    ['Fecha', (f) => txt(f.fecha_hallazgo)], ['Hallazgo', (f) => f._tipo], ['Detalle', (f) => seguro(f._detalle)],
    ['OT', (f) => seguro(f.num_ot)], ['Planta', (f) => seguro(f.planta)], ['Supervisor', (f) => seguro(f.responsable)],
    ['Sub equipo', (f) => seguro(f.sub_equipo)], ['Descripción OT', (f) => seguro(f.descripcion)],
    ...[0, 1, 2].map((i) => [i ? `Foto ${i + 1}` : 'Foto', (f: Fila) => imagen(d.fotos.get(((f.fotos || []) as string[])[i]))] as Col),
    ['Registrado por', (f) => seguro(f.revisado_nombre)], TS('revisado_en', 'Actualizado'),
  ];

  const colsRes: Col[] = [
    TX('codigo', 'Código'), ['Mes', (f) => mes(f)], NU('anio', 'Año', 0),
    ['Estado', (f) => f.estado === 'cerrada' ? 'Cerrada' : 'En curso'],
    TX('responsable', 'Encargado'), TX('plantas', 'Plantas'), NU('total_ot', '# OT', 0), NU('n_obs', 'Observaciones', 0),
    NU('n_nc', 'No conformidades', 0), NU('resultado', 'Resultado %', 1),
  ];

  return [
    { titulo: 'PM_Revisiones', valores: tabla(colsRev, d.revs) },
    { titulo: 'PM_Hallazgos', valores: tabla(colsHall, filasHall), formulas: true, altoFila: 90,
      anchos: [[5, 360], [10, 260], [11, 120], [12, 120], [13, 120]] },
    { titulo: 'PM_Resultados', valores: tabla(colsRes, d.resultados) },
  ];
}

/* ------------------------------------------------------------ Satisfacción del cliente interno */
type SCIDatos = { bd: Fila[]; resultados: Fila[] };

export async function leerSCI(sb: SupabaseClient, F: Rango, X: Filtros): Promise<SCIDatos> {
  const [bd, resultados] = await Promise.all([leerRpc(sb, 'fn_sci_bd'), leerRpc(sb, 'fn_sci_resultados')]);
  return { bd: bd.filter((f) => enRango(F, f.fecha) && pasa(X.planta, f.planta)),
    resultados: resultados.filter((f) => enRango(F, f.fecha) && pasa(X.planta, f.planta)) };
}

export function pestanasSCI(d: SCIDatos | null): Pestana[] {
  if (!d) return [];
  const sug = new Map<string, Fila>(d.resultados.map((f) => [f.codigo, f]));
  const origen = (f: Fila) => f.origen === 'app' ? 'App' : 'Excel';
  // Mismo formato largo que la BD de Power BI (una fila por ítem) + sugerencias de la encuesta.
  const colsBD: Col[] = [
    NU('semana', 'Semana', 0), TX('campana', 'Campaña'), TX('cultivo', 'Cultivo'), TX('planta', 'Planta'), TX('fecha', 'Fecha'),
    TX('area_evaluada', 'Área evaluada'), TX('area_evaluadora', 'Área evaluadora'), TX('sub_area', 'Sub área'),
    TX('grupo_evaluador', 'Grupo evaluador'), TX('cargo', 'Cargo'), NU('item', 'Items', 0), TX('pregunta', 'Pregunta'),
    TX('criterio', 'Criterio'), TX('respuesta', 'Respuesta'), NU('puntaje_item', 'Puntaje ítem', 3),
    NU('resultado_encuesta', 'Resultado encuesta', 4), TX('codigo', 'Código'), ['Origen', origen],
    ['Aspectos valorados', (f) => txt((sug.get(f.codigo) || {}).aspectos_valorados)],
    ['Aspectos por mejorar', (f) => txt((sug.get(f.codigo) || {}).aspectos_mejorar)],
    ['Recomendaciones', (f) => txt((sug.get(f.codigo) || {}).recomendaciones)],
  ];
  const colsRes: Col[] = [
    TX('codigo', 'Código'), TX('fecha', 'Fecha'), NU('semana', 'Semana', 0), TX('cultivo', 'Cultivo'), TX('campana', 'Campaña'),
    TX('area_evaluada', 'Área evaluada'), TX('area_evaluadora', 'Área evaluadora'), TX('sub_area', 'Sub área'), TX('planta', 'Planta'),
    TX('grupo', 'Grupo evaluador'), TX('cargo', 'Cargo'), TX('evaluador', 'Evaluador'),
    NU('p_atencion', 'Atención y trato %', 2), NU('p_tiempo', 'Tiempo de respuesta %', 2), NU('p_comunicacion', 'Comunicación %', 2),
    NU('p_calidad', 'Calidad de servicio %', 2), NU('resultado', 'Resultado %', 2),
    TX('aspectos_valorados', 'Aspectos valorados'), TX('aspectos_mejorar', 'Aspectos por mejorar'), TX('recomendaciones', 'Recomendaciones'),
    ['Origen', origen], TX('archivo', 'Archivo'), TS('creado_en', 'Registrado'),
  ];
  return [
    { titulo: 'SCI_BD', valores: tabla(colsBD, d.bd) },
    { titulo: 'SCI_Resultados', valores: tabla(colsRes, d.resultados) },
  ];
}

/* ------------------------------------------------------------ Estudio de cosechador TOP (campo/estudio-top)
 * Las mismas hojas que el Excel del módulo (reporte.js), en formato de base de datos: una fila por
 * evaluación, toma de tiempo, verificación de estándar, postura REBA, respuesta ergonómica y encuesta.
 * Solo evaluaciones no anuladas. Las duraciones van como duración de Sheets ([m]:ss). */
type TopDatos = { evals: Fila[]; tiempos: Fila[]; cump: Fila[]; reba: Fila[]; ergo: Fila[]; enc: Fila[]; acts: Fila[]; items: Fila[]; props: Fila[] };

export async function leerTop(sb: SupabaseClient, F: Rango, X: Filtros): Promise<TopDatos> {
  // El fundo es de la evaluación: las tablas hijas siguen a las evaluaciones que quedan.
  const evals = filtrar(await leerTodo(sb, 'top_evaluaciones', [['fecha', true], ['codigo', true], ['id', true]], fRangoFecha(F, 'fecha')),
    X.fundo, (e) => e.fundo);
  // Con rango o fundo: solo las tablas hijas de esas evaluaciones (no se baja todo para filtrar después).
  const idsEv = evals.filter((e) => !e.anulada).map((e) => String(e.id));
  const hijas = (t: string, orden: [string, boolean][]) =>
    conRango(F) || X.fundo ? leerPorIds(sb, t, 'evaluacion_id', idsEv, orden) : leerTodo(sb, t, orden);
  // Orden único en cada tabla (desempate por id / ronda): al paginar de 1000 en 1000 no se salta ni repite filas.
  const [tiempos, cump, reba, ergo, enc, acts, items, props] = await Promise.all([
    hijas('top_tiempos', [['inicio', true], ['id', true]]),
    hijas('top_cumplimiento', [['evaluacion_id', true], ['item_id', true], ['ronda', true]]),
    hijas('top_reba', [['creado_en', true], ['id', true]]),
    hijas('top_ergonomia', [['evaluacion_id', true]]),
    hijas('top_encuestas', [['creado_en', true], ['evaluacion_id', true]]),
    leerTodo(sb, 'top_actividades', [['orden', true]]),
    leerTodo(sb, 'top_estandar_items', [['orden', true]]),
    leerTodo(sb, 'top_propuestas', [['creado_en', true], ['id', true]]),
  ]);
  const vivas = evals.filter((e) => !e.anulada);
  const ids = new Set(vivas.map((e) => e.id));
  const de = (l: Fila[]) => l.filter((x) => ids.has(x.evaluacion_id));
  return { evals: vivas, tiempos: de(tiempos), cump: de(cump), reba: de(reba), ergo: de(ergo), enc: de(enc), acts, items, props };
}

const TOP_CLASES: Record<string, string> = { productiva: 'Productiva', soporte: 'Soporte necesario', espera: 'Espera / eliminable', personal: 'Personal' };
const TOP_MUERTO = 20;
/** Checklist ergonómico (TOP.ERGO de datos.js): [sección, N°, pregunta, respuesta desfavorable]. */
const TOP_ERGO: [string, string, string, string][] = [
  ['1. Puesto de trabajo', '1.1', 'Es adecuada la distancia entre sus ojos y el trabajo que realiza', 'NO'],
  ['1. Puesto de trabajo', '1.2', 'Tiene espacio suficiente para variar la posición de piernas y rodillas', 'NO'],
  ['1. Puesto de trabajo', '1.3', 'Puede apoyar los brazos', 'NO'],
  ['1. Puesto de trabajo', '1.4', 'La altura de la herramienta, ¿es la adecuada a su estatura?', 'NO'],
  ['1. Puesto de trabajo', '1.5', 'Levanta pesos superiores a 3 kg en su puesto de trabajo', 'SI'],
  ['1. Puesto de trabajo', '1.6', 'En general, ¿dispone de espacio suficiente para realizar su trabajo con holgura?', 'NO'],
  ['1. Puesto de trabajo', '1.7', 'Al finalizar la jornada laboral, ¿se siente cansado?', 'SI'],
  ...([['2.1', 'Nuca'], ['2.2', 'Hombro izquierdo'], ['2.3', 'Hombro derecho'], ['2.4', 'Brazo y antebrazo izquierdo'], ['2.5', 'Brazo y antebrazo derecho'],
    ['2.6', 'Parte superior de la espalda'], ['2.7', 'Mano y muñeca izquierda'], ['2.8', 'Mano y muñeca derecha'], ['2.9', 'Parte baja de la espalda'],
    ['2.10', 'Posaderas'], ['2.11', 'Muslos'], ['2.12', 'Piernas'], ['2.13', 'Tobillos']] as [string, string][])
    .map(([n, t]): [string, string, string, string] => ['2. Síntomas debidos a la postura', n, t, 'SI']),
  ['3. Fatiga física', '3.1', '¿A su capacidad física?', 'NO'], ['3. Fatiga física', '3.2', '¿A la temperatura ambiental?', 'NO'],
  ['3. Fatiga física', '3.3', '¿A su edad?', 'NO'], ['3. Fatiga física', '3.4', '¿A su entrenamiento?', 'NO'],
  ['3. Fatiga física', '3.5', '¿Existen pausas establecidas?', 'NO'],
  ['8. Traumatismos repetidos', '8.1', 'Pesadez, calambres, pinchazos u hormigueo en una o ambas manos', 'SI'],
  ['8. Traumatismos repetidos', '8.2', 'Hinchazón o molestias en algún antebrazo o codo', 'SI'],
  ['8. Traumatismos repetidos', '8.3', 'Molestias o quemazón en los hombros', 'SI'],
  ['8. Traumatismos repetidos', '8.4', 'Alguna alteración le ha hecho despertar mientras dormía', 'SI'],
  ['8. Traumatismos repetidos', '8.5.1', 'Las molestias aparecen por la mañana', 'SI'],
  ['8. Traumatismos repetidos', '8.5.2', 'Las molestias aparecen por la tarde', 'SI'],
  ['8. Traumatismos repetidos', '8.5.3', 'Las molestias aparecen por la tarde - noche', 'SI'],
  ['8. Traumatismos repetidos', '8.5.4', 'Las molestias aparecen por la noche', 'SI'],
];
const TOP_MOMENTOS = ['Mañanas', 'Tardes', 'Noche', 'Varía según los días', 'Constantemente'];
/** Opciones de la encuesta (ENC.OP de encuesta.js). */
const TOP_ENC: Record<string, [unknown, string][]> = {
  presentaciones: [['GRANEL', 'Granel'], ['JARRA', 'Jarra'], ['AMBAS', 'Ambas']],
  momento: [['ALMUERZO', 'Almuerzo'], ['FIN', 'Fin de jornada'], ['OTRO', 'Otro']],
  p1: [['<1', 'Menos de 1 campaña'], ['1-2', '1 a 2 campañas'], ['3-5', '3 a 5 campañas'], ['>5', 'Más de 5 campañas']],
  p3: [['SI', 'Sí'], ['PARTE', 'En parte'], ['NO', 'No']],
  p4: [['GRANEL', 'Granel'], ['JARRA', 'Jarra'], ['IGUAL', 'Igual en ambas'], ['NA', 'No aplica (solo trabaja una)']],
  p6: [[1, 'Esperar envases o bandejas'], [2, 'Traslados'], [3, 'Uso del tamiz'], [4, 'Calidad de la fruta'],
    [6, 'Indicaciones del supervisor'], [7, 'Calor'], [8, 'Otro']],
  p8: [['CAPACITACION', 'Capacitación de la empresa'], ['COMPANERO', 'Un compañero'], ['CUENTA', 'Por mi cuenta'], ['OTRA', 'Otra campaña o empresa']],
};
const encTxt = (k: string, v: unknown) => (TOP_ENC[k] || []).find((o) => String(o[0]) === String(v))?.[1] ?? txt(v);
const siNo = (v: unknown) => v ? 'Sí' : '';
const segDur = (s: unknown) => (s === null || s === undefined || s === '') ? '' : Math.round(Number(s)) / 86400;

export function pestanasTop(d: TopDatos | null): Pestana[] {
  if (!d) return [];
  const ev = new Map<string, Fila>(d.evals.map((e) => [e.id, e]));
  const act = new Map<number, Fila>(d.acts.map((a) => [Number(a.id), a]));
  const item = new Map<number, Fila>(d.items.map((i) => [Number(i.id), i]));
  // Columnas comunes de la evaluación (como colsBase del Excel del módulo).
  const B: Col[] = [
    ['Código', (f) => txt(ev.get(f.evaluacion_id)?.codigo)], ['Fecha', (f) => txt(ev.get(f.evaluacion_id)?.fecha)],
    ['Cosechador', (f) => txt(ev.get(f.evaluacion_id)?.cosechador)], ['DNI', (f) => txt(ev.get(f.evaluacion_id)?.dni)],
    ['Fundo', (f) => txt(ev.get(f.evaluacion_id)?.fundo)], ['Lote', (f) => txt(ev.get(f.evaluacion_id)?.lote)],
    ['Material', (f) => txt(ev.get(f.evaluacion_id)?.material)], ['Estándar', (f) => txt(ev.get(f.evaluacion_id)?.presentacion)],
    ['Variedad', (f) => txt(ev.get(f.evaluacion_id)?.variedad)], ['Líder', (f) => txt(ev.get(f.evaluacion_id)?.lider)],
  ];

  // Evaluaciones: una fila por cosechador y día, con su jornada repartida por clase de actividad.
  const porEval = new Map<string, Fila[]>();
  d.tiempos.forEach((t) => { const l = porEval.get(t.evaluacion_id) || []; l.push(t); porEval.set(t.evaluacion_id, l); });
  const cumpN = new Map<string, Fila[]>();
  d.cump.forEach((c) => { const l = cumpN.get(c.evaluacion_id) || []; l.push(c); cumpN.set(c.evaluacion_id, l); });
  const rebaN = new Map<string, Fila[]>();
  d.reba.forEach((r) => { const l = rebaN.get(r.evaluacion_id) || []; l.push(r); rebaN.set(r.evaluacion_id, l); });
  const encIds = new Set(d.enc.map((x) => x.evaluacion_id));
  const ergoIds = new Set(d.ergo.map((x) => x.evaluacion_id));
  const evFilas = d.evals.map((e) => {
    const tt = porEval.get(e.id) || [];
    const tot: Record<string, number> = { productiva: 0, soporte: 0, espera: 0, personal: 0 };
    let muerto = 0;
    tt.forEach((t) => {
      const s = Number(t.duracion_seg) || 0, a = act.get(Number(t.actividad_id));
      if (Number(t.actividad_id) === TOP_MUERTO) muerto += s;
      if (a && tot[a.clase] !== undefined) tot[a.clase] += s;
    });
    const total = Object.values(tot).reduce((a, b) => a + b, 0);
    const cc = (cumpN.get(e.id) || []).filter((c) => c.resultado === 'C' || c.resultado === 'NC');
    const rr = rebaN.get(e.id) || [];
    const jornada = e.jornada_inicio && e.jornada_fin ? (Date.parse(e.jornada_fin) - Date.parse(e.jornada_inicio)) / 1000 : null;
    return { ...e, evaluacion_id: e.id, _jornada: jornada, _muerto: muerto, _tot: tot, _total: total,
      _pct: total ? Math.round(tot.productiva / total * 1000) / 10 : '', _tomas: tt.length,
      _cump: cc.length ? Math.round(cc.filter((c) => c.resultado === 'C').length / cc.length * 1000) / 10 : '',
      _nCump: (cumpN.get(e.id) || []).length, _nReba: rr.length,
      _rebaMax: rr.length ? Math.max(...rr.map((r) => Number(r.puntaje_final) || 0)) : '',
      _ergo: ergoIds.has(e.id) ? 'Sí' : '', _enc: encIds.has(e.id) ? 'Sí' : '' };
  });
  const colsEval: Col[] = [...B, TX('labor', 'Labor'), TX('herramienta', 'Herramienta'), TX('evaluador_txt', 'Evaluador'),
    TS('jornada_inicio', 'Inicio jornada'), TS('jornada_fin', 'Fin jornada'),
    ['Jornada (min:seg)', (f) => segDur(f._jornada), 'dur'], ['Tiempo muerto (min:seg)', (f) => segDur(f._muerto), 'dur'],
    ...Object.keys(TOP_CLASES).map((c): Col => [TOP_CLASES[c] + ' (min:seg)', (f) => segDur(f._tot[c]), 'dur']),
    ['Total medido (min:seg)', (f) => segDur(f._total), 'dur'], ['% productivo', (f) => f._pct], ['Tomas de tiempo', (f) => f._tomas],
    ['Verificaciones de estándar', (f) => f._nCump], ['% cumplimiento', (f) => f._cump], ['Posturas REBA', (f) => f._nReba],
    ['REBA máximo', (f) => f._rebaMax], ['Checklist ergonómico', (f) => f._ergo], ['Encuesta', (f) => f._enc],
    TX('observaciones', 'Observaciones'), TS('creado_en', 'Registrado'), TS('actualizado_en', 'Actualizado')];

  const colsTiempos: Col[] = [...B,
    ['Actividad', (f) => txt(act.get(Number(f.actividad_id))?.nombre)],
    ['Clase', (f) => TOP_CLASES[act.get(Number(f.actividad_id))?.clase] || ''],
    TS('inicio', 'Inicio'), TS('fin', 'Fin'), ['Duración (min:seg)', (f) => segDur(f.duracion_seg), 'dur'], NU('duracion_seg', 'Duración (s)', 0), NU('envases', 'Envases'), TX('nota', 'Nota')];

  const colsCump: Col[] = [...B, NU('ronda', 'Ronda', 0),
    ['Tipo', (f) => txt(item.get(Number(f.item_id))?.tipo)], ['Presentación', (f) => txt(item.get(Number(f.item_id))?.presentacion)],
    ['N°', (f) => txt(item.get(Number(f.item_id))?.numero)], ['Ítem', (f) => txt(item.get(Number(f.item_id))?.descripcion)],
    ['Resultado', (f) => ({ C: 'Cumple', NC: 'No cumple', NA: 'No aplica' } as Record<string, string>)[f.resultado] || ''],
    TX('practica_top', 'Cómo lo hace el TOP'), TX('observacion', 'Observación'), ['Fotos', (f) => (f.fotos || []).length]];

  const colsReba: Col[] = [...B, ['Actividad', (f) => txt(act.get(Number(f.actividad_id))?.nombre)], TX('momento', 'Momento'),
    NU('cuello', 'Cuello', 0), ['Cuello +1', (f) => siNo(f.cuello_mod)], NU('tronco', 'Tronco', 0), ['Tronco +1', (f) => siNo(f.tronco_mod)],
    NU('piernas', 'Piernas', 0), NU('piernas_mod', 'Piernas +', 0), NU('carga', 'Carga', 0), ['Brusca +1', (f) => siNo(f.carga_brusca)],
    NU('brazo', 'Brazo', 0), ['Hombro +1', (f) => siNo(f.brazo_elevado)], ['Apoyo −1', (f) => siNo(f.brazo_apoyo)], NU('antebrazo', 'Antebrazo', 0),
    NU('muneca', 'Muñeca', 0), ['Muñeca +1', (f) => siNo(f.muneca_mod)], NU('agarre', 'Agarre', 0),
    ['Estática', (f) => siNo(f.act_estatica)], ['Repetitiva', (f) => siNo(f.act_repetitiva)], ['Inestable', (f) => siNo(f.act_inestable)],
    NU('tabla_a', 'Tabla A', 0), NU('puntaje_a', 'Puntaje A', 0), NU('tabla_b', 'Tabla B', 0), NU('puntaje_b', 'Puntaje B', 0),
    NU('puntaje_c', 'Puntaje C', 0), NU('puntaje_final', 'REBA final', 0), TX('riesgo', 'Riesgo'), TX('observacion', 'Observación'),
    ['Fotos', (f) => (f.fotos || []).length], TS('creado_en', 'Registrado')];

  // Ergonomía en formato largo: una fila por pregunta respondida (más fácil de pivotear que 40 columnas).
  const ergoFilas: Fila[] = [];
  d.ergo.forEach((g) => {
    const r = g.respuestas || {}, dol = g.dolor || {};
    TOP_ERGO.forEach(([sec, n, t, malo]) => {
      if (r[n] === undefined || r[n] === null || r[n] === '') return;
      ergoFilas.push({ evaluacion_id: g.evaluacion_id, _sec: sec, _n: n, _t: t,
        _r: ({ SI: 'Sí', NO: 'No', NS: 'NS/NC' } as Record<string, string>)[r[n]] || txt(r[n]), _malo: r[n] === malo ? 'Sí' : 'No',
        _mom: (dol[n] || []).map((m: number) => TOP_MOMENTOS[m - 1] || '').filter(Boolean).join(', ') });
    });
  });
  const colsErgo: Col[] = [...B, ['Sección', (f) => f._sec], ['N°', (f) => f._n], ['Pregunta', (f) => f._t], ['Respuesta', (f) => f._r],
    ['Desfavorable', (f) => f._malo], ['Momento del dolor', (f) => f._mom]];

  const R = (f: Fila) => (f.respuestas || {}) as Fila;
  const colsEnc: Col[] = [...B, ['Aceptó', (f) => f.acepto ? 'Sí' : 'No'], ['Presentaciones', (f) => encTxt('presentaciones', R(f).presentaciones)],
    ['Momento', (f) => R(f).momento === 'OTRO' ? txt(R(f).momento_otro || 'Otro') : encTxt('momento', R(f).momento)],
    ['1 Campañas', (f) => encTxt('p1', R(f).p1)], ['2 Cómo trabaja la planta', (f) => txt(R(f).p2)],
    ['3 Distinto a capacitación', (f) => encTxt('p3', R(f).p3)], ['3 ¿En qué?', (f) => txt(R(f).p3_que)],
    ['4 Rinde más en', (f) => encTxt('p4', R(f).p4)], ['5 Granel', (f) => txt(R(f).p5_granel)], ['5 Jarra', (f) => txt(R(f).p5_jarra)],
    ...[0, 1, 2].map((i): Col => ['6 Tiempo perdido ' + (i + 1) + 'º', (f) => { const v = (R(f).p6 || [])[i]; return v ? encTxt('p6', v) : ''; }]),
    ['6 Otro', (f) => txt(R(f).p6_otro)], ['7 Cómo lo resuelve', (f) => txt(R(f).p7)], ['8 Cómo aprendió', (f) => encTxt('p8', R(f).p8)],
    ['9 Truco', (f) => txt(R(f).p9)], ['10 Qué cambiaría', (f) => txt(R(f).p10)], ['Observaciones', (f) => txt(R(f).obs)], TS('actualizado_en', 'Actualizado')];

  const ESTADOS: Record<string, string> = { borrador: 'Borrador', aprobada: 'Aprobada', descartada: 'Descartada' };
  const colsProp: Col[] = [NU('id', 'N°', 0), ['Estado', (f) => ESTADOS[f.estado] || txt(f.estado)], TX('ambito', 'Ámbito'), TX('tipo', 'Tipo'),
    ['Presentación', (f) => txt(f.presentacion) || 'Ambas'],
    ['Actual', (f) => txt(f.texto_actual) || txt(act.get(Number(f.actividad_id))?.nombre)], TX('texto_propuesto', 'Propuesto'),
    ['Tiempo estándar (min:seg)', (f) => segDur(f.tiempo_estandar_seg), 'dur'], TX('sustento', 'Sustento'),
    TS('creado_en', 'Creada'), TS('aprobado_en', 'Aprobada el')];

  const p = (titulo: string, cols: Col[], filas: Fila[]): Pestana => ({ titulo, valores: tabla(cols, filas), duraciones: columnasDuracion(cols) });
  return [
    p('TOP_Evaluaciones', colsEval, evFilas),
    p('TOP_Tiempos', colsTiempos, d.tiempos),
    p('TOP_Estandares', colsCump, d.cump),
    p('TOP_REBA', colsReba, d.reba),
    p('TOP_Ergonomia', colsErgo, ergoFilas),
    p('TOP_Encuesta', colsEnc, d.enc),
    p('TOP_Propuestas', colsProp, d.props),
  ];
}

/* ------------------------------------------------------------ Tiempo de ciclo Uva (APK + Integra + Planta)
 * Misma estructura que la hoja «Registros» / «Etapas» del Apps Script de la APK (Code.gs: BASE + BD + EXTRA,
 * mismas columnas y orden) + columnas de planta al final. Solo van los registros de Integra (campo y planta)
 * y los de la APK que Planta continuó (ámbito «Ciclo completo», mismo ID): los demás de la APK ya están en su
 * hoja. En el dashboard: Registros de la APK + UVA_Registros; si un ID está en ambas, vale el de UVA_Registros.
 * Fechas y horas van como números de fecha de Sheets (hora de Lima), igual que las escribe el Apps Script. */
type UvaDatos = { filas: Fila[]; traslados: Fila[] };

export async function leerUva(sb: SupabaseClient, parametros: Record<string, string>, F: Rango, X: Filtros): Promise<UvaDatos> {
  const rango = fRangoFecha(F, 'fecha');
  // Las eliminadas no se bajan (la tabla trae el JSON completo de cada pallet).
  const todas = await leerTodo(sb, 'uva_ciclos', [['fecha', true], ['creado_en', true], ['id', true]],
    (q) => (rango ? rango(q) : q).not('eliminado', 'is', true));
  // Fundo y planta con los mismos valores que salen en las columnas FUNDO / PLANTA (pestanasUva).
  const filas = todas.filter((f) => !f.eliminado && (f.origen !== 'apk' || f.vinculado) &&
    pasa(X.fundo, fundoUva(f)) && pasa(X.planta, plantaUva(f)));
  let traslados: Fila[] = [];
  try { traslados = JSON.parse(parametros.UVA_CONFIG || '{}').traslados || []; } catch (_) { /* sin estándares */ }
  return { filas, traslados };
}

/** ISO → número de fecha de Sheets en hora de Lima (UTC−5, sin horario de verano). */
const serialFH = (v: unknown) => {
  if (v === null || v === undefined || v === '') return '';
  const t = Date.parse(String(v));
  return isNaN(t) ? '' : (t - 5 * 3600e3) / 864e5 + 25569;
};
const serialF = (v: unknown) => {
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 + 25569 : '';
};
const vNum = (v: unknown) => (v === null || v === undefined || v === '' || isNaN(Number(v))) ? (v ?? '') : Number(v);
const MU = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().toUpperCase();

/** Estándar más específico (fundo > planta > zona), igual que estandarDe_ de Code.gs. */
function estandarUva(lista: Fila[], zona: string, fundo: string, planta: string): number | null {
  let mejor: number | null = null, n = -1;
  for (const t of lista) {
    const z = MU(t.zona), f = MU(t.fundo), p = MU(t.planta);
    if ((z && z !== zona) || (f && f !== fundo) || (p && p !== planta) || !(Number(t.min) > 0)) continue;
    const k = (f ? 4 : 0) + (p ? 2 : 0) + (z ? 1 : 0);
    if (k > n) { n = k; mejor = Number(t.min); }
  }
  return mejor;
}

/** Comentario de Arándano que va a la derecha de cada tramo en Ciclos_BD (v18). */
export const OBS_TRAMO: Record<string, string> = {
  t_cosecha: 'obs_cosecha', t_jabero: 'obs_jaba', t_estadia_cs: 'obs_cs', t_carga_moto: 'obs_moto',
  t_traslado_ca: 'obs_traslado_ca', t_descarga_ca: 'obs_jabas_2', t_estadia_ca: 'obs_ca',
  t_carga_camion: 'obs_camion', t_traslado_planta: 'obs_traslado_planta',
};

const UVA_BASE = ['ID', 'Registrado por', 'Equipo'];
const UVA_BD = ['SEMANA', 'FECHA', 'CAMPAÑA', 'ZONA', 'FUNDO', 'LOTE', 'SUBLOTE', 'PASADA', 'COLOR', 'VARIEDAD', 'GRUPO',
  'INICIO COSECHA', 'FIN COSECHA', 'T. Cosecha', 'Comentario cosecha', 'T. espera traslado de jaba', 'INICIO TRASLADO DE JABA', 'FIN TRASLADO DE JABA', 'T. traslado jaba a pallet', 'Comentario traslado jaba a pallet',
  'INICIO ARMADO PALLET', 'FIN ARMADO PALLET', 'N° JABAS', 'T. armado pallet', 'Comentario armado pallet', 'T. espera lecturado', 'INICIO LECTURADO', 'FIN LECTURADO', 'T. Lecturado', 'Comentario lecturado',
  'T. espera enzunchado', 'INICIO ENZUNCHADO', 'FIN ENZUNCHADO', 'T. enzunchado', 'Comentario enzunchado', 'N° de zunchos', 'T. espera portabin', 'INICIO PORTABIN', 'FIN PORTABIN', 'T. portabin', 'Comentario portabin',
  'T. espera carga', 'Placa de camión', 'INICIO CARGA', 'FIN CARGA', 'T. carga', 'Comentario carga', 'N° pallet totales', 'N° de pallet cargados', 'T. espera traslado',
  'T. CONFORMACIÓN DE CARGA', 'INICIO TRASLADO', 'FIN TRASLADO', 'T. traslado', 'Comentario traslado', 'PLANTA'];
const UVA_EXTRA = ['T. CICLO TOTAL', 'Meta ciclo (min)', 'En meta', 'Atípico', 'Min. esperas', 'Etapa más lenta', 'Mayor espera antes de', 'Pallet',
  'Observación', 'Creado', 'Modificado', 'Recibido', 'Estado', 'Etapa actual', 'Situación', 'Desde',
  'Ámbito', 'Permisos (perfil · versión)', 'Trazabilidad permisos', 'Estándar traslado (min)', 'Traslado sobre estándar'];
const UVA_PLANTA = ['Origen', 'HORA LLEGADA CAMIÓN', 'HORA RECEPCIÓN', 'T. espera recepción', 'Comentario espera recepción', 'INICIO DESCARGA',
  'T. espera descarga', 'Comentario espera descarga', 'FIN DESCARGA', 'T. descarga', 'Comentario descarga', 'INICIO ABASTECIMIENTO',
  'T. espera abastecimiento', 'Comentario espera abastecimiento', 'LÍNEA ABASTECIMIENTO', 'PLANTA RECEPCIÓN',
  'T. EN PLANTA', 'T. fin carga → llegada planta', 'Comentario llegada a planta', 'T. CICLO COMPLETO', 'Registrado en planta por', 'Observación planta'];
/** Datos de la etapa Carga (desde 0057, al final para no mover las columnas del dashboard). */
const UVA_CARGA = ['N° pallets cargados (carga)', 'N° pallets total (carga)', 'Último en editar'];
/** Origen de la llegada (desde 0063). Los comentarios van a la derecha de cada «T.» (v18). */
const UVA_NOTAS = ['Llegada marcada por', 'Llegada tomada del ciclo'];
const UVA_ETAPAS = ['Semana', 'Fecha', 'Zona', 'Fundo', 'Lote', 'Variedad', 'Grupo', 'Planta', 'Estado', 'N°', 'Etapa', 'Inicio', 'Fin',
  'Minutos', 'Espera previa (min)', 'Meta (min)', 'En meta', 'Causa de demora', 'Comentario', 'Hora editada', 'Recibido'];
/** Marcas de planta como «etapas» 9…13 de la hoja Etapas: [nombre, desde, hasta, tramo, clave de detalle]. */
const UVA_ETAPAS_PLANTA: [string, string, string, string, string][] = [
  ['Llegada del camión a planta', 'fin_carga', 'hora_llegada', 't_llegada_desde_carga', 'lleg'],
  ['Espera de recepción', 'hora_llegada', 'hora_recepcion', 't_espera_recepcion', 'rec'],
  ['Espera de descarga', 'hora_recepcion', 'ini_descarga', 't_espera_descarga', 'idesc'],
  ['Descarga', 'ini_descarga', 'fin_descarga', 't_descarga', 'fdesc'],
  ['Espera de abastecimiento a línea', 'fin_descarga', 'ini_abastecimiento', 't_espera_abastecimiento', 'abast'],
];

/** Casa Chica (Villacurí): mismas columnas y orden de «BD - TIEMPO DE CICLO CASA CHICA.xlsx». */
const UVA_CCH = ['SEMANA', 'FECHA', 'CAMPAÑA', 'ZONA', 'FUNDO', 'SECTOR', 'LOTE', 'SUBLOTE', 'PASADA', 'COLOR', 'VARIEDAD', 'GRUPO', '# DE PALLET',
  'INICIO COSECHA', 'FIN COSECHA', 'T. Cosecha', 'COMENTARIOS COSECHA',
  'T. espera traslado de jaba', 'INICIO TRASLADO DE JABA', 'FIN TRASLADO DE JABA', 'T. TRASLADO', 'COMENTARIOS TRASLADO', 'T. traslado jaba a pallet',
  'INICIO ARMADO PALLET', 'FIN ARMADO PALLET', 'T. ARMADO DE PALLET', 'N° JABAS', 'COMENTARIOS ARMADO',
  'T. espera enzunchado', 'INICIO ENZUNCHADO', 'FIN ENZUNCHADO', 'T. ENZUNCHADO', '# DE ZUNCHOS', 'COMENTARIOS ENZUNCHADO',
  'T. espera portabin', 'INICIO PORTABIN', 'FIN PORTABIN', 'T. PORTABIN', '# DE PALLET2', '# pallets cargados', '# total de pallets', 'COMENTARIOS PORTABIN',
  'T. espera lecturado', 'INICIO LECTURADO', 'FIN LECTURADO', 'T. LECTURADO', '# jabas lecturadas', 'COMENTARIOS LECTURADO',
  'T. espera remontado', 'INICIO REMONTADO', 'FIN REMONTADO', 'T. REMONTADO', '# de jabas remontadas', '# total de jabas', 'COMENTARIOS REMONTADO',
  'T. espera enzunchado CA', 'INICIO ENZUNCHADO CA', 'FIN DE ENZUNCHADO CA', 'T. ENZUNCHADO CA', '# DE ZUNCHOS CA', 'COMENTARIOS ENZUNCHADO CA',
  'T. espera de carga', 'INICIO DE CARGA', 'FIN DE CARGA', 'T. CARGA', 'N° pallet totales', 'N° de pallet cargados', 'COMENTARIOS DE CARGA',
  'T. espera traslado', 'T. CONFORMACIÓN DE CARGA', 'INICIO TRASLADO', 'FIN TRASLADO', 'T. TRASLADO A PLANTA', 'COMENTARIO TRASLADO', 'PLANTA'];
/** Orden de las etapas (por su número fijo n) en Casa Chica; en los demás fundos n ya es el orden. */
const ORDEN_CCH = [1, 2, 3, 5, 6, 4, 9, 10, 7, 8];
const esCasaChica = (f: Fila) => f.origen !== 'planta' && MU(f.fundo || (f.registro || {}).fundo) === 'CASA CHICA';
/** SECTOR según el lote (hoja DATOS de su BD), por si el registro no lo trae. */
const sectorCCH = (lote: unknown): string => {
  const n = Number((/^HU0*(\d+)/.exec(MU(lote)) || [])[1]);
  return n >= 20 && n <= 24 ? 'ARGELIA' : n >= 25 && n <= 31 ? 'SAN JUDAS' : n >= 32 && n <= 38 ? 'CASA CHICA' : '';
};

/** Comentario de una etapa o marca: «causa - comentario» (cada uno en su columna, junto a su «T.»). */
const notaDe = (x: Fila | undefined): string => !x ? '' :
  [x.causa, x.comentario ?? x.com].map((v) => String(v ?? '').trim()).filter(Boolean).join(' - ');

export function pestanasUva(d: UvaDatos | null): Pestana[] {
  if (!d) return [];
  const cabReg = [...UVA_BASE, ...UVA_BD, ...UVA_EXTRA, ...UVA_PLANTA, ...UVA_CARGA, ...UVA_NOTAS];
  const cabEta = [...UVA_BASE, ...UVA_ETAPAS];
  const cabCch = [...UVA_BASE, ...UVA_CCH, 'PLACA', ...UVA_EXTRA, ...UVA_PLANTA, 'Último en editar', ...UVA_NOTAS];
  const regs: unknown[][] = [cabReg];
  const cchs: unknown[][] = [cabCch];
  const etas: unknown[][] = [cabEta];
  const origenTxt = (o: string) => o === 'apk' ? 'APK' : o === 'integra' ? 'Integra' : 'Planta';
  const H = serialFH;
  for (const f of d.filas) {
    const r: Fila = f.registro || {};
    const cch = esCasaChica(f);
    const pos = (x: Fila) => cch ? ORDEN_CCH.indexOf(Number(x.n)) + 1 : Number(x.n);
    const et: Fila[] = Array.isArray(f.etapas) ? [...f.etapas].sort((a, b) => pos(a) - pos(b)) : [];
    const E = (i: number): Fila => et.find((x) => Number(x.n) === i + 1) || {};
    const zona = MU(f.zona || r.zona), fundo = MU(f.fundo || r.fundo), planta = MU(f.planta || r.planta || f.planta_destino);
    const esPlanta = f.origen === 'planta';
    const base = [f.id, esPlanta ? (f.planta_usuario || f.registrador || '') : (f.registrador || ''), esPlanta ? 'INTEGRA-PLANTA' : (f.dispositivo || '')];
    const bd = [vNum(f.semana ?? r.semana), serialF(f.fecha || r.fecha), r.campana || f.campana || '', zona, fundo, r.lote || f.lote || '', r.sublote || '',
      vNum(r.pasada), r.color || '', r.variedad || f.variedad || '', r.grupo || f.grupo || '',
      H(E(0).inicio), H(E(0).fin), vNum(E(0).minutos), notaDe(E(0)), vNum(E(1).espera), H(E(1).inicio), H(E(1).fin), vNum(E(1).minutos), notaDe(E(1)),
      H(E(2).inicio), H(E(2).fin), vNum(r.jabas), vNum(E(2).minutos), notaDe(E(2)), vNum(E(3).espera), H(E(3).inicio), H(E(3).fin), vNum(E(3).minutos), notaDe(E(3)),
      vNum(E(4).espera), H(E(4).inicio), H(E(4).fin), vNum(E(4).minutos), notaDe(E(4)), vNum(r.zunchos), vNum(E(5).espera), H(E(5).inicio), H(E(5).fin), vNum(E(5).minutos), notaDe(E(5)),
      vNum(E(6).espera), f.placa || r.placa || '', H(E(6).inicio), H(E(6).fin), vNum(E(6).minutos), notaDe(E(6)), vNum(r.palletsTot), vNum(r.palletsCarg), vNum(E(7).espera),
      vNum(r.minConformacion), H(E(7).inicio), H(E(7).fin), vNum(E(7).minutos), notaDe(E(7)), planta];
    const std = esPlanta ? null : estandarUva(d.traslados, zona, fundo, planta);
    const tTra = E(7).minutos;
    const traza = f.origen === 'integra' ? 'INTEGRA' : esPlanta ? '' :
      !r.permisosVersion ? 'SIN PERMISOS' : (r.permisosHash !== r.permisosFirma ? 'EDITADO EN EL EQUIPO' : 'OK');
    const extra = [vNum(r.minTotal), vNum(r.metaTotal), r.enMeta || '', r.atipico || '', vNum(r.minEsperas), r.lenta || '', r.mayorEspera || '', r.pallet || f.pallet || '',
      r.observacion || '', H(r.creado || f.planta_inicio), H(r.modificado || f.planta_actualizado), H(f.campo_recibido || f.planta_actualizado),
      esPlanta ? (f.estado || 'En proceso') : (r.estado || 'Cerrado'), r.etapaActual || '', r.situacion || '', H(r.desde),
      f.ambito, f.origen === 'integra' ? 'Integra' : (r.permisosVersion ? (r.permisosPerfil || 'Sin nombre') + ' · v' + r.permisosVersion : ''), traza,
      std ?? '', std && tTra !== '' && tTra !== null && tTra !== undefined ? (Number(tTra) > std ? 'Sí' : 'No') : ''];
    const det: Fila = f.planta_detalle || {};
    const pl = [origenTxt(f.origen), H(f.hora_llegada), H(f.hora_recepcion), vNum(f.t_espera_recepcion), notaDe(det.rec), H(f.ini_descarga),
      vNum(f.t_espera_descarga), notaDe(det.idesc), H(f.fin_descarga), vNum(f.t_descarga), notaDe(det.fdesc), H(f.ini_abastecimiento),
      vNum(f.t_espera_abastecimiento), notaDe(det.abast), f.linea || '', MU(f.planta_destino),
      vNum(f.t_en_planta), vNum(f.t_llegada_desde_carga), notaDe(det.lleg), vNum(f.t_ciclo_completo), f.planta_usuario || '', f.planta_obs || ''];
    const porTxt = ({ campo: 'Campo', planta: 'Planta', camion: 'Mismo camión (placa ± 30 min)' } as Record<string, string>)[f.llegada_por] || '';
    if (cch) {
      const N = (n: number) => E(n - 1);
      const hf = (n: number) => [H(N(n).inicio), H(N(n).fin), vNum(N(n).minutos)];
      const om = (k: string, n: number, t: string) => r[k] === 'Sí' ? t : notaDe(N(n));
      cchs.push([...base, vNum(f.semana ?? r.semana), serialF(f.fecha || r.fecha), r.campana || f.campana || '', zona, fundo, r.sector || sectorCCH(r.lote || f.lote),
        r.lote || f.lote || '', r.sublote || '', vNum(r.pasada), r.color || '', r.variedad || f.variedad || '', r.grupo || f.grupo || '', vNum(r.pallet || f.pallet),
        ...hf(1), notaDe(N(1)), vNum(N(2).espera), ...hf(2), notaDe(N(2)), vNum(N(2).minutos), ...hf(3), vNum(r.jabas), notaDe(N(3)),
        vNum(N(5).espera), ...hf(5), vNum(r.zunchos), notaDe(N(5)), vNum(N(6).espera), ...hf(6), vNum(r.pallet || f.pallet), vNum(r.palletsCarg), vNum(r.palletsTot), notaDe(N(6)),
        vNum(N(4).espera), ...hf(4), vNum(r.jabasLec), notaDe(N(4)),
        vNum(N(9).espera), ...hf(9), vNum(r.jabasRem), vNum(r.jabasTot), om('sinRemontado', 9, 'No se remontó este pallet'),
        vNum(N(10).espera), ...hf(10), vNum(r.zunchosCA), om('sinZunchoCA', 10, 'No se hizo el enzunchado en C.A.'),
        vNum(N(7).espera), ...hf(7), vNum(r.cargaTot), vNum(r.cargaCarg), notaDe(N(7)),
        vNum(N(8).espera), vNum(r.minConformacion), ...hf(8), notaDe(N(8)), planta,
        f.placa || r.placa || '', ...extra, ...pl, r.editadoPor || '', porTxt, f.llegada_ref || '']);
    } else {
      regs.push([...base, ...bd, ...extra, ...pl, vNum(r.cargaCarg), vNum(r.cargaTot), r.editadoPor || '',
        porTxt, f.llegada_ref || '']);
    }

    const comun = (n: unknown, etapa: string) => [...base, vNum(f.semana ?? r.semana), serialF(f.fecha || r.fecha), zona, fundo, r.lote || f.lote || '',
      r.variedad || f.variedad || '', r.grupo || f.grupo || '', planta, esPlanta ? (f.estado || '') : (r.estado || 'Cerrado'), n, etapa];
    for (const x of et) {
      etas.push([...comun(pos(x), x.etapa || ''), H(x.inicio), H(x.fin), vNum(x.minutos), vNum(x.espera), vNum(x.meta), x.enMeta || '',
        x.causa || '', x.comentario || x.com || '', x.editado || '', H(f.campo_recibido)]);
    }
    if (f.vinculado || esPlanta) {
      UVA_ETAPAS_PLANTA.forEach(([nombre, desde, hasta, tramo, k], i) => {
        const dk: Fila = det[k] || {};
        etas.push([...comun((cch ? 11 : 9) + i, nombre), H(f[desde]), H(f[hasta]), vNum(f[tramo]), '', '', '',
          dk.causa || '', dk.com || '', dk.editado ? 'Sí' : '', H(f.planta_actualizado)]);
      });
    }
  }
  const fmt = (cab: string[]): [number, string, string][] => cab.map((c, i): [number, string, string] | null => {
    if (c === 'FECHA' || c === 'Fecha') return [i, 'DATE', 'dd/mm/yyyy'];
    if (/^(INICIO|FIN|HORA) /.test(c) || c === 'Inicio' || c === 'Fin') return [i, 'TIME', 'hh:mm:ss'];
    if (['Creado', 'Modificado', 'Recibido', 'Desde'].includes(c)) return [i, 'DATE_TIME', 'dd/mm/yyyy hh:mm:ss'];
    return null;
  }).filter((x): x is [number, string, string] => !!x);
  return [
    { titulo: 'UVA_Registros', valores: regs, formatos: fmt(cabReg) },
    { titulo: 'UVA_CasaChica', valores: cchs, formatos: fmt(cabCch) },
    { titulo: 'UVA_Etapas', valores: etas, formatos: fmt(cabEta) },
  ];
}
