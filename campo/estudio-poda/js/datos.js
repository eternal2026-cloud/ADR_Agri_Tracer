/* ============================================================================
 * datos.js — CATÁLOGOS, CÁLCULOS Y CARGA DEL ESTUDIO DE PODADOR
 * Namespace TOP (se conserva el nombre de campo/estudio-top para que los arreglos
 * de un módulo pasen al otro con un diff pequeño). Tablas poda_* (migración 0081).
 * REBA es idéntico a Estudio TOP; las imágenes se toman de ../estudio-top/img/.
 * ==========================================================================*/
var TOP = { actividades: [], todas: [], pasos: [], pasosTodos: [], listas: { fundo: [] } };

/** «Tiempo muerto»: se abre solo entre el fin de una etapa y el inicio de la siguiente. */
TOP.ID_MUERTO = 20;
/** En Poda inicio y fin de jornada nunca fueron actividades. */
TOP.ID_JORNADA = [];
/** Poda con tijera (1) y poda con tijerón (2): las etapas productivas fijas. */
TOP.ID_TIJERA = 1;
TOP.ID_TIJERON = 2;
/** Nombre de una toma de Tiempos: la poda lleva su herramienta exacta («Poda con Tijerón ASR L»). */
TOP.nombreToma = function (t) {
  var a = TOP.actividad(t.actividad_id);
  return t.herramienta && (a.id === TOP.ID_TIJERA || a.id === TOP.ID_TIJERON) ? 'Poda con ' + TOP.herrTxt(t.herramienta) : a.nombre;
};
/** Clave de agrupación de una toma: actividad, y en la poda también la herramienta. */
TOP.claveToma = function (t) { return t.herramienta && (t.actividad_id === TOP.ID_TIJERA || t.actividad_id === TOP.ID_TIJERON) ? t.actividad_id + '-' + t.herramienta : String(t.actividad_id); };

FOTOS.BUCKET = 'estudio-poda';
FOTOS.MAX = 3;

/** Clases de actividad: qué parte de la jornada agrega valor y cuál se puede reducir. */
TOP.CLASES = {
  productiva: { t: 'Productivas', c: '#76B729', d: 'Agrega valor: poda de la planta.' },
  soporte: { t: 'Soporte necesario', c: '#0097CE', d: 'Necesaria, pero se puede acortar o estandarizar.' },
  espera: { t: 'Espera / eliminable', c: '#EF7C3B', d: 'No agrega valor: candidata a eliminar o reducir.' },
  personal: { t: 'Personal', c: '#A89A8C', d: 'Necesidades del trabajador (almuerzo, SS. HH., hidratación).' }
};
TOP.ORDEN_CLASES = ['productiva', 'soporte', 'espera', 'personal'];

/* ------------------------------------------------ herramientas, rendimiento y tipos del bimanual */
TOP.HERRAMIENTAS = [
  { k: 'TIJERA', n: '1', t: 'Tijera', fam: 'TIJERA' },
  { k: 'TIJERON_ASR_M', n: '2', t: 'Tijerón ASR M', fam: 'TIJERON' },
  { k: 'TIJERON_ASR_L', n: '3', t: 'Tijerón ASR L', fam: 'TIJERON' },
  { k: 'TIJERON_BARNEL_L', n: '4', t: 'Tijerón Barnel L', fam: 'TIJERON' }
];
TOP.herr = function (k) { return TOP.HERRAMIENTAS.filter(function (h) { return h.k === k; })[0] || { k: k, t: k || '—', fam: 'TIJERA' }; };
TOP.herrTxt = function (k) { return TOP.herr(k).t; };
TOP.herrLista = function (l) { return (l || []).map(TOP.herrTxt).join(' + ') || '—'; };
TOP.familia = function (k) { return TOP.herr(k).fam; };
TOP.ICO_HERR = {
  TIJERA: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="9" r="4"/><circle cx="8" cy="23" r="4"/><path d="M11.4 11.4 27 22M11.4 20.6 27 10"/></svg>',
  TIJERON: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 27 13 17M7 29l9-9"/><path d="M13 17l3 3 12-14-2-2z"/><path d="M16 20 26 9"/></svg>'
};
TOP.icoHerr = function (k) { return TOP.ICO_HERR[TOP.familia(k)]; };

TOP.RENDIMIENTO = [['AR', 'AR', 'Alto rendimiento', '#76B729'], ['MR', 'MR', 'Medio rendimiento', '#E8B04A'], ['BR', 'BR', 'Bajo rendimiento', '#EF7C3B']];
TOP.rendTxt = function (k) { var r = TOP.RENDIMIENTO.filter(function (x) { return x[0] === k; })[0]; return r ? r[1] + ' · ' + r[2].toLowerCase() : '—'; };

/** Símbolos del diagrama bimanual (hoja «PODA - ARÁNDANO»). */
TOP.TIPOS = {
  O: { t: 'Operación', s: '○', c: '#76B729' },
  T: { t: 'Transporte', s: '→', c: '#0097CE' },
  D: { t: 'Demora', s: 'D', c: '#EF7C3B' },
  S: { t: 'Sostener', s: '▽', c: '#A27BD6' }
};
TOP.ORDEN_TIPOS = ['O', 'T', 'D', 'S'];
TOP.CONTEXTOS = { TIJERA: 'Tijera', TIJERON: 'Tijerón', GENERAL: 'Ambas' };

/* ------------------------------------------------ almacenamiento local (borradores) */
TOP.leer = function (k, def) {
  try { var v = localStorage.getItem('integra.poda.' + k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
};
TOP.escribir = function (k, v) {
  try { if (v === null || v === undefined) localStorage.removeItem('integra.poda.' + k); else localStorage.setItem('integra.poda.' + k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ }
};

/* ------------------------------------------------ fechas y duraciones (con segundos) */
TOP.pad = function (n) { return (n < 10 ? '0' : '') + n; };
TOP.localDe = function (d) {
  var p = TOP.pad;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
};
TOP.hoy = function () { return TOP.localDe(new Date()).substring(0, 10); };
TOP.aIso = function (v) { if (!v) return null; var d = new Date(v); return isNaN(d.getTime()) ? null : d.toISOString(); };
TOP.aLocal = function (iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d.getTime()) ? '' : TOP.localDe(d); };
TOP.horaSeg = function (iso) { var l = TOP.aLocal(iso); return l ? l.substring(11, 19) : '—'; };
/** Segundos → «m:ss» o «h:mm:ss». */
TOP.seg = function (s) {
  if (s === null || s === undefined || s === '' || isNaN(s)) return '—';
  s = Math.round(Math.abs(Number(s)));
  var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? h + ':' + TOP.pad(m) + ':' + TOP.pad(x) : m + ':' + TOP.pad(x);
};
/** Segundos → texto para leer: «45 s», «3 min 05 s», «1 h 12 min». */
TOP.segTexto = function (s) {
  if (s === null || s === undefined || isNaN(s)) return '—';
  s = Math.round(Number(s));
  if (s < 60) return s + ' s';
  if (s < 3600) return Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + TOP.pad(s % 60) + ' s' : '');
  return Math.floor(s / 3600) + ' h ' + TOP.pad(Math.floor((s % 3600) / 60)) + ' min';
};
/** Milisegundos → «2.347 s» (bimanual). */
TOP.ms = function (ms) {
  if (ms === null || ms === undefined || isNaN(ms)) return '—';
  return (Number(ms) / 1000).toFixed(3) + ' s';
};
/** Milisegundos → cronómetro «02.347» o «1:02.347». */
TOP.crono = function (ms) {
  ms = Math.max(0, Math.round(ms || 0));
  var m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), x = ms % 1000;
  return (m ? m + ':' : '') + TOP.pad(s) + '.' + ('00' + x).slice(-3);
};
TOP.fecha = function (f) { return f ? f.substring(8, 10) + '/' + f.substring(5, 7) + '/' + f.substring(0, 4) : '—'; };

/* ------------------------------------------------ estadística */
TOP.cuantil = function (orden, q) {
  if (!orden.length) return null;
  var pos = (orden.length - 1) * q, b = Math.floor(pos), r = pos - b;
  return orden[b + 1] !== undefined ? orden[b] + r * (orden[b + 1] - orden[b]) : orden[b];
};
TOP.estadistica = function (valores) {
  var v = valores.filter(function (x) { return x !== null && x !== undefined && !isNaN(x); }).map(Number).sort(function (a, b) { return a - b; });
  if (!v.length) return { n: 0 };
  var suma = v.reduce(function (a, b) { return a + b; }, 0), prom = suma / v.length;
  var de = v.length > 1 ? Math.sqrt(v.reduce(function (a, b) { return a + (b - prom) * (b - prom); }, 0) / (v.length - 1)) : 0;
  return { n: v.length, suma: suma, prom: prom, med: TOP.cuantil(v, 0.5), p25: TOP.cuantil(v, 0.25), p75: TOP.cuantil(v, 0.75),
    min: v[0], max: v[v.length - 1], de: de, cv: prom ? de / prom * 100 : 0 };
};
TOP.prom = function (l) {
  var v = l.filter(function (x) { return x !== null && x !== undefined && !isNaN(x); });
  return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null;
};

/* ------------------------------------------------ REBA (idéntico a Estudio TOP) */
TOP.REBA_A = [[[1, 2, 3, 4], [1, 2, 3, 4], [3, 3, 5, 6]], [[2, 3, 4, 5], [3, 4, 5, 6], [4, 5, 6, 7]], [[2, 4, 5, 6], [4, 5, 6, 7], [5, 6, 7, 8]],
  [[3, 5, 6, 7], [5, 6, 7, 8], [6, 7, 8, 9]], [[4, 6, 7, 8], [6, 7, 8, 9], [7, 8, 9, 9]]];
TOP.REBA_B = [[[1, 2, 2], [1, 2, 3]], [[1, 2, 3], [2, 3, 4]], [[3, 4, 5], [4, 5, 5]], [[4, 5, 5], [5, 6, 7]], [[6, 7, 8], [7, 8, 8]], [[7, 8, 8], [8, 9, 9]]];
TOP.REBA_C = [[1, 1, 1, 2, 3, 3, 4, 5, 6, 7, 7, 7], [1, 2, 2, 3, 4, 4, 5, 6, 6, 7, 7, 8], [2, 3, 3, 3, 4, 5, 6, 7, 7, 8, 8, 8],
  [3, 4, 4, 4, 5, 6, 7, 8, 8, 9, 9, 9], [4, 4, 4, 5, 6, 7, 8, 8, 9, 9, 9, 9], [6, 6, 6, 7, 8, 8, 9, 9, 10, 10, 10, 10],
  [7, 7, 7, 8, 9, 9, 9, 10, 10, 11, 11, 11], [8, 8, 8, 9, 10, 10, 10, 10, 10, 11, 11, 11], [9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12, 12],
  [10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12, 12], [11, 11, 11, 11, 12, 12, 12, 12, 12, 12, 12, 12], [12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12]];
TOP.RIESGOS = [
  { t: 'Inapreciable', c: '#76B729', accion: 'No es necesaria actuación' },
  { t: 'Bajo', c: '#B5D33D', accion: 'Puede ser necesaria la actuación' },
  { t: 'Medio', c: '#E8B04A', accion: 'Es necesaria la actuación' },
  { t: 'Alto', c: '#EF7C3B', accion: 'Es necesaria la actuación cuanto antes' },
  { t: 'Muy alto', c: '#E5484D', accion: 'Es necesaria la actuación de inmediato' }
];
TOP.rebaCalc = function (r) {
  var b = function (x) { return x ? 1 : 0; };
  var cu = Math.min(3, r.cuello + b(r.cuello_mod)), tr = Math.min(5, r.tronco + b(r.tronco_mod)), pi = Math.min(4, r.piernas + (r.piernas_mod || 0));
  var br = Math.max(1, Math.min(6, r.brazo + b(r.brazo_elevado) - b(r.brazo_apoyo))), mu = Math.min(3, r.muneca + b(r.muneca_mod));
  var a = TOP.REBA_A[tr - 1][cu - 1][pi - 1], bb = TOP.REBA_B[br - 1][r.antebrazo - 1][mu - 1];
  var pa = Math.min(12, a + (r.carga || 0) + b(r.carga_brusca)), pb = Math.min(12, bb + (r.agarre || 0));
  var c = TOP.REBA_C[pa - 1][pb - 1], f = c + b(r.act_estatica) + b(r.act_repetitiva) + b(r.act_inestable);
  var nv = f === 1 ? 0 : (f <= 3 ? 1 : (f <= 7 ? 2 : (f <= 10 ? 3 : 4)));
  return { tabla_a: a, puntaje_a: pa, tabla_b: bb, puntaje_b: pb, puntaje_c: c, puntaje_final: f, nivel: nv, riesgo: TOP.RIESGOS[nv].t };
};
TOP.IMG = '../estudio-top/img/';
TOP.REBA_SEG = [
  { k: 'cuello', grupo: 'A', t: 'Cuello', img: TOP.IMG + 'reba-cuello.jpg',
    op: [{ v: 1, t: '0°–20° flexión' }, { v: 2, t: '>20° flexión o en extensión' }],
    mods: [{ k: 'cuello_mod', t: 'Rotación o inclinación lateral del cuello', v: '+1' }] },
  { k: 'tronco', grupo: 'A', t: 'Tronco', img: TOP.IMG + 'reba-tronco.jpg',
    op: [{ v: 1, t: '0° erguido' }, { v: 2, t: '0°–20° flexión o extensión' }, { v: 3, t: '20°–60° flexión o >20° extensión' }, { v: 4, t: '>60° flexión' }],
    mods: [{ k: 'tronco_mod', t: 'Rotación o inclinación lateral del tronco', v: '+1' }] },
  { k: 'piernas', grupo: 'A', t: 'Piernas', img: TOP.IMG + 'reba-piernas.jpg',
    op: [{ v: 1, t: 'Soporte bilateral, andando o sentado' }, { v: 2, t: 'Soporte unilateral, ligero o postura inestable' }],
    mods: [{ k: 'piernas_mod', t: 'Flexión de rodilla 30°–60°', v: '+1', valor: 1 }, { k: 'piernas_mod', t: 'Flexión de rodilla >60° (no aplica sentado)', v: '+2', valor: 2 }] },
  { k: 'carga', grupo: 'A', t: 'Carga / fuerza',
    op: [{ v: 0, t: '<5 kg' }, { v: 1, t: '5–10 kg' }, { v: 2, t: '>10 kg' }],
    mods: [{ k: 'carga_brusca', t: 'La fuerza se aplica rápida y brusca', v: '+1' }] },
  { k: 'brazo', grupo: 'B', t: 'Brazo (superior)', svg: 'brazo',
    op: [{ v: 1, t: '0°–20° flexión o extensión' }, { v: 2, t: '20°–45° flexión o >20° extensión' }, { v: 3, t: '45°–90° flexión' }, { v: 4, t: '>90° flexión' }],
    mods: [{ k: 'brazo_elevado', t: 'Hombro elevado o brazo rotado', v: '+1' }, { k: 'brazo_apoyo', t: 'Apoyo o postura a favor de la gravedad', v: '−1' }] },
  { k: 'antebrazo', grupo: 'B', t: 'Antebrazo', img: TOP.IMG + 'reba-antebrazo.jpg',
    op: [{ v: 1, t: '60°–100° flexión' }, { v: 2, t: '<60° o >100° flexión' }], mods: [] },
  { k: 'muneca', grupo: 'B', t: 'Muñeca', img: TOP.IMG + 'reba-muneca.jpg',
    op: [{ v: 1, t: '0°–15° flexión o extensión' }, { v: 2, t: '>15° flexión o extensión' }],
    mods: [{ k: 'muneca_mod', t: 'Desviación radial/cubital o torsión', v: '+1' }] },
  { k: 'agarre', grupo: 'B', t: 'Agarre',
    op: [{ v: 0, t: 'Bueno: firme y cómodo' }, { v: 1, t: 'Regular: aceptable pero no ideal' }, { v: 2, t: 'Malo: posible pero incómodo' }, { v: 3, t: 'Inaceptable: forzado o sin manija' }], mods: [] },
  { k: 'actividad', grupo: 'C', t: 'Actividad muscular', op: [],
    mods: [{ k: 'act_estatica', t: '¿Una o más partes del cuerpo permanecen estáticas? (>1 min)', v: '+1' },
      { k: 'act_repetitiva', t: '¿Existen movimientos repetitivos? (>4 veces/min)', v: '+1' },
      { k: 'act_inestable', t: '¿Cambios posturales importantes o posturas inestables?', v: '+1' }] }
];
/** Etapa productiva por defecto: poda con tijera si la eligió, si no poda con tijerón. */
TOP.productivaDe = function (ev) {
  var fams = ((ev && ev.herramientas) || []).map(TOP.familia);
  return fams.length && fams.indexOf('TIJERA') < 0 ? TOP.ID_TIJERON : TOP.ID_TIJERA;
};
TOP.REBA_VACIO = function () {
  return { cuello: 1, cuello_mod: false, tronco: 1, tronco_mod: false, piernas: 1, piernas_mod: 0, carga: 0, carga_brusca: false,
    brazo: 1, brazo_elevado: false, brazo_apoyo: false, antebrazo: 1, muneca: 1, muneca_mod: false, agarre: 0,
    act_estatica: false, act_repetitiva: false, act_inestable: false, actividad_id: TOP.productivaDe(typeof EVAL !== 'undefined' ? EVAL.ev : null), momento: '', observacion: '', fotos: [] };
};
TOP.svgBrazo = function () {
  var z = function (a1, a2, n, col) {
    var r = 108, cx = 130, cy = 70, rad = function (a) { return a * Math.PI / 180; };
    var x1 = cx + r * Math.sin(rad(a1)), y1 = cy + r * Math.cos(rad(a1)), x2 = cx + r * Math.sin(rad(a2)), y2 = cy + r * Math.cos(rad(a2));
    var m = (a1 + a2) / 2, tx = cx + 84 * Math.sin(rad(m)), ty = cy + 84 * Math.cos(rad(m));
    return '<path d="M' + cx + ',' + cy + ' L' + x1.toFixed(1) + ',' + y1.toFixed(1) + ' A' + r + ',' + r + ' 0 0,' + (a2 > a1 ? 0 : 1) + ' ' + x2.toFixed(1) + ',' + y2.toFixed(1) + ' Z" fill="' + col + '" fill-opacity=".22" stroke="' + col + '" stroke-opacity=".6"/>' +
      '<circle cx="' + tx.toFixed(1) + '" cy="' + ty.toFixed(1) + '" r="11" fill="#fff" stroke="#222"/><text x="' + tx.toFixed(1) + '" y="' + (ty + 4.5).toFixed(1) + '" text-anchor="middle" font-size="13" font-weight="700" fill="#222">' + n + '</text>';
  };
  return '<svg class="top-svg" viewBox="0 0 260 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Zonas de flexión del brazo">' +
    '<rect width="260" height="200" fill="#fff"/>' +
    z(-20, 20, 1, '#76B729') + z(20, 45, 2, '#B5D33D') + z(-20, -45, 2, '#B5D33D') + z(45, 90, 3, '#E8B04A') + z(90, 160, 4, '#E5484D') +
    '<path d="M118 28c0-10 6-17 13-17s13 7 13 17-6 18-13 18-13-8-13-18z" fill="none" stroke="#222" stroke-width="2"/>' +
    '<path d="M122 46l-4 70 6 60M140 46l6 70-6 60" fill="none" stroke="#222" stroke-width="2"/>' +
    '<path d="M130 70l42 52" stroke="#222" stroke-width="5" stroke-linecap="round"/>' +
    '<text x="132" y="196" font-size="11" fill="#444">0°</text><text x="196" y="160" font-size="11" fill="#444">45°</text><text x="232" y="80" font-size="11" fill="#444">90°</text><text x="44" y="160" font-size="11" fill="#444">20° ext.</text>' +
    '</svg>';
};
TOP.rebaNivel = function (f) { f = Math.round(f); return f <= 1 ? 0 : (f <= 3 ? 1 : (f <= 7 ? 2 : (f <= 10 ? 3 : 4))); };
TOP.rebaSegmentos = function (r) {
  var b = function (x) { return x ? 1 : 0; };
  var val = {
    cuello: Math.min(3, r.cuello + b(r.cuello_mod)), tronco: Math.min(5, r.tronco + b(r.tronco_mod)),
    piernas: Math.min(4, r.piernas + (r.piernas_mod || 0)), brazo: Math.max(1, Math.min(6, r.brazo + b(r.brazo_elevado) - b(r.brazo_apoyo))),
    antebrazo: r.antebrazo, muneca: Math.min(3, r.muneca + b(r.muneca_mod))
  };
  var tope = { cuello: 3, tronco: 5, piernas: 4, brazo: 6, antebrazo: 2, muneca: 3 };
  return Object.keys(val).map(function (k) {
    var seg = TOP.REBA_SEG.filter(function (s) { return s.k === k; })[0];
    var op = seg.op.filter(function (o) { return o.v === r[k]; })[0];
    var mods = seg.mods.filter(function (m) { return m.valor !== undefined ? r[m.k] === m.valor : !!r[m.k]; }).map(function (m) { return m.t; });
    return { k: k, t: seg.t, seg: seg, valor: val[k], max: tope[k], rel: (val[k] - 1) / (tope[k] - 1),
      desc: (op ? op.t : '') + (mods.length ? ' · ' + mods.join(' · ') : '') };
  }).sort(function (a, b) { return b.rel - a.rel || b.valor - a.valor; });
};

/* ------------------------------------------------ catálogos y datos */
TOP.cargarCatalogos = function () {
  if (TOP._cat) return TOP._cat;
  TOP._cat = Promise.all([
    sb.from('poda_actividades').select('*').order('orden').order('id'),
    sb.from('poda_bim_pasos').select('*').order('orden').order('id'),
    sb.from('listas_maestras').select('tipo,valor').eq('tipo', 'fundo').eq('activo', true).order('orden').order('valor'),
    sb.from('poda_bim_acciones').select('*').order('mano').order('id')
  ]).then(function (r) {
    r.forEach(function (x) { if (x.error) throw new Error(x.error.message); });
    TOP.todas = r[0].data;
    TOP.actividades = r[0].data.filter(function (a) { return a.activo; });
    TOP.ponerPasos(r[1].data);
    TOP.escribir('cache.pasos', r[1].data);   // para abrir el bimanual sin señal
    TOP.listas.fundo = r[2].data.map(function (x) { return x.valor; });
    TOP.acciones = r[3].data || [];
  }).catch(function (e) {
    TOP._cat = null;
    throw e;
  });
  return TOP._cat;
};
TOP.ponerPasos = function (l) {
  TOP.pasosTodos = l.slice().sort(function (a, b) { return a.orden - b.orden || a.id - b.id; });
  TOP.pasos = TOP.pasosTodos.filter(function (p) { return p.activo; });
};
TOP.paso = function (id) { return TOP.pasosTodos.filter(function (p) { return p.id === Number(id); })[0] || null; };
/** Catálogo del bimanual por mano (0083): { id, mano 'I'|'D', descripcion, tipo, contexto, activo }. */
TOP.acciones = [];
TOP.accion = function (id) { return TOP.acciones.filter(function (a) { return a.id === Number(id); })[0] || null; };
TOP.ponerAccion = function (a) { TOP.acciones = TOP.acciones.filter(function (x) { return x.id !== a.id; }).concat([a]); };

/** Lotes del mapa de Tiempos de ciclo (ciclos/data/lotes_arandano.geojson): { fundo: [{ lote, ha, variedades }] }. */
TOP.cargarLotes = function () {
  if (!TOP._lotes) {
    TOP._lotes = fetch('../../ciclos/data/lotes_arandano.geojson', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : { features: [] }; })
      .catch(function () { return { features: [] }; }).then(function (g) {
        var porFundo = {};
        (g.features || []).forEach(function (f) {
          var p = f.properties || {};
          if (!p.fundo || !p.lote_clave) return;
          var l = porFundo[p.fundo] = porFundo[p.fundo] || [];
          if (!l.some(function (x) { return x.lote === p.lote_clave; })) l.push({ lote: p.lote_clave, ha: p.area_ha, variedades: p.variedades || '' });
        });
        Object.keys(porFundo).forEach(function (f) { porFundo[f].sort(function (a, b) { return a.lote.localeCompare(b.lote, 'es', { numeric: true }); }); });
        TOP.lotes = porFundo;
        return porFundo;
      });
  }
  return TOP._lotes;
};

TOP.cargarPodadores = function (forzar) {
  if (!TOP._pod || forzar) {
    TOP._pod = sb.from('poda_podadores').select('*').order('nombre').limit(5000).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      TOP.podadores = r.data;
      return r.data;
    }).catch(function (e) { TOP._pod = null; throw e; });
  }
  return TOP._pod;
};
/** Sin tildes y en minúsculas, para buscar. */
TOP.norm = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };

TOP.actividad = function (id) { return TOP.todas.filter(function (a) { return a.id === Number(id); })[0] || { nombre: '—', clase: 'soporte' }; };

/** Fundos que puede usar este usuario (perfiles.fundos; vacío = todos). */
TOP.misFundos = function () {
  var m = AT.esAdmin() || !AT.perfil ? [] : (AT.perfil.fundos || []).filter(Boolean);
  var ops = TOP.listas.fundo.slice();
  return m.length ? ops.filter(function (f) { return m.indexOf(f) > -1; }).concat(m.filter(function (f) { return ops.indexOf(f) < 0; })) : ops;
};
TOP.puedeEditar = function (ev) {
  if (!ev || ev.anulada) return false;
  return AT.esAdmin() || (AT.puedeCapturar() && AT.tieneAcceso('campo.poda.evaluar') && ev.evaluador_id === AT.perfil.id);
};

/** Trae las filas de `tabla` de varias evaluaciones (en tandas y por páginas de 1000). */
TOP.porEvaluaciones = function (tabla, ids) {
  if (!ids.length) return Promise.resolve([]);
  var tandas = [];
  for (var i = 0; i < ids.length; i += 120) tandas.push(ids.slice(i, i + 120));
  var PAG = 1000;
  var orden = { poda_encuestas: ['evaluacion_id'], poda_bim_muestras: ['id'], poda_bim_tiempos: ['muestra_id', 'id'],
    poda_bim_lista: ['evaluacion_id', 'familia', 'mano', 'orden'] }[tabla] || ['id'];
  var tanda = function (t) {
    var filas = [];
    var pagina = function (desde) {
      var q = sb.from(tabla).select('*').in('evaluacion_id', t);
      orden.forEach(function (k) { q = q.order(k, { ascending: true }); });
      return q.range(desde, desde + PAG - 1).then(function (r) {
        if (r.error) throw new Error(r.error.message);
        filas = filas.concat(r.data || []);
        return (r.data || []).length < PAG ? filas : pagina(desde + PAG);
      });
    };
    return pagina(0);
  };
  return Promise.all(tandas.map(tanda)).then(function (rs) { return rs.reduce(function (a, b) { return a.concat(b); }, []); });
};

/** Evaluaciones vigentes de un filtro { desde, hasta, fundo } con todo su detalle. */
TOP.cargarDatos = function (f) {
  f = f || {};
  var q = sb.from('poda_evaluaciones').select('*').eq('anulada', false).order('fecha', { ascending: false }).limit(1000);
  if (f.desde) q = q.gte('fecha', f.desde);
  if (f.hasta) q = q.lte('fecha', f.hasta);
  if (f.fundo) q = q.eq('fundo', f.fundo);
  return Promise.all([TOP.cargarCatalogos(), q]).then(function (r) {
    if (r[1].error) throw new Error(r[1].error.message);
    var evals = r[1].data, ids = evals.map(function (e) { return e.id; });
    return Promise.all([TOP.porEvaluaciones('poda_tiempos', ids), TOP.porEvaluaciones('poda_reba', ids), TOP.porEvaluaciones('poda_encuestas', ids),
      TOP.porEvaluaciones('poda_bim_muestras', ids), TOP.porEvaluaciones('poda_bim_tiempos', ids),
      TOP.porEvaluaciones('poda_bim_lista', ids).catch(function () { return []; })]).then(function (d) {
      return { evals: evals, tiempos: d[0], reba: d[1], enc: d[2], muestras: d[3], bimt: d[4], bimLista: d[5], filtro: f };
    });
  });
};

/* ------------------------------------------------ filtros del Resumen que se aplican en el navegador */
TOP.semanaDe = function (fecha) {
  if (!fecha) return '';
  var d = new Date(Date.UTC(+fecha.substring(0, 4), +fecha.substring(5, 7) - 1, +fecha.substring(8, 10)));
  var dia = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dia);
  var ini = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return d.getUTCFullYear() + '-S' + TOP.pad(Math.ceil(((d - ini) / 86400000 + 1) / 7));
};
TOP.semanaTxt = function (s) { return s ? 'Semana ' + Number(s.substring(6)) + ' · ' + s.substring(0, 4) : '—'; };
/** Clave de un podador para promediar por persona. */
TOP.claveCos = function (e) { return TOP.norm(e.podador).replace(/\s+/g, ' ').trim() || ('ev:' + e.id); };

TOP.filtrarDatos = function (D, f) {
  if (!f.semana && !f.supervisor && !f.podador && !f.herramienta && !f.rendimiento) return D;
  var evals = D.evals.filter(function (e) {
    return (!f.semana || TOP.semanaDe(e.fecha) === f.semana) && (!f.supervisor || (e.supervisor || '') === f.supervisor) &&
      (!f.podador || TOP.claveCos(e) === f.podador) && (!f.herramienta || (e.herramientas || []).indexOf(f.herramienta) > -1) &&
      (!f.rendimiento || e.rendimiento === f.rendimiento);
  });
  var ids = {};
  evals.forEach(function (e) { ids[e.id] = true; });
  var de = function (l) { return (l || []).filter(function (x) { return ids[x.evaluacion_id]; }); };
  return { evals: evals, tiempos: de(D.tiempos), reba: de(D.reba), enc: de(D.enc), muestras: de(D.muestras), bimt: de(D.bimt), bimLista: de(D.bimLista), filtro: f };
};

/* ------------------------------------------------ análisis (Resumen y reportes) */
TOP.analizar = function (D) {
  var A = {};
  var cerrados = D.tiempos.filter(function (t) { return t.duracion_seg !== null && t.duracion_seg >= 0; });

  // Una fila por actividad; la poda se separa por herramienta exacta (Tijera, Tijerón ASR L…).
  var filas = [];
  TOP.todas.forEach(function (a) {
    var deA = cerrados.filter(function (t) { return t.actividad_id === a.id; }), claves = {};
    deA.forEach(function (t) { claves[TOP.claveToma(t)] = t; });
    var ks = Object.keys(claves).sort();
    if (!ks.length) ks = [String(a.id)];
    ks.forEach(function (k) {
      var t0 = claves[k];
      filas.push({ clave: k, actividad: t0 && t0.herramienta && k !== String(a.id) ? Object.assign({}, a, { nombre: TOP.nombreToma(t0) }) : a,
        muestras: deA.filter(function (t) { return TOP.claveToma(t) === k; }) });
    });
  });
  A.actividades = filas.map(function (fl) {
    var a = fl.actividad, muestras = fl.muestras;
    var est = TOP.estadistica(muestras.map(function (t) { return t.duracion_seg; }));
    var evals = {}, porEval = {};
    muestras.forEach(function (t) { evals[t.evaluacion_id] = true; porEval[t.evaluacion_id] = (porEval[t.evaluacion_id] || 0) + t.duracion_seg; });
    est.actividad = a;
    est.clave = fl.clave;
    est.nEval = Object.keys(evals).length;
    var sumas = Object.keys(porEval).map(function (k) { return porEval[k]; });
    est.acum = TOP.prom(sumas);
    est.nJornadas = sumas.length;
    // Poda: # de macetas (0083) y segundos por maceta de las tomas que lo tienen.
    var conMac = muestras.filter(function (t) { return t.macetas !== null && t.macetas !== undefined && t.macetas > 0; });
    est.nMac = conMac.length;
    est.macetas = conMac.reduce(function (s, t) { return s + t.macetas; }, 0);
    est.segMaceta = est.macetas ? conMac.reduce(function (s, t) { return s + t.duracion_seg; }, 0) / est.macetas : null;
    return est;
  });

  A.jornadas = D.evals.map(function (e) {
    var tot = { productiva: 0, soporte: 0, espera: 0, personal: 0 }, total = 0;
    cerrados.filter(function (t) { return t.evaluacion_id === e.id; }).forEach(function (t) {
      var c = TOP.actividad(t.actividad_id).clase;
      tot[c] += t.duracion_seg; total += t.duracion_seg;
    });
    return { ev: e, tot: tot, total: total };
  }).filter(function (j) { return j.total > 0; });
  A.clases = TOP.ORDEN_CLASES.map(function (c) {
    var suma = A.jornadas.reduce(function (s, j) { return s + j.tot[c]; }, 0), total = A.jornadas.reduce(function (s, j) { return s + j.total; }, 0);
    return { clase: c, suma: suma, pct: total ? suma / total * 100 : 0, promJornada: A.jornadas.length ? suma / A.jornadas.length : 0 };
  });

  // REBA.
  A.reba = { n: D.reba.length, niveles: [0, 0, 0, 0, 0], prom: TOP.estadistica(D.reba.map(function (r) { return r.puntaje_final; })) };
  D.reba.forEach(function (r) { if (r.nivel !== null) A.reba.niveles[r.nivel]++; });

  // Encuesta (encuesta.js).
  var encs = (D.enc || []).filter(function (x) { return x.acepto; });
  var quien = function (x) { var e = D.evals.filter(function (v) { return v.id === x.evaluacion_id; })[0]; return e ? e.podador : ''; };
  var dist = function (k) {
    return ENC.OP[k].map(function (o) {
      return { v: o[0], t: o[1], n: encs.filter(function (x) { return String((x.respuestas || {})[k]) === String(o[0]); }).length };
    });
  };
  var textos = function (k) {
    return encs.filter(function (x) { return String((x.respuestas || {})[k] || '').trim(); })
      .map(function (x) { return { t: String(x.respuestas[k]).trim(), quien: quien(x) }; });
  };
  A.enc = {
    n: encs.length, noAcepto: (D.enc || []).length - encs.length,
    herramienta: dist('herramienta'), p1: dist('p1'), p4: dist('p4'), p5: dist('p5'), p9: dist('p9'),
    // Situaciones que quitan tiempo: 1º = 3 pts, 2º = 2, 3º = 1.
    factores: ENC.OP.p7.map(function (o) {
      var pos = [0, 0, 0];
      encs.forEach(function (x) { var i = ((x.respuestas || {}).p7 || []).indexOf(o[0]); if (i > -1) pos[i]++; });
      return { v: o[0], t: o[1], pos: pos, menciones: pos[0] + pos[1] + pos[2], puntos: pos[0] * 3 + pos[1] * 2 + pos[2] };
    }).filter(function (f) { return f.menciones; }).sort(function (a, b) { return b.puntos - a.puntos; }),
    otros: textos('p7_otro'), canas: textos('p2'), tramo: textos('p3'), distinto: textos('p4_que'),
    tijera: textos('p6_tijera'), tijeron: textos('p6_tijeron'), resuelve: textos('p8'), trucos: textos('p10'), mejoras: textos('p11')
  };

  // Por podador: cada persona pesa igual.
  var cos = {}, lista = [];
  D.evals.forEach(function (e) {
    var k = TOP.claveCos(e);
    if (!cos[k]) { cos[k] = { clave: k, nombre: e.podador || '—', evals: [], pctProd: [], pctEspera: [], reba: [] }; lista.push(cos[k]); }
    cos[k].evals.push(e);
  });
  var cosDe = {};
  D.evals.forEach(function (e) { cosDe[e.id] = cos[TOP.claveCos(e)]; });
  A.jornadas.forEach(function (j) {
    var c = cosDe[j.ev.id];
    c.pctProd.push(j.tot.productiva / j.total * 100);
    c.pctEspera.push(j.tot.espera / j.total * 100);
  });
  D.reba.forEach(function (r) { if (cosDe[r.evaluacion_id] && r.puntaje_final !== null) cosDe[r.evaluacion_id].reba.push(r); });
  lista.forEach(function (c) {
    c.prod = TOP.prom(c.pctProd);
    c.espera = TOP.prom(c.pctEspera);
    c.rebaProm = TOP.prom(c.reba.map(function (r) { return r.puntaje_final; }));
    c.rebaNivel = c.rebaProm === null ? null : TOP.rebaNivel(c.rebaProm);
    var seg = {};
    c.reba.forEach(function (r) {
      TOP.rebaSegmentos(r).forEach(function (s) {
        var x = seg[s.k] = seg[s.k] || { k: s.k, t: s.t, seg: s.seg, rel: [], peor: null };
        x.rel.push(s.rel);
        if (!x.peor || s.rel > x.peor.rel) x.peor = s;
      });
    });
    c.segmentos = Object.keys(seg).map(function (k) { var x = seg[k]; x.relProm = TOP.prom(x.rel); x.desc = x.peor.desc; return x; })
      .sort(function (a, b) { return b.relProm - a.relProm; });
  });
  A.porCos = lista.sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
  A.reba.nivelesCos = [0, 0, 0, 0, 0];
  lista.forEach(function (c) { if (c.rebaNivel !== null) A.reba.nivelesCos[c.rebaNivel]++; });

  // Bimanual (bim-resumen.js): por herramienta, por muestra y general.
  A.bim = BIMRES.calcular(D.muestras || [], D.bimt || [], D.evals, null, D.bimLista);
  A.kpi = {
    prod: TOP.prom(lista.map(function (c) { return c.prod; })), espera: TOP.prom(lista.map(function (c) { return c.espera; })),
    reba: TOP.prom(lista.map(function (c) { return c.rebaProm; })),
    nProd: lista.filter(function (c) { return c.prod !== null; }).length,
    nReba: lista.filter(function (c) { return c.rebaProm !== null; }).length
  };
  return A;
};
