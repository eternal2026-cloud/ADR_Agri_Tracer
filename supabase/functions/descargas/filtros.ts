/* ============================================================================
 * filtros.ts — Filtros de FUNDO y PLANTA de la Edge Function `descargas` (lógica pura, sin Supabase).
 * Se comparan claves normalizadas: espacios simples, sin espacios al borde, MAYÚSCULAS y sin tildes
 * («La Máquina » = «LA MAQUINA»). Lista vacía o ausente = sin filtro (entra todo).
 * La clave '' (valor vacío) se puede elegir a propósito: «(sin dato)».
 * El filtro se aplica en memoria sobre las filas crudas, antes de armar cada pestaña: no depende de
 * cómo esté escrito el valor en la base, así que no se pierden filas por mayúsculas o tildes.
 * ==========================================================================*/

/** Clave de comparación: como MU() de pestanas.ts, además sin tildes. */
export const clave = (v: unknown): string =>
  String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

/** Cada módulo escribe la planta (y algún fundo) a su manera: aquí se juntan para que el selector muestre
 *  una sola opción por lugar. Solo afecta al filtro: en el Excel el valor sale tal como está guardado.
 *  Debe coincidir con DS.ALIAS de descargas/js/descargas.js. */
export const ALIAS: Record<string, string> = {
  PDC: 'DON CARLOS', 'PDC-U': 'DON CARLOS', 'PDC-A': 'DON CARLOS', 'PLANTA DON CARLOS': 'DON CARLOS',
  PLM: 'LOS MOLINOS', 'PLANTA LOS MOLINOS': 'LOS MOLINOS',
  CCH: 'CASA CHICA', PCCH: 'CASA CHICA', 'PLANTA CASA CHICA': 'CASA CHICA',
  PY: 'YANCAY', PYA: 'YANCAY', 'PLANTA YANCAY': 'YANCAY', 'FUNDO SANTA ROSA': 'SANTA ROSA',
  FUNDO: '',  // texto de relleno del formulario guardado como si fuera un fundo
};
/** Clave del filtro: normalizada y con las variantes de un mismo lugar unidas. */
export const claveF = (v: unknown): string => { const k = clave(v); return k in ALIAS ? ALIAS[k] : k; };

/** null = esa dimensión no se filtra. */
export type Dim = Set<string> | null;
export type Filtros = { fundo: Dim; planta: Dim };

/** Lista del pedido → conjunto de claves (null si no hay nada elegido). */
export function dim(lista: unknown): Dim {
  if (!Array.isArray(lista) || !lista.length) return null;
  return new Set(lista.map(claveF));
}

export function armarFiltros(cuerpo: { fundos?: unknown; plantas?: unknown }): Filtros {
  return { fundo: dim(cuerpo.fundos), planta: dim(cuerpo.plantas) };
}

/** ¿El valor pasa? Sin filtro siempre pasa. */
export const pasa = (sel: Dim, valor: unknown): boolean => !sel || sel.has(claveF(valor));

/** Valor con varias plantas en un texto («PLM, PY»): pasa si alguna coincide. Vacío = clave ''. */
export const pasaLista = (sel: Dim, texto: unknown): boolean => {
  if (!sel) return true;
  const partes = String(texto ?? '').split(',').map(claveF).filter(Boolean);
  return partes.length ? partes.some((p) => sel.has(p)) : sel.has('');
};

/** Filtra una lista con el valor que da `de` (devuelve la misma lista si no hay filtro). */
export function filtrar<T>(filas: T[], sel: Dim, de: (f: T) => unknown): T[] {
  return sel ? filas.filter((f) => pasa(sel, de(f))) : filas;
}

/** Pestañas que tienen cada dimensión (las demás no se filtran por ella y lo dicen en hojas[i].filtros). */
export const CON_FUNDO = new Set([
  'Ciclos_BD', 'Resumen_Semanal', 'ACP_BD', 'UVA_Registros', 'UVA_CasaChica', 'UVA_Etapas',
  'TOP_Evaluaciones', 'TOP_Tiempos', 'TOP_Estandares', 'TOP_REBA', 'TOP_Ergonomia', 'TOP_Encuesta',
]);
export const CON_PLANTA = new Set([
  'UVA_Registros', 'UVA_CasaChica', 'UVA_Etapas', '5S_BD', '5S_Observaciones', '5S_Resumen', 'PM_Hallazgos', 'PM_Resultados', 'SCI_BD', 'SCI_Resultados',
]);

/** Uva: mismos valores que escribe pestanasUva en FUNDO / PLANTA. */
// deno-lint-ignore no-explicit-any
export const fundoUva = (f: Record<string, any>) => f.fundo || (f.registro || {}).fundo;
// deno-lint-ignore no-explicit-any
export const plantaUva = (f: Record<string, any>) => f.planta || (f.registro || {}).planta || f.planta_destino;

/** Opciones para los selectores: un valor por clave (el más frecuente tal como está escrito, en MAYÚSCULAS),
 *  ordenadas, con los módulos donde aparece. '' = hay filas sin dato. */
export type Opcion = { v: string; t: string; n: number; modulos: string[] };
export function opciones(fuentes: { modulo: string; valores: unknown[] }[]): Opcion[] {
  const mapa = new Map<string, { formas: Map<string, number>; n: number; modulos: Set<string> }>();
  for (const { modulo, valores } of fuentes) {
    for (const v of valores) {
      const k = claveF(v);
      let o = mapa.get(k);
      if (!o) { o = { formas: new Map(), n: 0, modulos: new Set() }; mapa.set(k, o); }
      const forma = String(v ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
      o.formas.set(forma, (o.formas.get(forma) || 0) + 1);
      o.n++;
      o.modulos.add(modulo);
    }
  }
  return [...mapa.entries()].map(([k, o]) => {
    // Si se juntaron variantes («PDC», «PLANTA DON CARLOS»…) manda el nombre completo del lugar.
    const unidas = [...o.formas.keys()].some((f) => clave(f) !== k);
    const t = unidas ? k : [...o.formas.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    return { v: k, t: k ? t : '(sin dato)', n: o.n, modulos: [...o.modulos] };
  }).sort((a, b) => (a.v === '' ? 1 : 0) - (b.v === '' ? 1 : 0) || a.t.localeCompare(b.t, 'es'));
}

/** Valor que la página manda de vuelta por cada opción: el texto mostrado, o '' para «(sin dato)». */
export const valorPedido = (o: Opcion): string => o.v ? o.t : '';
