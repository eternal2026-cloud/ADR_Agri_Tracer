/* ============================================================================
 * sync-sheets — Espejo de auditoría: Supabase → Google Sheets.
 * La invoca pg_cron (header x-sync-token, ver migración 0007) o un admin desde
 * Configuración → Google Sheets (JWT de su sesión). Sobrescribe solo sus
 * pestañas: Ciclos_BD, ACP_BD (Arándano Campo-Planta, v19), Resumen_Semanal, Personal_Reubicacion,
 * Auditoria_Escaneos, 5S_BD, 5S_Observaciones, 5S_Resumen, PM_Revisiones,
 * PM_Hallazgos, PM_Resultados, SCI_BD, SCI_Resultados, UVA_Registros, UVA_Etapas, TOP_* (Estudio de
 * cosechador TOP: Evaluaciones, Tiempos, Estandares, REBA, Ergonomia, Encuesta, Propuestas) y Sync_Info;
 * cualquier otra pestaña de la hoja se respeta.
 * La clave de la cuenta de servicio vive en Vault, nunca en el código.
 * ==========================================================================*/
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-token',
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

function iguales(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* ------------------------------------------------------------ formato de celdas */
const FMT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const fechaHora = (v: unknown) => {
  if (!v) return '';
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? String(v) : FMT.format(d);
};
const num = (v: unknown, dec = 2) => (v === null || v === undefined || v === '') ? '' : Math.round(Number(v) * 10 ** dec) / 10 ** dec;
const txt = (v: unknown) => (v === null || v === undefined) ? '' : String(v);

type Fila = Record<string, any>;
/** Tercer elemento 'dur': la columna es una duración (ver DU). */
type Col = [string, (f: Fila) => unknown, string?];
const TS = (k: string, t: string): Col => [t, (f) => fechaHora(f[k])];
const TX = (k: string, t: string): Col => [t, (f) => txt(f[k])];
const NU = (k: string, t: string, d = 2): Col => [t, (f) => num(f[k], d)];
/** Minutos con decimales → duración de Sheets (fracción de día, redondeada al segundo). Se muestra como [m]:ss
 *  y sigue siendo número: SUMA, PROMEDIO y tablas dinámicas funcionan. */
const DU = (k: string, t: string): Col => [t, (f) => (f[k] === null || f[k] === undefined || f[k] === '') ? '' : Math.round(Number(f[k]) * 60) / 86400, 'dur'];
const columnasDuracion = (cols: Col[]) => cols.map((c, i) => (c[2] === 'dur' ? i : -1)).filter((i) => i >= 0);

const TRAMOS: [string, string][] = [
  ['t_cosecha', 'Cosecha'], ['t_espera_jabero', 'Espera Jabero'], ['t_jabero', 'Jabero'],
  ['t_estadia_cs', 'Estadía C. Sombra'], ['t_carga_moto', 'Carga Motocarga'], ['t_espera_traslado', 'Espera Traslado a C.A.'],
  ['t_traslado_ca', 'Traslado a C.A.'], ['t_espera_descarga', 'Espera Descarga/Armado'], ['t_descarga_ca', 'Descarga y Armado'],
  ['t_estadia_ca', 'Estadía en C.A.'], ['t_carga_camion', 'Carga al Camión'], ['t_espera_traslado_planta', 'Espera Traslado a Planta'],
  ['t_traslado_planta', 'Traslado a Planta'],
];

/** Arándano Campo-Planta (0082, v19): columnas en el orden de la hoja «BD » del Excel
 *  «5.1. TIEMPOS DE CICLO - firmeza de baya»; los tramos como duración [m]:ss, igual que Ciclos_BD. */
const colsCampoPlanta = (quien: (id: unknown) => string): Col[] => [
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

const tabla = (cols: Col[], filas: Fila[]) => [cols.map((c) => c[0]), ...filas.map((f) => cols.map((c) => c[1](f)))];

/* ------------------------------------------------------------ Google */
const enc = new TextEncoder();
function b64url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function tokenGoogle(sa: { client_email: string; private_key: string }): Promise<string> {
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const llave = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const ahora = Math.floor(Date.now() / 1000);
  const cab = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const cuerpo = b64url(enc.encode(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token', iat: ahora, exp: ahora + 3600,
  })));
  const firma = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', llave, enc.encode(cab + '.' + cuerpo)));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: cab + '.' + cuerpo + '.' + b64url(firma) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) throw new Error('Google rechazó la credencial: ' + (j.error_description || j.error || ('HTTP ' + r.status)));
  return j.access_token;
}

function extraerIdHoja(valor: string): string {
  const v = String(valor || '').trim();
  const m = v.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : v;
}

async function gapi(token: string, saEmail: string, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + ruta, {
    method: metodo,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (j.error && j.error.message) || ('HTTP ' + r.status);
    if (r.status === 403 || r.status === 404) {
      throw new Error(`Google Sheets (${r.status}): ${msg}. Verifica que el enlace sea correcto y que la hoja esté compartida como Editor con ${saEmail}.`);
    }
    throw new Error('Google Sheets: ' + msg);
  }
  return j;
}

/** formulas: la pestaña se escribe con USER_ENTERED (miniaturas =IMAGE); altoFila y anchos en píxeles. */
/** formatos: [columna, tipo de Sheets (DATE, TIME, DATE_TIME), patrón] para números de fecha/hora (UVA_*). */
type Pestana = { titulo: string; valores: unknown[][]; formulas?: boolean; altoFila?: number; anchos?: [number, number][]; duraciones?: number[]; formatos?: [number, string, string][] };

async function escribirHoja(token: string, saEmail: string, id: string, pestanas: Pestana[]): Promise<string> {
  const meta = await gapi(token, saEmail, 'GET', `${id}?fields=properties.title,sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`);
  const props = new Map<string, any>((meta.sheets || []).map((s: any) => [s.properties.title, s.properties]));

  const faltan = pestanas.filter((p) => !props.has(p.titulo));
  if (faltan.length) {
    const r = await gapi(token, saEmail, 'POST', `${id}:batchUpdate`, {
      requests: faltan.map((p) => ({ addSheet: { properties: { title: p.titulo } } })),
    });
    (r.replies || []).forEach((rep: any) => props.set(rep.addSheet.properties.title, rep.addSheet.properties));
  }

  // Asegura tamaño de grilla (nunca la achica: no rompe gráficos del usuario), fija y resalta encabezado.
  const requests: unknown[] = [];
  for (const p of pestanas) {
    const pr = props.get(p.titulo);
    const cols = p.valores.reduce((m, v) => Math.max(m, v.length), 1);
    const gp = pr.gridProperties || {};
    requests.push({
      updateSheetProperties: {
        properties: { sheetId: pr.sheetId, gridProperties: { rowCount: Math.max(gp.rowCount || 0, p.valores.length + 1), columnCount: Math.max(gp.columnCount || 0, cols), frozenRowCount: 1 } },
        fields: 'gridProperties(rowCount,columnCount,frozenRowCount)',
      },
    });
    requests.push({
      repeatCell: {
        range: { sheetId: pr.sheetId, startRowIndex: 0, endRowIndex: 1 },
        cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } }, backgroundColor: { red: 0.36, green: 0.28, blue: 0.21 } } },
        fields: 'userEnteredFormat(textFormat,backgroundColor)',
      },
    });
    if (p.altoFila && p.valores.length > 1) {
      requests.push({
        updateDimensionProperties: {
          range: { sheetId: pr.sheetId, dimension: 'ROWS', startIndex: 1, endIndex: p.valores.length },
          properties: { pixelSize: p.altoFila }, fields: 'pixelSize',
        },
      });
    }
    // Duraciones: formato [m]:ss (minutos y segundos) en toda la columna, sin el encabezado.
    for (const col of p.duraciones || []) {
      requests.push({
        repeatCell: {
          range: { sheetId: pr.sheetId, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
          cell: { userEnteredFormat: { numberFormat: { type: 'TIME', pattern: '[m]:ss' } } },
          fields: 'userEnteredFormat.numberFormat',
        },
      });
    }
    for (const [col, tipo, patron] of p.formatos || []) {
      requests.push({
        repeatCell: {
          range: { sheetId: pr.sheetId, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
          cell: { userEnteredFormat: { numberFormat: { type: tipo, pattern: patron } } },
          fields: 'userEnteredFormat.numberFormat',
        },
      });
    }
    for (const [col, px] of p.anchos || []) {
      requests.push({
        updateDimensionProperties: {
          range: { sheetId: pr.sheetId, dimension: 'COLUMNS', startIndex: col, endIndex: col + 1 },
          properties: { pixelSize: px }, fields: 'pixelSize',
        },
      });
    }
  }
  await gapi(token, saEmail, 'POST', `${id}:batchUpdate`, { requests });
  await gapi(token, saEmail, 'POST', `${id}/values:batchClear`, { ranges: pestanas.map((p) => `'${p.titulo}'`) });
  // Solo las pestañas con fórmulas usan USER_ENTERED (sus textos llegan escapados); el resto sigue en RAW.
  const grupos: [string, Pestana[]][] = [['RAW', pestanas.filter((p) => !p.formulas)], ['USER_ENTERED', pestanas.filter((p) => p.formulas)]];
  for (const [modo, grupo] of grupos) {
    if (!grupo.length) continue;
    await gapi(token, saEmail, 'POST', `${id}/values:batchUpdate`, {
      valueInputOption: modo,
      data: grupo.map((p) => ({ range: `'${p.titulo}'!A1`, values: p.valores })),
    });
  }
  return (meta.properties && meta.properties.title) || id;
}

/* ------------------------------------------------------------ Supabase */
async function leerTodo(sb: SupabaseClient, nombre: string, orden: [string, boolean][], maximo = 50000): Promise<Fila[]> {
  const filas: Fila[] = [];
  const paso = 1000;
  for (let desde = 0; desde < maximo; desde += paso) {
    let q = sb.from(nombre).select('*').range(desde, desde + paso - 1);
    for (const [c, asc] of orden) q = q.order(c, { ascending: asc });
    const { data, error } = await q;
    if (error) throw new Error(nombre + ': ' + error.message);
    filas.push(...(data || []));
    if (!data || data.length < paso) break;
  }
  return filas;
}

async function rpc(sb: SupabaseClient, nombre: string, args?: Record<string, unknown>) {
  const { data, error } = await sb.rpc(nombre, args || {});
  if (error) throw new Error(nombre + ': ' + error.message);
  return data;
}

/** RPC que devuelve filas, paginada (PostgREST corta en 1000). */
async function leerRpc(sb: SupabaseClient, nombre: string, maximo = 50000): Promise<Fila[]> {
  const filas: Fila[] = [];
  for (let desde = 0; desde < maximo; desde += 1000) {
    const { data, error } = await sb.rpc(nombre, {}).range(desde, desde + 999);
    if (error) throw new Error(nombre + ': ' + error.message);
    const lote = (data || []) as Fila[];
    filas.push(...lote);
    if (lote.length < 1000) break;
  }
  return filas;
}

const fijarParametro = (sb: SupabaseClient, clave: string, valor: string) =>
  sb.from('parametros').update({ valor, actualizado_en: new Date().toISOString() }).eq('clave', clave);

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

async function leerS5(sb: SupabaseClient): Promise<S5Datos> {
  const [bd, resumen, obs, auds, zonas, areas, segs, cultivos] = await Promise.all([
    leerRpc(sb, 'fn_s5_bd'),
    leerRpc(sb, 'fn_s5_resumen'),
    leerTodo(sb, 's5_observaciones', [['fecha_registro', true], ['zona_id', true], ['numero', true]]),
    leerTodo(sb, 's5_auditorias', [['fecha', true]]),
    leerTodo(sb, 's5_zonas', [['id', true]]),
    leerTodo(sb, 's5_areas', [['id', true]]),
    leerTodo(sb, 's5_seguimientos', [['fecha', true]]),
    leerTodo(sb, 's5_cultivos', [['orden', true]]),
  ]);
  const mapaAuds = new Map<string, Fila>(auds.map((a) => [a.id, a]));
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
  try {
    fotos = await firmarFotos(sb, validas.flatMap((o) => [
      ...((o.fotos_antes || []) as string[]), ...((o.fotos_despues || []) as string[]), o.foto_antes, o.foto_despues,
    ]));
  } catch (e) { fotosError = (e as Error).message || String(e); }
  return {
    bd, resumen, obs: validas, auds: mapaAuds, segs: porObs, fotos, fotosError,
    zonas: new Map<number, Fila>(zonas.map((z) => [z.id, z])), areas: new Map<number, Fila>(areas.map((a) => [a.id, a])),
    cultivos: new Map<number, Fila>(cultivos.map((c) => [c.id, c])),
  };
}

/** Texto seguro para USER_ENTERED: lo que empieza con = + - @ no se interpreta como fórmula. */
const seguro = (v: unknown) => { const t = txt(v); return /^[=+\-@]/.test(t) ? "'" + t : t; };
const imagen = (url?: string) => (url ? `=IMAGE("${url.replace(/"/g, '%22')}")` : '');

function pestanasS5(d: S5Datos | null): Pestana[] {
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
type MPDatos = { revs: Fila[]; hallazgos: Fila[]; resultados: Fila[]; fotos: Map<string, string>; fotosError: string };
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];

async function leerMP(sb: SupabaseClient): Promise<MPDatos> {
  const [revs, resultados] = await Promise.all([
    leerTodo(sb, 'mp_revisiones', [['anio', true], ['mes', true], ['creado_en', true]]),
    leerRpc(sb, 'fn_mp_resultados'),
  ]);
  const validas = new Set(revs.filter((r) => r.estado !== 'anulada').map((r) => r.id));
  // Solo las OT con hallazgo: el plan completo ya está en el Excel original.
  const hallazgos: Fila[] = [];
  for (let desde = 0; desde < 50000; desde += 1000) {
    const { data, error } = await sb.from('mp_ot').select('*')
      .or('observacion.not.is.null,no_conformidad.not.is.null')
      .order('revision_id').order('fila').range(desde, desde + 999);
    if (error) throw new Error('mp_ot: ' + error.message);
    hallazgos.push(...(data || []).filter((o: Fila) => validas.has(o.revision_id)));
    if (!data || data.length < 1000) break;
  }
  let fotos = new Map<string, string>();
  let fotosError = '';
  try {
    fotos = await firmarFotos(sb, hallazgos.flatMap((o) => (o.fotos || []) as string[]), 'plan-mantenimiento');
  } catch (e) { fotosError = (e as Error).message || String(e); }
  return { revs: revs.filter((r) => validas.has(r.id)), hallazgos, resultados, fotos, fotosError };
}

function pestanasMP(d: MPDatos | null): Pestana[] {
  if (!d) return [];
  const revs = new Map<string, Fila>(d.revs.map((r) => [r.id, r]));
  const rev = (f: Fila): Fila => revs.get(f.revision_id) || {};
  const mes = (r: Fila) => MESES[(Number(r.mes) || 1) - 1];
  const puntaje = (nc: number) => Math.max(0, 100 - 0.5 * nc);  // igual que fn_mp_puntaje

  const totales = new Map<string, { n: number; obs: number; nc: number }>();
  d.resultados.forEach((f) => {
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

async function leerSCI(sb: SupabaseClient): Promise<SCIDatos> {
  const [bd, resultados] = await Promise.all([leerRpc(sb, 'fn_sci_bd'), leerRpc(sb, 'fn_sci_resultados')]);
  return { bd, resultados };
}

function pestanasSCI(d: SCIDatos | null): Pestana[] {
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

async function leerTop(sb: SupabaseClient): Promise<TopDatos> {
  const [evals, tiempos, cump, reba, ergo, enc, acts, items, props] = await Promise.all([
    leerTodo(sb, 'top_evaluaciones', [['fecha', true], ['codigo', true]]),
    leerTodo(sb, 'top_tiempos', [['inicio', true]]),
    leerTodo(sb, 'top_cumplimiento', [['evaluacion_id', true], ['item_id', true]]),
    leerTodo(sb, 'top_reba', [['creado_en', true]]),
    leerTodo(sb, 'top_ergonomia', [['evaluacion_id', true]]),
    leerTodo(sb, 'top_encuestas', [['creado_en', true]]),
    leerTodo(sb, 'top_actividades', [['orden', true]]),
    leerTodo(sb, 'top_estandar_items', [['orden', true]]),
    leerTodo(sb, 'top_propuestas', [['creado_en', true]]),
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

function pestanasTop(d: TopDatos | null): Pestana[] {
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

async function leerUva(sb: SupabaseClient, parametros: Record<string, string>): Promise<UvaDatos> {
  const todas = await leerTodo(sb, 'uva_ciclos', [['fecha', true], ['creado_en', true]]);
  // Casa Chica tiene otras etapas (10): no va al Sheet, solo al módulo Descargas (pestaña UVA_CasaChica).
  const casaChica = (f: Fila) => f.origen !== 'planta' && String(f.fundo || (f.registro || {}).fundo || '').replace(/\s+/g, ' ').trim().toUpperCase() === 'CASA CHICA';
  const filas = todas.filter((f) => !f.eliminado && (f.origen !== 'apk' || f.vinculado) && !casaChica(f));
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
const OBS_TRAMO: Record<string, string> = {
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

/** Comentario de una etapa o marca: «causa - comentario» (cada uno en su columna, junto a su «T.»). */
const notaDe = (x: Fila | undefined): string => !x ? '' :
  [x.causa, x.comentario ?? x.com].map((v) => String(v ?? '').trim()).filter(Boolean).join(' - ');

function pestanasUva(d: UvaDatos | null): Pestana[] {
  if (!d) return [];
  const cabReg = [...UVA_BASE, ...UVA_BD, ...UVA_EXTRA, ...UVA_PLANTA, ...UVA_CARGA, ...UVA_NOTAS];
  const cabEta = [...UVA_BASE, ...UVA_ETAPAS];
  const regs: unknown[][] = [cabReg];
  const etas: unknown[][] = [cabEta];
  const origenTxt = (o: string) => o === 'apk' ? 'APK' : o === 'integra' ? 'Integra' : 'Planta';
  const H = serialFH;
  for (const f of d.filas) {
    const r: Fila = f.registro || {};
    const et: Fila[] = Array.isArray(f.etapas) ? [...f.etapas].sort((a, b) => Number(a.n) - Number(b.n)) : [];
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
    regs.push([...base, ...bd, ...extra, ...pl, vNum(r.cargaCarg), vNum(r.cargaTot), r.editadoPor || '',
      porTxt, f.llegada_ref || '']);

    const comun = (n: unknown, etapa: string) => [...base, vNum(f.semana ?? r.semana), serialF(f.fecha || r.fecha), zona, fundo, r.lote || f.lote || '',
      r.variedad || f.variedad || '', r.grupo || f.grupo || '', planta, esPlanta ? (f.estado || '') : (r.estado || 'Cerrado'), n, etapa];
    for (const x of et) {
      etas.push([...comun(vNum(x.n), x.etapa || ''), H(x.inicio), H(x.fin), vNum(x.minutos), vNum(x.espera), vNum(x.meta), x.enMeta || '',
        x.causa || '', x.comentario || x.com || '', x.editado || '', H(f.campo_recibido)]);
    }
    if (f.vinculado || esPlanta) {
      UVA_ETAPAS_PLANTA.forEach(([nombre, desde, hasta, tramo, k], i) => {
        const dk: Fila = det[k] || {};
        etas.push([...comun(9 + i, nombre), H(f[desde]), H(f[hasta]), vNum(f[tramo]), '', '', '',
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
    { titulo: 'UVA_Etapas', valores: etas, formatos: fmt(cabEta) },
  ];
}

/* ------------------------------------------------------------ handler */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'Método no permitido.' }, 405);

  const inicio = Date.now();
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, claveSecreta(), { auth: { persistSession: false, autoRefreshToken: false } });

  // --- Autorización: token interno de pg_cron o sesión de un admin activo.
  let origen = 'automática';
  let usuarioId: string | null = null;
  const tokenSync = req.headers.get('x-sync-token');
  if (tokenSync) {
    const esperado = await rpc(sb, 'fn_secreto_sync', { p_nombre: 'sync_sheets_token' }).catch(() => null);
    if (!esperado || !iguales(String(esperado), tokenSync)) return responder({ error: 'No autorizado.' }, 401);
  } else {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!jwt) return responder({ error: 'No autorizado.' }, 401);
    const { data: u, error } = await sb.auth.getUser(jwt);
    if (error || !u || !u.user) return responder({ error: 'Sesión no válida. Vuelve a iniciar sesión.' }, 401);
    const { data: p } = await sb.from('perfiles').select('rol,activo,usuario').eq('id', u.user.id).maybeSingle();
    if (!p || !p.activo || p.rol !== 'admin') return responder({ error: 'Solo un administrador puede sincronizar.' }, 403);
    origen = 'manual (' + p.usuario + ')';
    usuarioId = u.user.id;
    await fijarParametro(sb, 'ULTIMO_INTENTO_SYNC_SHEETS', new Date().toISOString());
  }

  let paso = 'credencial';
  let saEmail = '';
  try {
    const saTexto = await rpc(sb, 'fn_secreto_sync', { p_nombre: 'google_service_account' });
    if (!saTexto) throw new Error('No hay credencial de Google cargada (Configuración → Google Sheets).');
    const sa = JSON.parse(String(saTexto));
    saEmail = sa.client_email;
    const token = await tokenGoogle(sa);

    paso = 'hoja';
    const { data: prm } = await sb.from('parametros').select('clave,valor');
    const parametros: Record<string, string> = {};
    (prm || []).forEach((r: Fila) => { parametros[r.clave] = r.valor; });
    const hojaId = extraerIdHoja(parametros.SHEETS_ID);
    if (!hojaId) {
      throw new Error(`La credencial funciona, pero falta el enlace de la Google Sheet destino. Créala, compártela como Editor con ${saEmail} y pega su enlace en Configuración → Google Sheets.`);
    }

    paso = 'datos';
    const [perfiles, ciclos, personal, escaneos, semanas, general] = await Promise.all([
      leerTodo(sb, 'perfiles', [['creado_en', true]]),
      leerTodo(sb, 'ciclos_cosecha', [['fecha', true], ['codigo', true]]),
      leerTodo(sb, 'reub_personal', [['linea', true], ['nombre', true]]),
      leerTodo(sb, 'reub_escaneos', [['ocurrido_en', false]]),
      rpc(sb, 'fn_semanas_disponibles'),
      rpc(sb, 'fn_resumen_general'),
    ]);
    const usuarios = new Map<string, string>(perfiles.map((p) => [p.id, p.usuario]));
    const quien = (id: unknown) => usuarios.get(String(id)) || '';

    const resumen: Fila[] = [];
    for (const s of (semanas || []) as number[]) {
      const filas = (await rpc(sb, 'fn_resumen_semana', { p_semana: s })) as Fila[];
      (filas || []).forEach((f) => resumen.push({ ...f, _semana: s }));
    }
    ((general || []) as Fila[]).forEach((f) => resumen.push({ ...f, _semana: 'General' }));

    // Auditoría 5S: si falla, las demás pestañas se escriben igual y el motivo queda en Sync_Info.
    let s5: S5Datos | null = null;
    let s5Error = '';
    try { s5 = await leerS5(sb); } catch (e) { s5Error = (e as Error).message || String(e); }
    // Plan de mantenimiento: mismo aislamiento.
    let mp: MPDatos | null = null;
    let mpError = '';
    try { mp = await leerMP(sb); } catch (e) { mpError = (e as Error).message || String(e); }
    // Satisfacción del cliente interno: mismo aislamiento.
    let sci: SCIDatos | null = null;
    let sciError = '';
    try { sci = await leerSCI(sb); } catch (e) { sciError = (e as Error).message || String(e); }
    // Tiempo de ciclo Uva (APK + Integra + Planta): mismo aislamiento.
    let uva: UvaDatos | null = null;
    let uvaError = '';
    try { uva = await leerUva(sb, parametros); } catch (e) { uvaError = (e as Error).message || String(e); }
    // Estudio de cosechador TOP: mismo aislamiento.
    let top: TopDatos | null = null;
    let topError = '';
    try { top = await leerTop(sb); } catch (e) { topError = (e as Error).message || String(e); }
    // Arándano Campo-Planta (0082): mismo aislamiento (si la tabla aún no existe, el resto se escribe igual).
    let cp: Fila[] | null = null;
    let cpError = '';
    try { cp = await leerTodo(sb, 'ciclos_cp', [['fecha', true], ['codigo', true]]); } catch (e) { cpError = (e as Error).message || String(e); }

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
      // Cada tramo con su comentario a la derecha (sin juntar comentarios en una celda).
      ...TRAMOS.flatMap(([k, t]): Col[] => OBS_TRAMO[k] ? [DU(k, 'T. ' + t + ' (min:seg)'), TX(OBS_TRAMO[k], 'Comentario ' + t)] : [DU(k, 'T. ' + t + ' (min:seg)')]),
      DU('t_ciclo_total', 'T. ciclo total (min:seg)'),
      ['Horas', (f) => (f.t_ciclo_total === null || f.t_ciclo_total === undefined) ? '' : num(Number(f.t_ciclo_total) / 60)],
      ['Estado', (f) => f.cerrado ? 'Cerrado' : 'En curso'],
      ['Registrado por', (f) => quien(f.creado_por)], TS('creado_en', 'Creado'), TS('actualizado_en', 'Actualizado'),
      TX('cultivo', 'Cultivo'),
    ];
    const colsResumen: Col[] = [
      ['Semana', (f) => f._semana], TX('fundo', 'Fundo'), NU('n_muestras', 'N° muestras', 0),
      ...TRAMOS.map(([k, t]) => DU(k, t + ' (min:seg)')), DU('t_ciclo_total', 'Total ciclo (min:seg)'), NU('tiempo_horas', 'Horas'),
    ];
    const colsPersonal: Col[] = [
      TX('dni', 'DNI'), TX('nombre', 'Nombre'), TX('linea', 'Línea'), TX('lado', 'Lado'), TX('labor', 'Labor'),
      TX('supervisor', 'Supervisor'), TX('clasificacion', 'Clasificación'), TX('obs', 'Observación'),
      ['Activo', (f) => f.activo ? 'Sí' : 'No'], ['Actualizado por', (f) => quien(f.actualizado_por)], TS('actualizado_en', 'Actualizado'),
    ];
    const colsEscaneos: Col[] = [
      TS('ocurrido_en', 'Fecha y hora'), TX('dni_leido', 'DNI leído'), ['Encontrado', (f) => f.encontrado ? 'Sí' : 'No'],
      TX('nombre', 'Nombre'), TX('linea', 'Línea'), TX('lado', 'Lado'), TX('labor', 'Labor'), TX('origen', 'Origen'),
      TX('dispositivo_id', 'Dispositivo'), ['Usuario', (f) => quien(f.perfil_id)], TX('texto_crudo', 'Texto leído'),
    ];

    const ahora = new Date().toISOString();
    const estadoS5 = s5 ? (s5.fotosError ? 'OK · fotos sin miniatura: ' + s5.fotosError : 'OK') : 'No sincronizada: ' + s5Error;
    const estadoMP = mp ? (mp.fotosError ? 'OK · fotos sin miniatura: ' + mp.fotosError : 'OK') : 'No sincronizada: ' + mpError;
    const estadoSCI = sci ? 'OK' : 'No sincronizada: ' + sciError;
    const colsCP = colsCampoPlanta(quien);
    const pestanas: Pestana[] = [
      { titulo: 'Ciclos_BD', valores: tabla(colsCiclos, ciclos), duraciones: columnasDuracion(colsCiclos) },
      ...(cp ? [{ titulo: 'ACP_BD', valores: tabla(colsCP, cp), duraciones: columnasDuracion(colsCP) }] : []),
      { titulo: 'Resumen_Semanal', valores: tabla(colsResumen, resumen), duraciones: columnasDuracion(colsResumen) },
      { titulo: 'Personal_Reubicacion', valores: tabla(colsPersonal, personal) },
      { titulo: 'Auditoria_Escaneos', valores: tabla(colsEscaneos, escaneos) },
      ...pestanasS5(s5),
      ...pestanasMP(mp),
      ...pestanasSCI(sci),
      ...pestanasUva(uva),
      ...pestanasTop(top),
      { titulo: 'Sync_Info', valores: [
        ['Dato', 'Valor'],
        ['Última sincronización (hora Lima)', fechaHora(ahora)],
        ['Origen', origen],
        ['Ciclos', ciclos.length], ['Filas de resumen', resumen.length],
        ['Arándano Campo-Planta · ciclos (ACP_BD)', cp ? cp.length : ''],
        ['Arándano Campo-Planta · estado', cp ? 'OK' : 'No sincronizada: ' + cpError],
        ['Personal', personal.length], ['Escaneos', escaneos.length],
        ['Umbral de tiempo de ciclo (min)', txt(parametros.UMBRAL_TIEMPO_CICLO_MIN)],
        ['Auditoría 5S · filas BD', s5 ? s5.bd.length : ''],
        ['Auditoría 5S · observaciones', s5 ? s5.obs.length : ''],
        ['Auditoría 5S · estado', estadoS5],
        ['Plan de mantenimiento · revisiones', mp ? mp.revs.length : ''],
        ['Plan de mantenimiento · hallazgos', mp ? mp.hallazgos.length : ''],
        ['Plan de mantenimiento · estado', estadoMP],
        ['Cliente interno · encuestas', sci ? sci.resultados.length : ''],
        ['Cliente interno · filas BD', sci ? sci.bd.length : ''],
        ['Cliente interno · estado', estadoSCI],
        ['Uva · registros (Integra + Planta + APK continuados)', uva ? uva.filas.length : ''],
        ['Uva · estado', uva ? 'OK' : 'No sincronizada: ' + uvaError],
        ['Estudio TOP · evaluaciones', top ? top.evals.length : ''],
        ['Estudio TOP · tomas de tiempo', top ? top.tiempos.length : ''],
        ['Estudio TOP · estado', top ? 'OK' : 'No sincronizada: ' + topError],
        ['Uva · ámbito', 'UVA_Registros: Campo (no continuado), Ciclo completo (campo continuado en planta, mismo ID que la APK) o Planta (iniciado en planta). Minutos con decimales, como la hoja de la APK. Sin el fundo Casa Chica (10 etapas): se descarga desde Integra › Descargas.'],
        ['Tiempos', 'Las columnas (min:seg) son duraciones de Sheets: se ven como minutos:segundos y suman/promedian como números. Para pasarlas a minutos con decimales, multiplica por 1440.'],
        ['Nota', 'Estas pestañas se sobrescriben en cada sincronización. Crea tus gráficos o tablas dinámicas en otras pestañas. Las miniaturas de 5S_Observaciones y PM_Hallazgos se renuevan en cada sincronización.'],
      ] },
    ];

    paso = 'escritura';
    const tituloHoja = await escribirHoja(token, saEmail, hojaId, pestanas);

    const filas = {
      ciclos: ciclos.length, ciclos_cp: cp ? cp.length : 0, resumen: resumen.length, personal: personal.length, escaneos: escaneos.length,
      s5_bd: s5 ? s5.bd.length : 0, s5_observaciones: s5 ? s5.obs.length : 0,
      mp_revisiones: mp ? mp.revs.length : 0, mp_hallazgos: mp ? mp.hallazgos.length : 0,
      sci_encuestas: sci ? sci.resultados.length : 0, sci_bd: sci ? sci.bd.length : 0,
      uva: uva ? uva.filas.length : 0,
      top_evaluaciones: top ? top.evals.length : 0, top_tiempos: top ? top.tiempos.length : 0,
    };
    await fijarParametro(sb, 'ULTIMA_SYNC_SHEETS', ahora);
    const parciales = [s5 ? '' : `Auditoría 5S: ${s5Error}`, mp ? '' : `Plan de mantenimiento: ${mpError}`,
      sci ? '' : `Cliente interno: ${sciError}`, uva ? '' : `Uva: ${uvaError}`, top ? '' : `Estudio TOP: ${topError}`,
      cp ? '' : `Arándano Campo-Planta: ${cpError}`].filter(Boolean);
    await fijarParametro(sb, 'ULTIMO_ERROR_SYNC_SHEETS', parciales.length ? `${fechaHora(ahora)} · ${parciales.join(' · ')}` : '');
    await sb.from('bitacora').insert({ usuario_id: usuarioId, modulo: 'SHEETS', accion: 'Sincronización OK', detalle: `${origen} · ${JSON.stringify(filas)}` });
    return responder({ ok: true, hoja: tituloHoja, filas, origen, s5: estadoS5, mp: estadoMP, sci: estadoSCI, duracion_ms: Date.now() - inicio });
  } catch (e) {
    const msg = (e && (e as Error).message) || String(e);
    await fijarParametro(sb, 'ULTIMO_ERROR_SYNC_SHEETS', `${fechaHora(new Date().toISOString())} · ${msg}`);
    await sb.from('bitacora').insert({ usuario_id: usuarioId, modulo: 'SHEETS', accion: 'Error de sincronización', detalle: `${origen} · paso ${paso} · ${msg}`.slice(0, 900) });
    return responder({ ok: false, paso, credencial: paso === 'credencial' ? 'error' : 'ok', sa_email: saEmail, error: msg }, paso === 'credencial' ? 500 : 400);
  }
});
