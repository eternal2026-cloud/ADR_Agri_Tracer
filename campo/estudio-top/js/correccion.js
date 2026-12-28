/* ============================================================================
 * correccion.js — CORRECCIÓN MASIVA DEL ESTUDIO TOP POR EXCEL (solo admin)
 * Se descarga TODO en un Excel; ese mismo archivo es la plantilla: se corrigen
 * celdas y se vuelve a subir. Solo corrige filas que existen: no crea ni borra.
 *   · Cada hoja de datos lleva una hoja base muy oculta (_base_…) con lo que valía
 *     cada celda al descargar. Solo viajan al servidor las celdas distintas de su base,
 *     y el servidor rechaza una celda si alguien la cambió después de la descarga.
 *   · Las filas se emparejan por ID y las columnas por su cabecera, nunca por posición.
 *   · Horas siempre en hora de Lima (UTC-5 fija), no en la zona del equipo.
 * Lógica pura (se prueba sin navegador): CORR.modelo → CORR.armarLibro →
 * CORR.leerLibro → CORR.comparar. Lo demás es interfaz.
 * Servidor: rpc_top_correccion_masiva(p_cambios, p_validar, p_archivo).
 * ==========================================================================*/
var CORR = { VERSION: 1, MAX_VISTA: 200, turno: 0, enviando: false, previa: null };

CORR.FECHA = 'dd/mm/yyyy';
CORR.FH = 'dd/mm/yyyy hh:mm:ss';
CORR.LIMA = 5 * 3600000;

/* ================================================================ definición de las hojas
 * Columna de solo lectura: { h, w, ro: función(fila, M), ident, fmt }.
 * Columna editable: { h, w, k: campo del contrato, tipo, req, … }. */
CORR.hojas = function () {
  if (CORR._hojas) return CORR._hojas;
  var ev = function (f, M) { return M.ev[f.evaluacion_id] || { v: {} }; };
  var ctx = [
    { h: 'Código', w: 11, ident: true, ro: function (f, M) { return ev(f, M).codigo; } },
    { h: 'Fecha', w: 11, fmt: CORR.FECHA, ro: function (f, M) { return CORR.aFechaX(ev(f, M).v.fecha); } },
    { h: 'Cosechador', w: 30, ro: function (f, M) { return ev(f, M).v.cosechador; } }
  ];
  var item = function (k) { return function (f, M) { return (M.items[f.item_id] || {})[k]; }; };
  var txt = function (k, h, w, extra) { return CORR.mezclar({ k: k, h: h, w: w, tipo: 'texto' }, extra); };
  var evalK = function (id) { return { evaluacion_id: id }; };
  var op = function (k, h) { return { k: 'r:' + k, h: h, w: 20, tipo: 'opcion', lista: 'enc_' + k, op: ENC.OP[k] }; };

  var reba = [{ k: 'actividad_id', h: 'Actividad', w: 30, tipo: 'actividad', lista: 'actividad' }, txt('momento', 'Momento / postura', 28)];
  TOP.REBA_SEG.forEach(function (s) {
    if (s.op.length) reba.push({ k: s.k, h: s.t, w: 12, tipo: 'entero', req: true, valores: s.op.map(function (o) { return o.v; }) });
    var vistos = {};
    s.mods.forEach(function (m) {
      if (vistos[m.k]) return;
      vistos[m.k] = true;
      reba.push(m.valor ? { k: m.k, h: s.t + ': flexión de rodilla (0, 1 o 2)', w: 16, tipo: 'entero', req: true, valores: [0, 1, 2] } :
        { k: m.k, h: s.op.length ? s.t + ' ' + m.v + ': ' + m.t : m.t, w: 22, tipo: 'bool', lista: 'sino', req: true });
    });
  });
  reba.push(txt('observacion', 'Observación', 34));

  var ergo = [];
  TOP.ERGO.forEach(function (s) {
    s.items.forEach(function (it) {
      ergo.push({ k: 'r:' + it[0], h: it[0] + ' ' + it[1], w: 18, tipo: 'ergo', lista: 'ergo' });
      if (s.dolor) ergo.push({ k: 'd:' + it[0], h: it[0] + ' Cuándo duele (1 a 5)', w: 13, tipo: 'codigos', codigos: TOP.MOMENTOS.map(function (m) { return m[0]; }), conjunto: true });
    });
  });

  var enc = [{ k: 'acepto', h: 'Aceptó responder', w: 11, tipo: 'bool', lista: 'sino', req: true },
    op('presentaciones', 'Presentación(es) que trabaja'), op('momento', 'Momento de aplicación'), txt('r:momento_otro', 'Momento: ¿cuál?', 20)];
  ENC.BLOQUES.forEach(function (b) {
    b.p.forEach(function (p) {
      var h = p.n + '. ' + p.t;
      if (p.tipo === 'una') enc.push(op(p.k, h));
      else if (p.tipo === 'texto') enc.push(txt('r:' + p.k, h, 36));
      else if (p.tipo === 'dos') p.campos.forEach(function (c) { enc.push(txt('r:' + c[0], h + ' (' + c[1] + ')', 32)); });
      else if (p.tipo === 'orden') {
        enc.push({ k: 'r:' + p.k, h: p.n + '. Los 3 factores que le quitan más tiempo, en orden (códigos)', w: 20, tipo: 'codigos', codigos: ENC.OP[p.k].map(function (o) { return o[0]; }), max: 3 });
        enc.push(txt('r:p6_otro', p.n + '. Otro factor: ¿cuál?', 22));
      }
      if (p.sigue) enc.push(txt('r:' + p.sigue.k, p.n + '. ' + p.sigue.t, 28));
    });
  });
  enc.push(txt('r:obs', 'Observaciones del auxiliar', 32));

  CORR._hojas = [
    { t: 'evaluaciones', nombre: 'Evaluaciones', k: function (id) { return { id: id }; }, extra: ['codigo', 'presentacion', 'evaluador'], cols: [
      { h: 'Código', w: 11, ident: true, ro: function (f) { return f.codigo; } },
      { h: 'Evaluador', w: 24, ro: function (f) { return f.evaluador; } },
      { h: 'Estándar', w: 11, ro: function (f) { return f.presentacion; } },
      { k: 'fecha', h: 'Fecha', w: 12, tipo: 'fecha', req: true },
      { k: 'fundo', h: 'Fundo', w: 18, tipo: 'lista', lista: 'fundo' },
      txt('lote', 'Lote', 10, { mayus: true }),
      { k: 'material', h: 'Material', w: 20, tipo: 'lista', lista: 'material', req: true },
      txt('variedad', 'Variedad', 14, { mayus: true }),
      txt('cosechador', 'Cosechador', 34, { req: true }),
      { k: 'dni', h: 'DNI', w: 12, tipo: 'dni' },
      txt('lider', 'Líder', 28), txt('labor', 'Labor', 20, { req: true }), txt('herramienta', 'Herramienta', 18), txt('observaciones', 'Observaciones', 36),
      { k: 'jornada_inicio', h: 'Inicio de jornada', w: 20, tipo: 'fh' }, { k: 'jornada_fin', h: 'Fin de jornada', w: 20, tipo: 'fh' },
      { k: 'anulada', h: 'Anulada', w: 10, tipo: 'bool', lista: 'sino', req: true }] },
    { t: 'tiempos', nombre: 'Tiempos', num: true, k: function (id) { return { id: Number(id) }; }, extra: ['evaluacion_id', 'n', 'dur'], cols: ctx.concat([
      { h: 'Toma n.°', w: 8, ident: true, ro: function (f) { return f.n; } },
      { k: 'actividad_id', h: 'Actividad', w: 38, tipo: 'actividad', lista: 'actividad', req: true },
      { k: 'inicio', h: 'Inicio', w: 20, tipo: 'fh', req: true }, { k: 'fin', h: 'Fin', w: 20, tipo: 'fh' },
      { h: 'Duración al descargar', w: 12, fmt: '[h]:mm:ss', ro: function (f) { return f.dur === null || f.dur === undefined ? null : f.dur / 86400; } },
      { k: 'envases', h: 'Envases', w: 10, tipo: 'numero', min: 0, max: 5000 }, txt('nota', 'Nota', 40)]) },
    { t: 'cumplimiento', nombre: 'Estándares', extra: [], cols: ctx.concat([
      { h: 'Ronda', w: 8, ident: true, ro: function (f) { return f.ronda; } },
      { h: 'Documento', w: 13, ro: item('tipo') }, { h: 'Estándar de', w: 11, ro: item('presentacion') }, { h: 'N.° de ítem', w: 8, ro: item('numero') },
      { h: 'Ítem', w: 60, ident: true, ro: item('descripcion') },
      { k: 'resultado', h: 'Resultado (C / NC / NA)', w: 12, tipo: 'resultado', lista: 'resultado' }, txt('observacion', 'Observación', 34), txt('practica_top', 'Cómo lo hace el TOP', 40)]),
      k: function (id) { var p = id.split('|'); return { evaluacion_id: p[0], item_id: Number(p[1]), ronda: Number(p[2]) }; } },
    { t: 'reba', nombre: 'REBA', num: true, k: function (id) { return { id: Number(id) }; }, extra: ['evaluacion_id', 'n', 'puntaje', 'riesgo'], cols: ctx.concat([
      { h: 'REBA n.°', w: 8, ident: true, ro: function (f) { return f.n; } },
      { h: 'Puntaje al descargar', w: 11, ro: function (f) { return f.puntaje; } }, { h: 'Riesgo al descargar', w: 14, ro: function (f) { return f.riesgo; } }], reba) },
    { t: 'ergonomia', nombre: 'Ergonomía', k: evalK, extra: [], cols: ctx.concat(ergo) },
    { t: 'encuesta', nombre: 'Encuesta', k: evalK, extra: [], cols: ctx.concat(enc) }
  ];
  CORR._hojas.forEach(function (H) { H.edita = H.cols.filter(function (c) { return c.k; }); });
  return CORR._hojas;
};
CORR.mezclar = function (a, b) { Object.keys(b || {}).forEach(function (k) { a[k] = b[k]; }); return a; };
CORR.hoja = function (t) { return CORR.hojas().filter(function (H) { return H.t === t; })[0]; };

/* ================================================================ fechas (hora fija de Lima) */
/** Instante de la base → '2026-12-11T06:00:42-05:00' (segundo truncado). */
CORR.aLima = function (iso) {
  if (!iso) return null;
  var ms = new Date(iso).getTime();
  return isNaN(ms) ? null : new Date(Math.floor(ms / 1000) * 1000 - CORR.LIMA).toISOString().substring(0, 19) + '-05:00';
};
/** 'AAAA-MM-DD' o marca de Lima → Date con esos componentes en UTC, que es lo que escribe ExcelJS. */
CORR.aFechaX = function (s) {
  if (!s) return null;
  var d = new Date(s.length > 10 ? s.substring(0, 19) + 'Z' : s + 'T00:00:00Z');
  return isNaN(d.getTime()) ? null : d;
};
/** Fecha de una celda (Date, número de serie o texto) → 'AAAA-MM-DDTHH:MM:SS' de Lima; null si no se entiende. */
CORR.leerFecha = function (v) {
  if (typeof v === 'number') v = new Date((v - 25569) * 86400000);
  if (v instanceof Date) {
    var ms = Math.round(v.getTime() / 1000) * 1000;
    return isNaN(ms) || ms < Date.UTC(2000, 0, 1) || ms >= Date.UTC(2100, 0, 1) ? null : new Date(ms).toISOString().substring(0, 19);
  }
  var s = String(v).replace(/\s+/g, ' ').trim(), p, m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?)? ?(Z|[+-]\d{2}:?\d{2})?$/i.exec(s))) p = [m[1], m[2], m[3], m[4], m[5], m[6]];
  else if ((m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:,? (\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?(?: ?([ap])\.? ?m\.?)?)?$/i.exec(s))) {
    p = [m[3], m[2], m[1], m[4], m[5], m[6]];
    if (m[7]) {
      if (Number(p[3]) < 1 || Number(p[3]) > 12) return null;
      p[3] = Number(p[3]) % 12 + (m[7].toLowerCase() === 'p' ? 12 : 0);
    }
    m[7] = null;
  } else return null;
  p = p.map(function (x) { return Number(x || 0); });
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4], p[5]));
  if (d.getUTCMonth() !== p[1] - 1 || d.getUTCDate() !== p[2] || p[3] > 23 || p[4] > 59 || p[5] > 59 || p[0] < 2000 || p[0] > 2099) return null;
  // Un texto ISO con zona se pasa a hora de Lima; sin zona, ya es hora de Lima.
  if (m[7] && m[4] !== undefined) {
    var z = /^z$/i.test(m[7]) ? 0 : (m[7].charAt(0) === '-' ? -1 : 1) * (Number(m[7].substr(1, 2)) * 60 + Number(m[7].slice(-2)));
    d = new Date(d.getTime() - z * 60000 - CORR.LIMA);
  }
  return d.toISOString().substring(0, 19);
};

/* ================================================================ valores: base ↔ celda ↔ contrato */
/** Texto comparable: sin espacios en los extremos, saltos de línea iguales y sin caracteres que un .xlsx no admite. */
CORR.txt = function (s) {
  return String(s === null || s === undefined ? '' : s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').trim();
};
CORR.norm = function (s) { return TOP.norm(CORR.txt(s)).replace(/\s+/g, ' '); };
CORR.vacio = function (v) { return v === null || v === undefined || (typeof v === 'string' && CORR.txt(v) === '') || (Array.isArray(v) && !v.length); };

/** Lo que se escribe en la celda para un valor de la base. */
CORR.mostrar = function (c, v, M) {
  if (CORR.vacio(v)) return null;
  if (c.tipo === 'fecha' || c.tipo === 'fh') return CORR.aFechaX(v) || String(v);
  if (c.tipo === 'bool') return v === true ? 'SI' : (v === false ? 'NO' : String(v));
  if (c.tipo === 'actividad') return M.acts[v] || '#' + v;
  if (c.tipo === 'opcion') return String(ENC.etiqueta(c.k.substring(2), v));
  if (c.tipo === 'codigos') return Array.isArray(v) ? v.join(';') : String(v);
  if (c.tipo === 'numero' || c.tipo === 'entero') return isNaN(v) ? String(v) : Number(v);
  return CORR.txt(typeof v === 'object' ? JSON.stringify(v) : v);
};
/** Igual que mostrar, pero para leer en pantalla. */
CORR.legible = function (c, v, M) {
  var x = CORR.mostrar(c, v, M);
  if (!(x instanceof Date)) return x === null ? '(vacío)' : String(x);
  var s = x.toISOString();
  return TOP.fecha(s.substring(0, 10)) + (c.tipo === 'fh' ? ' ' + s.substring(11, 19) : '');
};

/** Contenido simple de una celda de ExcelJS: { v } o { malo } si no se puede usar. */
CORR.crudo = function (v) {
  if (v === null || v === undefined) return { v: null };
  if (v instanceof Date) return isNaN(v.getTime()) ? { malo: 'fecha no válida' } : { v: v };
  if (typeof v === 'object') {
    if (v.error) return { malo: 'la celda tiene el error ' + v.error };
    if (v.formula !== undefined || v.sharedFormula !== undefined) {
      return v.result === undefined || v.result === null ? { malo: 'la fórmula no tiene resultado guardado: pega el valor' } : CORR.crudo(v.result);
    }
    if (v.richText) return { v: v.richText.map(function (x) { return x.text; }).join('') };
    if (v.text !== undefined) return CORR.crudo(v.text);
    return { malo: 'contenido no reconocido' };
  }
  return { v: v };
};

/** ¿La celda sigue mostrando lo mismo que se escribió al descargar? */
CORR.mismaCelda = function (v, d) {
  if (CORR.vacio(v) || CORR.vacio(d)) return CORR.vacio(v) && CORR.vacio(d);
  if (d instanceof Date) return v instanceof Date && Math.round(v.getTime() / 1000) === Math.round(d.getTime() / 1000);
  if (typeof d === 'number') {
    if (v instanceof Date) v = v.getTime() / 86400000 + 25569;   // duraciones [h]:mm:ss
    return !isNaN(v) && Math.abs(Number(v) - d) < 0.000006;
  }
  return !(v instanceof Date) && CORR.txt(v) === CORR.txt(d);
};

CORR.SI = ['si', 's', 'true', 'verdadero', '1'];
CORR.NO = ['no', 'n', 'false', 'falso', '0'];

/** Celda → valor del contrato: { v } o { err }. */
CORR.interpretar = function (c, v, M) {
  if (CORR.vacio(v)) return { v: null };
  var s = v instanceof Date ? '' : CORR.txt(v), n = v instanceof Date ? '' : CORR.norm(v), x, hallado = null;
  var enLista = function (lista) { return lista.filter(function (o) { return CORR.norm(o) === n; })[0]; };
  switch (c.tipo) {
    case 'fecha':
    case 'fh':
      x = typeof v === 'boolean' ? null : CORR.leerFecha(v);
      if (!x) return { err: 'no es una fecha válida (usa dd/mm/aaaa' + (c.tipo === 'fh' ? ' hh:mm:ss, con el día y la hora' : '') + ')' };
      return { v: c.tipo === 'fecha' ? x.substring(0, 10) : x + '-05:00' };
    case 'numero':
      x = typeof v === 'number' ? v : (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s) ? Number(s.replace(/\./g, '').replace(',', '.')) : (/^-?\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN));
      if (isNaN(x)) return { err: 'no es un número' };
      if (x < c.min || x > c.max) return { err: 'debe estar entre ' + c.min + ' y ' + c.max };
      return { v: Math.round(x * 100 + 1e-7) / 100 };
    case 'entero':
      x = typeof v === 'number' ? v : (/^\d+([.,]0+)?$/.test(s) ? parseInt(s, 10) : NaN);
      return c.valores.indexOf(x) < 0 ? { err: 'usa uno de estos códigos: ' + c.valores.join(', ') } : { v: x };
    case 'bool':
    case 'ergo':
      if (c.tipo === 'ergo' && ['ns', 'nc', 'ns/nc'].indexOf(n) > -1) return { v: 'NS' };
      x = CORR.SI.indexOf(n) > -1 ? true : (CORR.NO.indexOf(n) > -1 ? false : null);
      return x === null ? { err: c.tipo === 'bool' ? 'usa SI o NO' : 'usa SI, NO o NS' } : { v: c.tipo === 'bool' ? x : (x ? 'SI' : 'NO') };
    case 'resultado':
      x = { c: 'C', cumple: 'C', nc: 'NC', 'no cumple': 'NC', na: 'NA', 'n/a': 'NA', 'no aplica': 'NA' }[n];
      return x ? { v: x } : { err: 'usa C, NC o NA' };
    case 'actividad':
      Object.keys(M.acts).forEach(function (id) { if (hallado === null && (CORR.norm(M.acts[id]) === n || '#' + id === s)) hallado = Number(id); });
      return hallado === null ? { err: 'la actividad no está en la lista' } : { v: hallado };
    case 'lista':
      x = enLista(M.listas[c.lista]);
      return x === undefined ? { err: 'no está en la lista de ' + c.h.toLowerCase() } : { v: x };
    case 'opcion':
      c.op.forEach(function (o) { if (hallado === null && (CORR.norm(o[0]) === n || CORR.norm(o[1]) === n)) hallado = o[0]; });
      return hallado === null ? { err: 'no es una opción de la lista' } : { v: hallado };
    case 'codigos':
      x = (s.match(/\d+/g) || []).map(Number);
      if (!x.length || /[a-z]/i.test(s) || x.some(function (y) { return c.codigos.indexOf(y) < 0; })) return { err: 'usa códigos separados por «;» (' + c.codigos.join(', ') + ')' };
      if (x.some(function (y, i) { return x.indexOf(y) !== i; })) return { err: 'hay un código repetido' };
      if (c.max && x.length > c.max) return { err: 'son ' + c.max + ' códigos como máximo' };
      return { v: c.conjunto ? x.sort(function (a, b) { return a - b; }) : x };
    case 'dni':
      if (v instanceof Date) return { err: 'Excel lo convirtió en fecha: escríbelo como texto' };
      x = s.toUpperCase().replace(/[\s.-]/g, '');
      if (/^\d{1,7}$/.test(x)) x = ('00000000' + x).slice(-8);   // Excel come los ceros a la izquierda
      return /^[0-9A-Z]{8,12}$/.test(x) ? { v: x } : { err: 'no es un documento válido (8 a 12 caracteres)' };
    default:
      if (v instanceof Date) return { err: 'Excel lo convirtió en fecha: escríbelo como texto' };
      return { v: c.mayus ? s.toUpperCase() : s };
  }
};

/** ¿Dos valores del contrato son equivalentes? (null, '' y [] lo son). */
CORR.equivale = function (c, a, b) {
  if (CORR.vacio(a) || CORR.vacio(b)) return CORR.vacio(a) && CORR.vacio(b);
  if (Array.isArray(a) && Array.isArray(b)) {
    var j = function (l) { l = l.map(String); return (c.conjunto ? l.sort() : l).join(';'); };
    return j(a) === j(b);
  }
  if (c.tipo === 'numero' || c.tipo === 'entero' || c.tipo === 'actividad') return Number(a) === Number(b);
  return CORR.txt(a) === CORR.txt(b);
};

/* ================================================================ modelo: filas de la base → valores por hoja */
/** d: { evals, tiempos, cump, reba, ergo, enc, actividades, items, fundos, materiales } tal como vienen de Supabase. */
CORR.modelo = function (d) {
  var M = { t: {}, acts: {}, items: {}, listas: {} }, porCod = {}, orden = {};
  var evals = d.evals.slice().sort(function (a, b) { return a.codigo < b.codigo ? -1 : 1; });
  evals.forEach(function (e, i) { porCod[e.id] = e; orden[e.id] = i; });
  d.actividades.forEach(function (a) { M.acts[a.id] = a.nombre; });
  d.items.forEach(function (i) { M.items[i.id] = { tipo: i.tipo, presentacion: i.presentacion, numero: i.numero, descripcion: i.descripcion, orden: i.orden }; });
  // Las listas incluyen lo que ya existe en la base aunque hoy no esté activo.
  var unir = function (lista, k) {
    var v = {}, r = [];
    lista.concat(evals.map(function (e) { return e[k]; })).forEach(function (x) { x = CORR.txt(x); if (x && !v[CORR.norm(x)]) { v[CORR.norm(x)] = true; r.push(x); } });
    return r;
  };
  M.listas.fundo = unir(d.fundos, 'fundo');
  M.listas.material = unir(d.materiales, 'material');
  // Inicio y Fin de jornada ya no son etapas (0052): no se ofrecen en el desplegable.
  var acts = d.actividades.filter(function (a) { return TOP.ID_JORNADA.indexOf(a.id) < 0; });
  M.listas.actividad = acts.filter(function (a) { return a.activo; }).concat(acts.filter(function (a) { return !a.activo; })).map(function (a) { return a.nombre; });

  // Sin repetidos (una página puede solaparse si alguien registra durante la descarga) y solo de evaluaciones descargadas.
  var de = function (filas, clave, cmp) {
    var v = {};
    return filas.filter(function (x) { var k = clave(x); if (v[k] || !porCod[x.evaluacion_id]) return false; v[k] = true; return true; })
      .sort(function (a, b) { return orden[a.evaluacion_id] - orden[b.evaluacion_id] || cmp(a, b); });
  };
  var nada = function () { return 0; }, porId = function (x) { return x.id; }, porEval = function (x) { return x.evaluacion_id; };
  var valores = function (t, leer) {
    var v = {};
    CORR.hoja(t).edita.forEach(function (c) {
      var x = leer(c);
      if (c.tipo === 'fh') x = CORR.aLima(x);
      v[c.k] = x === undefined ? null : x;
    });
    return v;
  };
  var directo = function (x) { return function (c) { return x[c.k]; }; };
  var deJson = function (x) { return function (c) { return c.k.charAt(1) !== ':' ? x[c.k] : ((c.k.charAt(0) === 'd' ? x.dolor : x.respuestas) || {})[c.k.substring(2)]; }; };
  var numerar = function () { var n = {}; return function (id) { n[id] = (n[id] || 0) + 1; return n[id]; }; };

  M.t.evaluaciones = evals.map(function (e) {
    return { id: e.id, codigo: e.codigo, presentacion: e.presentacion, evaluador: e.evaluador_txt, v: valores('evaluaciones', directo(e)) };
  });
  var nT = numerar(), nR = numerar();
  M.t.tiempos = de(d.tiempos, porId, function (a, b) { return new Date(a.inicio) - new Date(b.inicio) || a.id - b.id; }).map(function (x) {
    return { id: String(x.id), evaluacion_id: x.evaluacion_id, n: nT(x.evaluacion_id), dur: x.duracion_seg, v: valores('tiempos', directo(x)) };
  });
  var clave = function (x) { return x.evaluacion_id + '|' + x.item_id + '|' + x.ronda; }, ord = function (x) { return (M.items[x.item_id] || {}).orden || 0; };
  M.t.cumplimiento = de(d.cump, clave, function (a, b) { return a.ronda - b.ronda || ord(a) - ord(b) || a.item_id - b.item_id; }).map(function (x) {
    return { id: clave(x), evaluacion_id: x.evaluacion_id, item_id: x.item_id, ronda: x.ronda, v: valores('cumplimiento', directo(x)) };
  });
  M.t.reba = de(d.reba, porId, function (a, b) { return a.id - b.id; }).map(function (x) {
    return { id: String(x.id), evaluacion_id: x.evaluacion_id, n: nR(x.evaluacion_id), puntaje: x.puntaje_final, riesgo: x.riesgo, v: valores('reba', directo(x)) };
  });
  M.t.ergonomia = de(d.ergo, porEval, nada).map(function (x) { return { id: x.evaluacion_id, evaluacion_id: x.evaluacion_id, v: valores('ergonomia', deJson(x)) }; });
  M.t.encuesta = de(d.enc, porEval, nada).map(function (x) { return { id: x.evaluacion_id, evaluacion_id: x.evaluacion_id, v: valores('encuesta', deJson(x)) }; });
  return CORR.indexar(M);
};
CORR.indexar = function (M) {
  M.ev = {};
  M.t.evaluaciones.forEach(function (e) { M.ev[e.id] = e; });
  return M;
};

/* ================================================================ armar el libro */
CORR.cols = function (H) { return [{ h: 'ID', w: 10, id: true, ro: function (f) { return H.num ? Number(f.id) : f.id; } }].concat(H.cols); };
/** Valor para una hoja base: JSON (conserva tipo, saltos de línea y espacios tal como están en la base). */
CORR.json = function (v) {
  if (v === null || v === undefined) return null;
  return JSON.stringify(v).replace(/[\uFFFE\uFFFF]/g, function (c) { return '\\u' + c.charCodeAt(0).toString(16); }).replace(/_x/g, '\\u005fx');
};

CORR.armarLibro = function (ExcelJS, M, descargado) {
  var wb = new ExcelJS.Workbook(), rangos = {}, letra = function (ws, i) { return ws.getColumn(i).letter; };
  wb.creator = 'Integra · Don Ricardo';
  var ins = wb.addWorksheet('Instrucciones');
  CORR.instrucciones(ins, descargado);

  var listas = [['actividad', 'Actividad', M.listas.actividad], ['fundo', 'Fundo', M.listas.fundo], ['material', 'Material', M.listas.material],
    ['sino', 'SI / NO', ['SI', 'NO']], ['ergo', 'Ergonomía', ['SI', 'NO', 'NS']], ['resultado', 'Resultado', ['C', 'NC', 'NA']]];
  CORR.hoja('encuesta').edita.forEach(function (c) { if (c.tipo === 'opcion') listas.push([c.lista, c.h, c.op.map(function (o) { return o[1]; })]); });
  listas.forEach(function (l, i) {
    // La letra de la columna se calcula antes de crear la hoja Listas, que va después de las de datos.
    var col = letra(ins, i + 1);
    rangos[l[0]] = 'Listas!$' + col + '$2:$' + col + '$' + (Math.max(l[2].length, 1) + 1);
  });

  CORR.hojas().forEach(function (H) {
    var cols = CORR.cols(H), filas = M.t[H.t], ws = wb.addWorksheet(H.nombre, { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] });
    ws.columns = cols.map(function (c) {
      var st = {};
      if (c.fmt || c.tipo === 'fecha' || c.tipo === 'fh') st.numFmt = c.fmt || (c.tipo === 'fecha' ? CORR.FECHA : CORR.FH);
      else if (['texto', 'dni', 'codigos', 'lista'].indexOf(c.tipo) > -1) st.numFmt = '@';
      if (!c.k) {
        st.font = { color: { argb: 'FF7F7F7F' } };
        st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
      }
      return { width: c.w, style: st };
    });
    ws.getRow(1).values = cols.map(function (c) { return c.h; });
    filas.forEach(function (f) {
      ws.addRow(cols.map(function (c) {
        var x = c.k ? CORR.mostrar(c, f.v[c.k], M) : c.ro(f, M);
        if (typeof x === 'string') x = x.replace(/_x([0-9a-f]{4})_/gi, '_x005F_x$1_');   // Excel lo leería como un carácter
        return x === undefined || x === '' ? null : x;
      }));
    });
    cols.forEach(function (c, i) {
      var cel = ws.getRow(1).getCell(i + 1);
      cel.numFmt = 'General';
      cel.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.k ? 'FF0097CE' : 'FF7F7F7F' } };
      cel.alignment = { vertical: 'middle', wrapText: true };
      if (!c.k || !filas.length) return;
      var dv = { allowBlank: !c.req, showErrorMessage: true, errorTitle: c.h.substring(0, 30) };
      if (c.lista) { dv.type = 'list'; dv.formulae = [rangos[c.lista]]; dv.error = 'Elige un valor de la lista.'; }
      else if (c.tipo === 'entero') {
        dv.type = 'whole'; dv.operator = 'between'; dv.formulae = [c.valores[0], c.valores[c.valores.length - 1]];
        dv.error = 'Usa un código de ' + c.valores[0] + ' a ' + c.valores[c.valores.length - 1] + ' (ver Instrucciones).';
      } else return;
      var l = letra(ws, i + 1);
      ws.dataValidations.add(l + '2:' + l + (filas.length + 1), dv);
    });
    ws.getRow(1).height = H.t === 'ergonomia' || H.t === 'encuesta' || H.t === 'reba' ? 78 : 34;
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: filas.length + 1, column: cols.length } };
  });

  var wl = wb.addWorksheet('Listas', { state: 'hidden' });
  listas.forEach(function (l, i) {
    wl.getColumn(i + 1).width = 28;
    [l[1]].concat(l[2]).forEach(function (x, j) { wl.getCell(j + 1, i + 1).value = x; });
  });

  // Hojas base: muy ocultas (no salen en «Mostrar»). Cada valor como JSON.
  CORR.hojas().forEach(function (H) {
    var wo = wb.addWorksheet('_base_' + H.t, { state: 'veryHidden' });
    wo.addRow(['ID'].concat(H.extra, H.edita.map(function (c) { return c.k; })));
    M.t[H.t].forEach(function (f) {
      wo.addRow([f.id].concat(H.extra.map(function (k) { return CORR.json(f[k]); }), H.edita.map(function (c) { return CORR.json(f.v[c.k]); })));
    });
  });
  var wc = wb.addWorksheet('_base_catalogo', { state: 'veryHidden' });
  Object.keys(M.acts).forEach(function (id) { wc.addRow(['actividad', id, CORR.json(M.acts[id])]); });
  Object.keys(M.items).forEach(function (id) { wc.addRow(['item', id, CORR.json(M.items[id])]); });
  ['fundo', 'material'].forEach(function (k) { M.listas[k].forEach(function (x, i) { wc.addRow([k, String(i), CORR.json(x)]); }); });
  var wm = wb.addWorksheet('_meta', { state: 'veryHidden' });
  wm.addRow(['formato', 'TOP_CORRECCION']);
  wm.addRow(['version', String(CORR.VERSION)]);
  wm.addRow(['descargado', descargado]);
  return wb;
};

CORR.instrucciones = function (ws, descargado) {
  ws.getColumn(1).width = 118;
  ws.getColumn(1).alignment = { wrapText: true, vertical: 'top' };
  var cod = function (l) { return l.map(function (o) { return o[0] + ' = ' + o[1]; }).join(' · '); };
  var f = [['Corrección masiva · Estudio de cosechador TOP', 14],
    ['Descargado el ' + TOP.fecha(descargado.substring(0, 10)) + ' ' + descargado.substring(11, 16) + ' (hora de Lima). Trae todas las evaluaciones, también las anuladas.'], [''],
    ['Cómo se usa', 12],
    ['1. Corrige directamente las celdas de las columnas con cabecera AZUL. Lo que no toques no cambia.'],
    ['2. Las columnas con cabecera GRIS son de referencia: no las cambies. El ID une cada fila con Integra.'],
    ['3. Puedes ordenar y filtrar (ordena siempre la hoja completa, no solo algunas columnas).'],
    ['4. No se crean ni se borran filas: una fila nueva se ignora y una fila que borres se queda como está en Integra.'],
    ['5. Para borrar un dato, deja la celda vacía. Los datos obligatorios (fecha, cosechador, actividad, inicio…) no pueden quedar vacíos.'],
    ['6. Fechas y horas: dd/mm/aaaa hh:mm:ss, en hora de Lima. Si cambias la fecha de una evaluación, sus tomas de la hoja Tiempos no se mueven solas.'],
    ['7. Guarda como .xlsx y súbelo en Estudio TOP › Evaluar › Corrección masiva. Antes de guardar verás cada cambio.'],
    ['8. Si alguien cambió un dato en Integra después de esta descarga, esa celda se rechaza: descarga de nuevo y repite la corrección.'],
    ['9. Los puntajes REBA se vuelven a calcular solos en Integra.'], [''],
    ['Códigos de la hoja REBA', 12]];
  TOP.REBA_SEG.forEach(function (s) {
    if (s.op.length) f.push([s.t + ': ' + cod(s.op.map(function (o) { return [o.v, o.t]; }))]);
    s.mods.forEach(function (m) { if (m.valor) f.push([s.t + ', flexión de rodilla: ' + m.valor + ' = ' + m.t + ' (0 = no aplica)']); });
  });
  f.push([''], ['Códigos de las demás hojas', 12], ['Estándares, Resultado: C = Cumple · NC = No cumple · NA = No aplica'],
    ['Ergonomía, respuestas: SI, NO o NS (no sabe / no contesta)'],
    ['Ergonomía, Cuándo duele: ' + cod(TOP.MOMENTOS) + '. Varios se separan con «;» (ej. 1;3).'],
    ['Encuesta, factores que quitan tiempo: ' + cod(ENC.OP.p6) + '. Hasta 3, en orden de importancia (ej. 4;1;7).']);
  f.forEach(function (x) {
    var r = ws.addRow([x[0]]);
    if (x[1]) r.font = { bold: true, size: x[1], color: { argb: 'FF0097CE' } };
  });
};

/* ================================================================ leer el libro */
CORR.OTRO_ARCHIVO = 'Este Excel no es el archivo descargado de Corrección masiva (le faltan sus hojas de control). Usa «Descargar todo», corrige ese mismo archivo y súbelo.';

CORR.leerLibro = function (wb) {
  var tabla = function (nombre) {
    var ws = wb.getWorksheet(nombre);
    if (!ws) throw new Error(CORR.OTRO_ARCHIVO);
    var filas = [];
    ws.eachRow(function (r) { filas.push(r); });
    return filas;
  };
  var plano = function (r, i) { var c = CORR.crudo(r.getCell(i).value); return CORR.vacio(c.v) ? null : String(c.v); };
  var json = function (r, i) { var s = plano(r, i); return s === null ? null : JSON.parse(s); };
  var meta = {}, M = { t: {}, acts: {}, items: {}, listas: { fundo: [], material: [] } }, datos = {};
  tabla('_meta').forEach(function (r) { meta[plano(r, 1)] = plano(r, 2); });
  if (meta.formato !== 'TOP_CORRECCION') throw new Error(CORR.OTRO_ARCHIVO);
  if (meta.version !== String(CORR.VERSION)) throw new Error('El archivo es de otra versión de Integra. Descárgalo de nuevo y repite la corrección.');
  try {
    tabla('_base_catalogo').forEach(function (r) {
      var k = plano(r, 1), id = plano(r, 2), v = json(r, 3);
      if (k === 'actividad') M.acts[id] = v; else if (k === 'item') M.items[id] = v; else M.listas[k].push(v);
    });
    CORR.hojas().forEach(function (H) {
      var filas = tabla('_base_' + H.t), pos = {};
      filas[0].eachCell(function (c, i) { pos[String(c.value)] = i; });
      H.extra.concat(H.edita.map(function (c) { return c.k; })).forEach(function (k) { if (!pos[k]) throw new Error(CORR.OTRO_ARCHIVO); });
      M.t[H.t] = filas.slice(1).map(function (r) {
        var f = { id: plano(r, 1), v: {} };
        H.extra.forEach(function (k) { f[k] = json(r, pos[k]); });
        H.edita.forEach(function (c) { f.v[c.k] = json(r, pos[c.k]); });
        if (H.t === 'cumplimiento') CORR.mezclar(f, H.k(f.id));
        else if (H.t === 'ergonomia' || H.t === 'encuesta') f.evaluacion_id = f.id;
        return f;
      });
    });
  } catch (e) {
    throw e instanceof SyntaxError ? new Error('Las hojas de control del Excel están dañadas. Descarga el archivo de nuevo.') : e;
  }
  CORR.indexar(M);

  CORR.hojas().forEach(function (H) {
    var ws = wb.getWorksheet(H.nombre);
    if (!ws) return;
    var cols = CORR.cols(H), d = { pos: {}, filas: [], repetidas: [], faltan: [] }, cab = 0;
    for (var i = 1; i <= Math.min(10, ws.rowCount) && !cab; i++) {
      ws.getRow(i).eachCell(function (c) { if (CORR.norm(CORR.crudo(c.value).v) === 'id') cab = i; });
    }
    if (cab) {
      var porTitulo = {};
      cols.forEach(function (c, j) { porTitulo[CORR.norm(c.h)] = j; });
      ws.getRow(cab).eachCell(function (c, col) {
        var j = porTitulo[CORR.norm(CORR.crudo(c.value).v)];
        if (j === undefined) return;
        if (d.pos[j]) d.repetidas.push(cols[j].h); else d.pos[j] = col;
      });
      cols.forEach(function (c, j) { if (!d.pos[j]) d.faltan.push(c.h); });
      ws.eachRow(function (r, n) {
        if (n <= cab) return;
        var cel = cols.map(function (c, j) { return d.pos[j] ? CORR.crudo(r.getCell(d.pos[j]).value) : undefined; });
        if (cel.some(function (x) { return x && (x.malo || !CORR.vacio(x.v)); })) d.filas.push({ n: n, cel: cel });
      });
    }
    d.sinCab = !cab;
    datos[H.t] = d;
  });
  return { meta: meta, M: M, datos: datos };
};

/* ================================================================ comparar con la base
 * → { cambios (p_cambios), detalle (para la vista previa), errores, avisos, hojas: [{ nombre, filas, celdas }] } */
CORR.comparar = function (L) {
  var M = L.M, R = { cambios: [], detalle: [], errores: [], avisos: [], hojas: [], celdas: 0 }, nuevo = {};
  var err = function (ref, campo, m) { R.errores.push({ ref: ref, campo: campo, mensaje: m }); };
  var varios = function (l, n) { return l.slice(0, n || 8).join(', ') + (l.length > (n || 8) ? ' y ' + (l.length - (n || 8)) + ' más' : ''); };

  CORR.hojas().forEach(function (H) {
    var d = L.datos[H.t], cols = CORR.cols(H), base = {}, vistos = {}, sinId = [], ajenos = [], grises = [], tot = { nombre: H.nombre, filas: 0, celdas: 0 };
    nuevo[H.t] = {};
    M.t[H.t].forEach(function (f) { base[f.id] = f; });
    if (!d) { R.avisos.push('Falta la hoja ' + H.nombre + ': no se corrige nada de ella.'); return; }
    if (d.sinCab) { err(H.nombre, null, 'no encontré la fila de cabeceras con la columna ID'); return; }
    if (d.repetidas.length) { err(H.nombre, null, 'columna repetida: ' + varios(d.repetidas)); return; }
    if (d.faltan.length) R.avisos.push(H.nombre + ': faltan columnas (' + varios(d.faltan) + '); no se corrigen.');
    d.filas.forEach(function (fila) {
      var ref = H.nombre + ' fila ' + fila.n, id = CORR.txt(fila.cel[0].v), f;
      if (!id) { sinId.push(fila.n); return; }
      f = base[id];
      if (!f) { ajenos.push(fila.n); return; }
      if (vistos[id]) { err(ref, 'ID', 'el ID está repetido (ya está en la fila ' + vistos[id] + ')'); return; }
      vistos[id] = fila.n;
      var mal = null, gris = false;
      cols.forEach(function (c, j) {
        var x = fila.cel[j];
        if (c.k || c.id || !x) return;
        if (!x.malo && CORR.mismaCelda(x.v, c.ro(f, M))) return;
        if (c.ident && !x.malo && !CORR.vacio(x.v)) mal = mal || c.h; else gris = true;
      });
      if (mal) { err(ref, mal, 'no corresponde al ID de la fila. ¿Se ordenaron solo algunas columnas? Vuelve al archivo original y ordena la hoja completa'); return; }
      if (gris) grises.push(fila.n);

      var antes = {}, despues = {}, n = 0;
      cols.forEach(function (c, j) {
        var x = fila.cel[j], b, v;
        if (!c.k || !x) return;
        b = f.v[c.k];
        if (x.malo) { err(ref, c.h, x.malo); return; }
        if (CORR.mismaCelda(x.v, CORR.mostrar(c, b, M))) return;
        v = CORR.interpretar(c, x.v, M);
        if (v.err) { err(ref, c.h, '«' + (x.v instanceof Date ? CORR.legible({ tipo: 'fh' }, x.v.toISOString(), M) : CORR.txt(x.v)) + '» ' + v.err); return; }
        if (CORR.equivale(c, b, v.v)) return;
        if (c.req && v.v === null) { err(ref, c.h, 'es obligatorio: no puede quedar vacío'); return; }
        antes[c.k] = b; despues[c.k] = v.v; n++;
        var ev = H.t === 'evaluaciones' ? f : (M.ev[f.evaluacion_id] || { v: {} });
        R.detalle.push({ ref: ref, codigo: ev.codigo, cosechador: ev.v.cosechador, campo: c.h, antes: CORR.legible(c, b, M), despues: CORR.legible(c, v.v, M) });
      });
      if (!n) return;
      R.cambios.push({ t: H.t, k: H.k(id), ref: ref, antes: antes, despues: despues });
      nuevo[H.t][id] = { f: f, ref: ref, v: despues };
      tot.filas++; tot.celdas += n; R.celdas += n;
    });
    var faltan = M.t[H.t].length - Object.keys(vistos).length;
    if (sinId.length) R.avisos.push(H.nombre + ': ' + sinId.length + ' filas sin ID, se ignoran (fila ' + varios(sinId) + ').');
    if (ajenos.length) R.avisos.push(H.nombre + ': ' + ajenos.length + ' filas con un ID que no es de esta descarga, se ignoran (fila ' + varios(ajenos) + ').');
    if (faltan) R.avisos.push(H.nombre + ': faltan ' + faltan + ' filas de la descarga; en Integra se quedan como están.');
    if (grises.length) R.avisos.push(H.nombre + ': se cambiaron columnas grises en ' + grises.length + ' filas; esos cambios se ignoran (fila ' + varios(grises) + ').');
    if (tot.filas >= 50 && tot.filas > M.t[H.t].length * 0.25) R.avisos.push(H.nombre + ': cambian ' + tot.filas + ' de ' + M.t[H.t].length + ' filas. Si no lo esperabas, puede que se hayan ordenado solo algunas columnas.');
    R.hojas.push(tot);
  });
  CORR.revisarHoras(M, nuevo, R, err);
  return R;
};

/** Reglas entre celdas: fin antes que inicio (error); cruces y días distintos que provoca la corrección (avisos). */
CORR.revisarHoras = function (M, nuevo, R, err) {
  var valor = function (t, f, k) { var x = nuevo[t][f.id]; return x && x.v[k] !== undefined ? x.v[k] : f.v[k]; };
  var toca = function (x, ks) { return ks.some(function (k) { return x.v[k] !== undefined; }); };
  [['evaluaciones', 'jornada_inicio', 'jornada_fin', 'Fin de jornada'], ['tiempos', 'inicio', 'fin', 'Fin']].forEach(function (r) {
    Object.keys(nuevo[r[0]]).forEach(function (id) {
      var x = nuevo[r[0]][id], i = valor(r[0], x.f, r[1]), f = valor(r[0], x.f, r[2]);
      if (toca(x, [r[1], r[2]]) && i && f && f < i) err(x.ref, r[3], 'el fin queda antes que el inicio');
    });
  });

  var porEval = {}, evs = {}, vistos = {};
  M.t.tiempos.forEach(function (f) { (porEval[f.evaluacion_id] = porEval[f.evaluacion_id] || []).push(f); });
  var nombre = function (f) { return 'toma ' + f.n + ' (' + (M.acts[valor('tiempos', f, 'actividad_id')] || '—') + ')'; };
  var cruza = function (ai, af, bi, bf) { return !!(ai && af && bi && bf && ai < bf && bi < af); };
  var fuera = function (i, f, dia) { return !!dia && ((!!i && i.substring(0, 10) !== dia) || (!!f && f.substring(0, 10) !== dia)); };
  Object.keys(nuevo.tiempos).forEach(function (id) {
    var x = nuevo.tiempos[id], a = x.f;
    if (!toca(x, ['inicio', 'fin'])) return;
    evs[a.evaluacion_id] = true;
    var i = valor('tiempos', a, 'inicio'), f = valor('tiempos', a, 'fin');
    porEval[a.evaluacion_id].forEach(function (b) {
      var par = [a.id, b.id].sort().join('|');
      if (b === a || vistos[par]) return;
      vistos[par] = true;
      if (cruza(i, f, valor('tiempos', b, 'inicio'), valor('tiempos', b, 'fin')) && !cruza(a.v.inicio, a.v.fin, b.v.inicio, b.v.fin)) {
        R.avisos.push(x.ref + ' · ' + (M.ev[a.evaluacion_id] || {}).codigo + ': la ' + nombre(a) + ' se cruza con la ' + nombre(b) + '.');
      }
    });
  });
  Object.keys(nuevo.evaluaciones).forEach(function (id) { if (toca(nuevo.evaluaciones[id], ['fecha'])) evs[id] = true; });
  Object.keys(evs).forEach(function (id) {
    var e = M.ev[id];
    if (!e) return;
    var dia = valor('evaluaciones', e, 'fecha'), l = (porEval[id] || []).filter(function (t) {
      return fuera(valor('tiempos', t, 'inicio'), valor('tiempos', t, 'fin'), dia) && !fuera(t.v.inicio, t.v.fin, e.v.fecha);
    });
    if (l.length) R.avisos.push(e.codigo + ': ' + l.length + (l.length === 1 ? ' toma queda' : ' tomas quedan') + ' en un día distinto a la fecha de la evaluación (' + TOP.fecha(dia) + ').');
  });
};

/* ================================================================ descarga desde Supabase */
/** Todas las filas de una tabla, de 1000 en 1000 y con orden estable. Comprueba que no falte ninguna. */
CORR.traer = function (tabla, campos, orden) {
  var PAG = 1000, filas = [], total = null;
  var pagina = function (desde) {
    var q = sb.from(tabla).select(campos, desde ? undefined : { count: 'exact' });
    orden.forEach(function (k) { q = q.order(k, { ascending: true }); });
    return q.range(desde, desde + PAG - 1).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      if (!desde) total = r.count;
      filas = filas.concat(r.data || []);
      if ((r.data || []).length === PAG) return pagina(desde + PAG);
      if (total && filas.length < total) throw new Error('La descarga quedó incompleta (' + tabla + '). Inténtalo de nuevo.');
      return filas;
    });
  };
  return pagina(0);
};

CORR.cargarTodo = function () {
  var dir = function (t) { return CORR.hoja(t).edita.map(function (c) { return c.k; }).join(','); };
  return Promise.all([TOP.cargarCatalogos(),
    CORR.traer('top_evaluaciones', 'id,codigo,presentacion,evaluador_txt,' + dir('evaluaciones'), ['id']),
    CORR.traer('top_tiempos', 'id,evaluacion_id,duracion_seg,' + dir('tiempos'), ['id']),
    CORR.traer('top_cumplimiento', 'evaluacion_id,item_id,ronda,' + dir('cumplimiento'), ['evaluacion_id', 'item_id', 'ronda']),
    CORR.traer('top_reba', 'id,evaluacion_id,puntaje_final,riesgo,' + dir('reba'), ['id']),
    CORR.traer('top_ergonomia', 'evaluacion_id,respuestas,dolor', ['evaluacion_id']),
    CORR.traer('top_encuestas', 'evaluacion_id,acepto,respuestas', ['evaluacion_id']),
    CORR.traer('top_estandar_items', 'id,tipo,presentacion,numero,descripcion,orden', ['id'])
  ]).then(function (r) {
    return { evals: r[1], tiempos: r[2], cump: r[3], reba: r[4], ergo: r[5], enc: r[6], items: r[7],
      actividades: TOP.todas, fundos: TOP.listas.fundo, materiales: TOP.listas.material };
  });
};

CORR.descargar = function (btn) {
  var nota = DR.$('#corrEstado');
  btn.classList.add('cargando');
  nota.textContent = 'Trayendo todos los registros…';
  Promise.all([REPORTE.lib('../../vendor/exceljs.min.js', 'ExcelJS'), CORR.cargarTodo()]).then(function (r) {
    nota.textContent = 'Armando el Excel…';
    return new Promise(function (ok) { setTimeout(ok, 60); }).then(function () {
      var ahora = CORR.aLima(new Date().toISOString()), M = CORR.modelo(r[1]);
      return CORR.armarLibro(r[0], M, ahora).xlsx.writeBuffer().then(function (buf) {
        REPORTE.descargar(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
          'Correccion_TOP_' + ahora.substring(0, 16).replace('T', '_').replace(':', '') + '.xlsx');
        nota.textContent = 'Descargado: ' + CORR.hojas().map(function (H) { return DR.num(M.t[H.t].length) + ' en ' + H.nombre; }).join(' · ') + '.';
        DR.toast('Excel descargado.');
      });
    });
  }).catch(function (e) { nota.textContent = ''; DR.toast(e.message, 'error'); }).then(function () { btn.classList.remove('cargando'); });
};

/* ================================================================ interfaz */
/** Mientras se revisa o se guarda una corrección, la página no se recarga sola por versión nueva. */
CORR.ocupado = function () { return CORR.enviando || !!(CORR.previa && document.getElementById('corrPrevia')); };

CORR.pintar = function (cont) {
  var migas = '<div class="vista"><div class="migas"><button type="button" id="corrVolver">Evaluaciones</button><span class="sep">›</span><button type="button" disabled>Corrección masiva</button></div>';
  CORR.previa = null;
  CORR.turno++;
  if (!AT.esAdmin()) {
    cont.innerHTML = migas + '<div class="panel"><div class="aviso alerta"><b>No autorizado.</b><br>La corrección masiva es solo para administradores.</div></div></div>';
  } else {
    cont.innerHTML = migas + UI.encabezado('Estudio TOP › Evaluar', 'Corrección masiva', 'Descarga todos los registros en Excel, corrige las celdas y sube el mismo archivo.') +
      '<section class="panel entra top-carga"><h2>1. Descargar todo</h2><div class="sub">Evaluaciones (también anuladas), tiempos, estándares, REBA, ergonomía y encuesta.</div>' +
      '<div class="top-carga-pasos"><button type="button" class="btn sec" id="btnCorrBajar">' + DR.ICONOS.subir.replace('M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5', 'M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5') + 'Descargar todo</button></div>' +
      '<div class="ayuda-campo top-corr-nota" id="corrEstado" role="status"></div></section>' +
      '<section class="panel entra top-carga"><h2>2. Subir el Excel corregido</h2><div class="sub">Cambia solo las columnas con cabecera azul. No se crean ni se borran filas. Verás los cambios antes de guardarlos.</div>' +
      '<div class="top-carga-pasos"><button type="button" class="btn verde" id="btnCorrSubir">' + DR.ICONOS.subir + 'Subir Excel corregido</button>' +
      '<input type="file" id="archCorr" accept=".xlsx" class="oculto"></div><div id="corrPrevia" aria-live="polite"></div></section></div>';
    DR.entrarPaneles('#contenido');
    DR.$('#btnCorrBajar').onclick = function () { CORR.descargar(this); };
    DR.$('#btnCorrSubir').onclick = function () { if (!CORR.enviando) DR.$('#archCorr').click(); };
    DR.$('#archCorr').onchange = function () { var a = this.files && this.files[0]; this.value = ''; if (a) CORR.leer(a); };
  }
  DR.$('#corrVolver').onclick = function () { location.hash = '#evaluar'; };
};

/** Pinta en el área de vista previa solo si la pantalla sigue abierta y no se subió otro archivo. */
CORR.poner = function (turno, html) {
  var p = DR.$('#corrPrevia');
  if (!p || turno !== CORR.turno) return false;
  p.innerHTML = html;
  return true;
};
CORR.aviso = function (clase, html) { return '<div class="aviso ' + clase + ' top-corr-aviso">' + html + '</div>'; };
CORR.listaHtml = function (l, max) {
  return '<ul>' + l.slice(0, max).map(function (x) { return '<li>' + DR.esc(x) + '</li>'; }).join('') + (l.length > max ? '<li>… y ' + (l.length - max) + ' más</li>' : '') + '</ul>';
};

CORR.leer = function (archivo) {
  var turno = ++CORR.turno;
  CORR.previa = null;
  CORR.poner(turno, '<div class="vacio">Leyendo el Excel…</div>');
  Promise.all([REPORTE.lib('../../vendor/exceljs.min.js', 'ExcelJS'), archivo.arrayBuffer()]).then(function (r) {
    return CORR.abrir(r[0], r[1]);
  }).then(function (wb) {
    if (turno !== CORR.turno) return null;
    var L = CORR.leerLibro(wb), R = CORR.comparar(L);
    R.archivo = archivo.name;
    R.M = L.M;
    CORR.previa = R;
    if (R.errores.length || !R.cambios.length) { CORR.dibujar(turno, R, null); return null; }
    CORR.poner(turno, '<div class="vacio">Comprobando ' + R.celdas + ' correcciones con la base…</div>');
    return AT.rpc('rpc_top_correccion_masiva', { p_cambios: R.cambios, p_validar: true, p_archivo: R.archivo }).then(function (x) { CORR.dibujar(turno, R, x || {}); });
  }).catch(function (e) {
    CORR.previa = null;
    CORR.poner(turno, CORR.aviso('alerta', DR.esc(e.message)));
  });
};
CORR.abrir = function (ExcelJS, buf) {
  var wb = new ExcelJS.Workbook();
  // Los desplegables no hacen falta al leer (ExcelJS los abriría celda por celda).
  return wb.xlsx.load(buf, { ignoreNodes: ['dataValidations'] }).then(function () { return wb; }, function () {
    throw new Error('No se pudo abrir el archivo. Tiene que ser un Excel .xlsx sin contraseña.');
  });
};

/** Error o conflicto del servidor en palabras: «Tiempos fila 12 · Inicio: …». */
CORR.errorServidor = function (e, M) {
  var H = CORR.hojas().filter(function (h) { return String(e.ref || '').indexOf(h.nombre + ' fila ') === 0; })[0];
  var c = H && H.edita.filter(function (x) { return x.k === e.campo; })[0], donde = [e.ref, c ? c.h : e.campo].filter(Boolean).join(' · ');
  if (e.tipo !== 'conflicto') return (donde ? donde + ': ' : '') + (e.mensaje || 'error al guardar');
  var act = e.actual;
  if (c && c.tipo === 'fh' && act) act = CORR.aLima(act) || act;
  return donde + ': alguien lo cambió después de la descarga' + (e.actual === undefined ? '' : '; ahora vale «' + (c ? CORR.legible(c, act, M) : (CORR.vacio(act) ? '(vacío)' : act)) + '»') + '.';
};

CORR.dibujar = function (turno, R, x) {
  var malos = R.errores.map(function (e) { return e.ref + (e.campo ? ' · ' + e.campo : '') + ': ' + e.mensaje + '.'; });
  var delServidor = x ? (x.errores || []).map(function (e) { return CORR.errorServidor(e, R.M); }) : [];
  if (x && !x.ok && !delServidor.length) delServidor.push('El servidor no aceptó la corrección.');
  var h = '';
  // El servidor cuenta solo lo que de verdad cambia: una celda que ya vale lo corregido no cuenta ni es error.
  var limpio = !!x && !malos.length && !delServidor.length, n = limpio ? Number(x.celdas) || 0 : R.celdas, puede = limpio && n > 0;
  var nServidor = (x && x.total_errores) || delServidor.length;
  if (malos.length) h += CORR.aviso('alerta', '<b>' + malos.length + (malos.length === 1 ? ' error' : ' errores') + ' en el Excel.</b> Corrígelos y vuelve a subir el archivo; no se guardó nada.' + CORR.listaHtml(malos, 40));
  if (delServidor.length) h += CORR.aviso('alerta', '<b>La base no acepta ' + (nServidor === 1 ? 'un cambio' : nServidor + ' cambios') + '.</b> No se guardó nada.' +
    CORR.listaHtml(delServidor, 40) + ((x.errores || []).some(function (e) { return e.tipo === 'conflicto'; }) ? 'Para los datos que cambiaron después de la descarga, descarga de nuevo y repite esas correcciones.' : ''));
  if (!R.celdas && !malos.length) h += CORR.aviso('', '<b>Sin cambios.</b> El Excel tiene los mismos datos que cuando se descargó: no hay nada que guardar.');
  if (R.celdas) {
    h += CORR.aviso(puede ? 'ok' : '', '<b>' + R.celdas + (R.celdas === 1 ? ' corrección' : ' correcciones') + '</b> en ' + R.cambios.length + (R.cambios.length === 1 ? ' fila' : ' filas') + ': ' +
      R.hojas.filter(function (t) { return t.celdas; }).map(function (t) { return DR.esc(t.nombre) + ' ' + t.celdas; }).join(' · ') + '.' + (puede ? ' La base las acepta; todavía no se guardan.' : '') +
      (limpio && n < R.celdas ? '<br>' + (n ? (R.celdas - n) + ' ya tienen ese valor en la base.' : '<b>La base ya tiene todos estos valores: no hay nada que guardar.</b>') : ''));
  }
  if (R.avisos.length) h += CORR.aviso('', '<b>Avisos (no impiden guardar)</b>' + CORR.listaHtml(R.avisos, 25));
  if (R.celdas) {
    h += '<div class="top-corr-tabla">' + UI.tabla([{ t: 'Hoja / fila', k: 'ref' }, { t: 'Código', k: 'codigo' }, { t: 'Cosechador', k: 'cosechador' }, { t: 'Campo', k: 'campo' },
      { t: 'Antes → Después', r: function (f) { return '<s>' + DR.esc(f.antes) + '</s> → <b>' + DR.esc(f.despues) + '</b>'; } }], R.detalle.slice(0, CORR.MAX_VISTA)) + '</div>' +
      (R.detalle.length > CORR.MAX_VISTA ? '<div class="ayuda-campo">Se muestran las primeras ' + CORR.MAX_VISTA + '; faltan ' + (R.detalle.length - CORR.MAX_VISTA) + ' que también se aplican.</div>' : '');
  }
  h += '<div class="acciones">' + (puede ? '<button type="button" class="btn verde" id="btnCorrAplicar">Aplicar ' + n + (n === 1 ? ' corrección' : ' correcciones') + '</button>' : '') +
    '<button type="button" class="btn sec" id="btnCorrCancelar">' + (puede ? 'Cancelar' : 'Cerrar') + '</button></div>';
  if (!CORR.poner(turno, h)) return;
  DR.$('#btnCorrCancelar').onclick = function () { if (CORR.enviando) return; CORR.previa = null; CORR.poner(turno, ''); };
  if (puede) DR.$('#btnCorrAplicar').onclick = function () { CORR.aplicar(turno, R, this); };
};

CORR.aplicar = function (turno, R, btn) {
  if (CORR.enviando) return;
  CORR.enviando = true;
  btn.disabled = true;
  btn.classList.add('cargando');
  AT.rpc('rpc_top_correccion_masiva', { p_cambios: R.cambios, p_validar: false, p_archivo: R.archivo }).then(function (x) {
    CORR.enviando = false;
    if (!x || x.aplicado !== true) { CORR.dibujar(turno, R, CORR.mezclar({ errores: [] }, CORR.mezclar(x || {}, { ok: false }))); return; }
    CORR.previa = null;
    DR.toast('Correcciones guardadas.');
    DR.sonar(true);
    CORR.poner(turno, CORR.aviso('ok', '<b>Listo: ' + DR.esc(x.celdas) + ' correcciones guardadas en ' + DR.esc(x.filas) + ' filas.</b><br>Lote n.° ' + DR.esc(x.lote) +
      '. Para seguir corrigiendo, descarga el Excel de nuevo.'));
  }).catch(function (e) {
    CORR.enviando = false;
    CORR.previa = null;
    // Pudo guardarse y perderse la respuesta: no se ofrece reenviar a ciegas; al volver a subirlo, el servidor reconoce lo ya guardado.
    CORR.poner(turno, CORR.aviso('alerta', '<b>No se pudo confirmar el guardado.</b> ' + DR.esc(e.message) + '<br>Sube otra vez el mismo archivo: si los cambios ya se guardaron, te lo dirá; si no, podrás aplicarlos.'));
  });
};
