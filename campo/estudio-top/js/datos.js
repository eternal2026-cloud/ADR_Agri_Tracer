/* ============================================================================
 * datos.js — CATÁLOGOS, CÁLCULOS Y CARGA DEL ESTUDIO DE COSECHADOR TOP
 * Namespace TOP. Los catálogos de actividades y de ítems de estándar viven en
 * Supabase (migración 0046); REBA y el checklist ergonómico se definen aquí,
 * igual que en «FORMATO REBA Y CHECKLIST ERGONOMÍA - COSECHA ARÁNDANO.xlsx».
 * ==========================================================================*/
var TOP = { actividades: [], todas: [], items: [], listas: { fundo: [] } };

/** «Tiempo muerto» (0052): se abre solo entre el fin de una etapa y el inicio de la siguiente. */
TOP.ID_MUERTO = 20;
/** Inicio y Fin de jornada dejaron de ser actividades (0052): son marcas fijas de la evaluación. */
TOP.ID_JORNADA = [3, 11];

FOTOS.BUCKET = 'estudio-top';
FOTOS.MAX = 3;

/** Clases de actividad: qué parte de la jornada agrega valor y cuál se puede reducir. */
TOP.CLASES = {
  productiva: { t: 'Productiva', c: '#76B729', d: 'Agrega valor: cosecha.' },
  soporte: { t: 'Soporte necesario', c: '#0097CE', d: 'Necesaria, pero se puede acortar o estandarizar.' },
  espera: { t: 'Espera / eliminable', c: '#EF7C3B', d: 'No agrega valor: candidata a eliminar o reducir.' },
  personal: { t: 'Personal', c: '#A89A8C', d: 'Necesidades del trabajador (almuerzo, SSHH).' }
};
TOP.ORDEN_CLASES = ['productiva', 'soporte', 'espera', 'personal'];

/* ------------------------------------------------ almacenamiento local (borradores) */
TOP.leer = function (k, def) {
  try { var v = localStorage.getItem('integra.top.' + k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
};
TOP.escribir = function (k, v) {
  try { if (v === null || v === undefined) localStorage.removeItem('integra.top.' + k); else localStorage.setItem('integra.top.' + k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ }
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

/* ------------------------------------------------ REBA (hoja «CHECKLIST REBA») */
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

/** Mismo cálculo que fn_top_reba_puntaje (el servidor lo recalcula al guardar). */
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

/** Segmentos REBA con sus opciones, modificadores e imagen de la hoja. */
TOP.REBA_SEG = [
  { k: 'cuello', grupo: 'A', t: 'Cuello', img: 'img/reba-cuello.jpg',
    op: [{ v: 1, t: '0°–20° flexión' }, { v: 2, t: '>20° flexión o en extensión' }],
    mods: [{ k: 'cuello_mod', t: 'Rotación o inclinación lateral del cuello', v: '+1' }] },
  { k: 'tronco', grupo: 'A', t: 'Tronco', img: 'img/reba-tronco.jpg',
    op: [{ v: 1, t: '0° erguido' }, { v: 2, t: '0°–20° flexión o extensión' }, { v: 3, t: '20°–60° flexión o >20° extensión' }, { v: 4, t: '>60° flexión' }],
    mods: [{ k: 'tronco_mod', t: 'Rotación o inclinación lateral del tronco', v: '+1' }] },
  { k: 'piernas', grupo: 'A', t: 'Piernas', img: 'img/reba-piernas.jpg',
    op: [{ v: 1, t: 'Soporte bilateral, andando o sentado' }, { v: 2, t: 'Soporte unilateral, ligero o postura inestable' }],
    mods: [{ k: 'piernas_mod', t: 'Flexión de rodilla 30°–60°', v: '+1', valor: 1 }, { k: 'piernas_mod', t: 'Flexión de rodilla >60° (no aplica sentado)', v: '+2', valor: 2 }] },
  { k: 'carga', grupo: 'A', t: 'Carga / fuerza',
    op: [{ v: 0, t: '<5 kg' }, { v: 1, t: '5–10 kg' }, { v: 2, t: '>10 kg' }],
    mods: [{ k: 'carga_brusca', t: 'La fuerza se aplica rápida y brusca', v: '+1' }] },
  { k: 'brazo', grupo: 'B', t: 'Brazo (superior)', svg: 'brazo',
    op: [{ v: 1, t: '0°–20° flexión o extensión' }, { v: 2, t: '20°–45° flexión o >20° extensión' }, { v: 3, t: '45°–90° flexión' }, { v: 4, t: '>90° flexión' }],
    mods: [{ k: 'brazo_elevado', t: 'Hombro elevado o brazo rotado', v: '+1' }, { k: 'brazo_apoyo', t: 'Apoyo o postura a favor de la gravedad', v: '−1' }] },
  { k: 'antebrazo', grupo: 'B', t: 'Antebrazo', img: 'img/reba-antebrazo.jpg',
    op: [{ v: 1, t: '60°–100° flexión' }, { v: 2, t: '<60° o >100° flexión' }], mods: [] },
  { k: 'muneca', grupo: 'B', t: 'Muñeca', img: 'img/reba-muneca.jpg',
    op: [{ v: 1, t: '0°–15° flexión o extensión' }, { v: 2, t: '>15° flexión o extensión' }],
    mods: [{ k: 'muneca_mod', t: 'Desviación radial/cubital o torsión', v: '+1' }] },
  { k: 'agarre', grupo: 'B', t: 'Agarre',
    op: [{ v: 0, t: 'Bueno: firme y cómodo' }, { v: 1, t: 'Regular: aceptable pero no ideal' }, { v: 2, t: 'Malo: posible pero incómodo' }, { v: 3, t: 'Inaceptable: forzado o sin manija' }], mods: [] },
  { k: 'actividad', grupo: 'C', t: 'Actividad muscular', op: [],
    mods: [{ k: 'act_estatica', t: '¿Una o más partes del cuerpo permanecen estáticas? (>1 min)', v: '+1' },
      { k: 'act_repetitiva', t: '¿Existen movimientos repetitivos? (>4 veces/min)', v: '+1' },
      { k: 'act_inestable', t: '¿Cambios posturales importantes o posturas inestables?', v: '+1' }] }
];
TOP.REBA_VACIO = function () {
  return { cuello: 1, cuello_mod: false, tronco: 1, tronco_mod: false, piernas: 1, piernas_mod: 0, carga: 0, carga_brusca: false,
    brazo: 1, brazo_elevado: false, brazo_apoyo: false, antebrazo: 1, muneca: 1, muneca_mod: false, agarre: 0,
    act_estatica: false, act_repetitiva: false, act_inestable: false, actividad_id: 4, momento: '', observacion: '', fotos: [] };
};

/** Brazo superior: no viene dibujado en la hoja; esquema de zonas de flexión. */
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

/* ------------------------------------------------ checklist ergonómico (hoja «CHECK LIST ERGONOMIA»)
 * malo: la respuesta que indica un problema ergonómico (para el % desfavorable del Resumen). */
TOP.ERGO = [
  { t: '1. Puesto de trabajo', items: [
    ['1.1', 'Es adecuada la distancia entre sus ojos y el trabajo que realiza', 'NO'],
    ['1.2', 'Tiene espacio suficiente para variar la posición de piernas y rodillas', 'NO'],
    ['1.3', 'Puede apoyar los brazos', 'NO'],
    ['1.4', 'La altura de la herramienta, ¿es la adecuada a su estatura?', 'NO'],
    ['1.5', 'Levanta pesos superiores a 3 kg en su puesto de trabajo', 'SI'],
    ['1.6', 'En general, ¿dispone de espacio suficiente para realizar su trabajo con holgura?', 'NO'],
    ['1.7', 'Al finalizar la jornada laboral, ¿se siente cansado?', 'SI']] },
  { t: '2. Síntomas debidos a la postura', nota: 'Indique en cuál de estos lugares ha sentido dolor y cuándo.', dolor: true, items: [
    ['2.1', 'Nuca', 'SI'], ['2.2', 'Hombro izquierdo', 'SI'], ['2.3', 'Hombro derecho', 'SI'],
    ['2.4', 'Brazo y antebrazo izquierdo', 'SI'], ['2.5', 'Brazo y antebrazo derecho', 'SI'], ['2.6', 'Parte superior de la espalda', 'SI'],
    ['2.7', 'Mano y muñeca izquierda', 'SI'], ['2.8', 'Mano y muñeca derecha', 'SI'], ['2.9', 'Parte baja de la espalda', 'SI'],
    ['2.10', 'Posaderas', 'SI'], ['2.11', 'Muslos', 'SI'], ['2.12', 'Piernas', 'SI'], ['2.13', 'Tobillos', 'SI']] },
  { t: '3. Fatiga física', nota: 'Los esfuerzos realizados en el desarrollo de su trabajo son adecuados…', items: [
    ['3.1', '¿A su capacidad física?', 'NO'], ['3.2', '¿A la temperatura ambiental?', 'NO'], ['3.3', '¿A su edad?', 'NO'],
    ['3.4', '¿A su entrenamiento?', 'NO'], ['3.5', '¿Existen pausas establecidas?', 'NO']] },
  // 4. Carga mental, 5. Ritmo, 6. Automatización y 7. Jornada se retiraron (0051): el seguimiento
  // se centra en los problemas detectados. Se conserva la numeración de la hoja en papel.
  { t: '8. Traumatismos repetidos', items: [
    ['8.1', '¿Durante el día ha tenido sensaciones repetitivas de pesadez, calambres, pinchazos u hormigueo en una o ambas manos?', 'SI'],
    ['8.2', '¿Durante el día ha tenido sensaciones repetidas de hinchazón o molestias en algún antebrazo o codo?', 'SI'],
    ['8.3', '¿Durante el día ha tenido sensaciones repetidas de molestias o quemazón en los hombros?', 'SI'],
    ['8.4', '¿Alguna de estas alteraciones (pesadez, estremecimiento, inflamación o dolor) le ha hecho despertar mientras dormía?', 'SI'],
    ['8.5.1', 'Las molestias aparecen por la mañana', 'SI'],
    ['8.5.2', 'Las molestias aparecen por la tarde', 'SI'],
    ['8.5.3', 'Las molestias aparecen por la tarde - noche', 'SI'],
    ['8.5.4', 'Las molestias aparecen por la noche', 'SI']] }
];
TOP.MOMENTOS = [[1, 'Mañanas'], [2, 'Tardes'], [3, 'Noche'], [4, 'Varía según los días'], [5, 'Constantemente']];
TOP.ergoTotal = function () { return TOP.ERGO.reduce(function (n, s) { return n + s.items.length; }, 0); };

/* ------------------------------------------------ catálogos y datos */
TOP.cargarCatalogos = function () {
  if (TOP._cat) return TOP._cat;
  TOP._cat = Promise.all([
    sb.from('top_actividades').select('*').order('orden').order('id'),
    sb.from('top_estandar_items').select('*').eq('activo', true).order('presentacion').order('orden'),
    sb.from('listas_maestras').select('tipo,valor').in('tipo', ['fundo', 'presentacion']).eq('activo', true).order('orden').order('valor')
  ]).then(function (r) {
    r.forEach(function (x) { if (x.error) throw new Error(x.error.message); });
    // Todas para mostrar tomas antiguas; las activas para elegir.
    TOP.todas = r[0].data;
    TOP.actividades = r[0].data.filter(function (a) { return a.activo; });
    TOP.items = r[1].data;
    TOP.listas.fundo = r[2].data.filter(function (x) { return x.tipo === 'fundo'; }).map(function (x) { return x.valor; });
    // Materiales = presentaciones de Tiempos de ciclo (Jarra 0.5 kg, Bandeja 2-5 kg) + Bulk 3.5.
    var m = r[2].data.filter(function (x) { return x.tipo === 'presentacion'; }).map(function (x) { return x.valor.toUpperCase(); });
    TOP.listas.material = TOP.ordenarMateriales(m.concat(['BULK 3.5']));
  }).catch(function (e) { TOP._cat = null; throw e; });
  return TOP._cat;
};

/* ------------------------------------------------ materiales (presentación real de cosecha) */
TOP.ordenarMateriales = function (lista) {
  var vistos = {};
  return lista.filter(function (x) { x = String(x || '').toUpperCase(); if (!x || vistos[x]) return false; vistos[x] = true; return true; })
    .map(function (x) { return x.toUpperCase(); })
    .sort(function (a, b) {
      var ra = /^JARRA/.test(a) ? 0 : (/^BANDEJA/.test(a) ? 1 : 2), rb = /^JARRA/.test(b) ? 0 : (/^BANDEJA/.test(b) ? 1 : 2);
      return ra - rb || a.localeCompare(b, 'es', { numeric: true });
    });
};
/** Familia del estándar (igual que fn_top_familia): JARRA* → JARRA; bandeja y bulk (granel) → BANDEJA. */
TOP.familia = function (material) { return /^JARRA/i.test(material || '') ? 'JARRA' : 'BANDEJA'; };
TOP.materialTxt = function (m) {
  return String(m || '—').toLowerCase().replace(/^./, function (c) { return c.toUpperCase(); }).replace(/ kg$/, ' kg');
};
TOP.familiaTxt = function (f) { return f === 'JARRA' ? 'estándar de jarra cosechera' : 'estándar de cosecha a granel'; };
TOP.ICO_MATERIAL = {
  JARRA: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M8 9h14l-1.5 17a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z"/><path d="M22 12h3a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4"/><circle cx="13" cy="7" r="2" fill="currentColor" stroke="none"/><circle cx="17" cy="6" r="2" fill="currentColor" stroke="none"/></svg>',
  BANDEJA: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 14h24l-2.5 10a2 2 0 0 1-2 1.5h-15a2 2 0 0 1-2-1.5z"/><circle cx="11" cy="11" r="2.2" fill="currentColor" stroke="none"/><circle cx="16" cy="10" r="2.2" fill="currentColor" stroke="none"/><circle cx="21" cy="11" r="2.2" fill="currentColor" stroke="none"/></svg>',
  BULK: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="5" y="9" width="22" height="17" rx="2"/><path d="M5 15h22M11 9V6h10v3"/></svg>'
};
TOP.icoMaterial = function (m) { return /^JARRA/i.test(m) ? TOP.ICO_MATERIAL.JARRA : (/^BULK/i.test(m) ? TOP.ICO_MATERIAL.BULK : TOP.ICO_MATERIAL.BANDEJA); };

/* ------------------------------------------------ lotes (mapa de calor) y cosechadores */
/** Lotes del mapa de Tiempos de ciclo (ciclos/data/lotes_arandano.geojson): { fundo: [{ lote, ha, variedades }] }. */
TOP.cargarLotes = function () {
  if (!TOP._lotes) {
    TOP._lotes = Promise.all([
      fetch('../../ciclos/data/lotes_arandano.geojson', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : { features: [] }; }).catch(function () { return { features: [] }; }),
      AT.rpc('fn_top_lotes_en_cosecha', { p_dias: 14 }).catch(function () { return []; })
    ]).then(function (r) {
      var porFundo = {};
      (r[0].features || []).forEach(function (f) {
        var p = f.properties || {};
        if (!p.fundo || !p.lote_clave) return;
        var l = porFundo[p.fundo] = porFundo[p.fundo] || [];
        // Un lote puede venir en varios polígonos: una sola ficha.
        if (!l.some(function (x) { return x.lote === p.lote_clave; })) l.push({ lote: p.lote_clave, ha: p.area_ha, variedades: p.variedades || '' });
      });
      // Lotes con ciclos recientes: material y variedad que se están cosechando.
      TOP.enCosecha = {};
      (r[1] || []).forEach(function (c) {
        TOP.enCosecha[c.fundo + '|' + c.lote] = c;
        var l = porFundo[c.fundo] = porFundo[c.fundo] || [];
        if (!l.some(function (x) { return x.lote === c.lote; })) l.push({ lote: c.lote, ha: null, variedades: c.variedad || '' });
      });
      Object.keys(porFundo).forEach(function (f) {
        porFundo[f].sort(function (a, b) { return a.lote.localeCompare(b.lote, 'es', { numeric: true }); });
      });
      TOP.lotes = porFundo;
      return porFundo;
    });
  }
  return TOP._lotes;
};
/** Ciclos recientes del lote (o de su base: YA1C → YA1). */
TOP.cosechaDe = function (fundo, lote) {
  if (!TOP.enCosecha || !fundo || !lote) return null;
  return TOP.enCosecha[fundo + '|' + lote] || Object.keys(TOP.enCosecha).map(function (k) { return TOP.enCosecha[k]; })
    .filter(function (c) {
      // Solo sublotes con letra (YA1C ↔ YA1); MA12 no es MA1.
      var largo = c.lote.length > lote.length ? c.lote : lote, corto = largo === c.lote ? lote : c.lote;
      return c.fundo === fundo && largo.indexOf(corto) === 0 && /^[A-Z]+$/.test(largo.substring(corto.length));
    })
    .sort(function (a, b) { return a.ultima < b.ultima ? 1 : -1; })[0] || null;
};

TOP.cargarCosechadores = function (forzar) {
  if (!TOP._cos || forzar) {
    TOP._cos = sb.from('top_cosechadores').select('*').order('nombre').limit(5000).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      TOP.cosechadores = r.data;
      return r.data;
    }).catch(function (e) { TOP._cos = null; throw e; });
  }
  return TOP._cos;
};
/** Sin tildes y en minúsculas, para buscar. */
TOP.norm = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };

TOP.actividad = function (id) { return TOP.todas.filter(function (a) { return a.id === Number(id); })[0] || { nombre: '—', clase: 'soporte' }; };
TOP.item = function (id) { return TOP.items.filter(function (a) { return a.id === Number(id); })[0]; };
TOP.itemsDe = function (presentacion) { return TOP.items.filter(function (i) { return i.presentacion === presentacion; }); };

/**
 * Respuestas de estándar que valen para el material ACTUAL de cada evaluación. Si se cambió el material
 * (p. ej. de granel a jarra) después de responder, las respuestas del otro estándar quedan en la base pero no se
 * agrupan en Resumen ni reportes. Un ítem fuera del catálogo cargado se conserva (no hay con qué compararlo).
 */
TOP.cumpDelMaterial = function (cump, evals) {
  var pres = {};
  (evals || []).forEach(function (e) { pres[e.id] = e.presentacion; });
  return (cump || []).filter(function (c) {
    var it = TOP.item(c.item_id), p = pres[c.evaluacion_id];
    return !it || !p || !it.presentacion || it.presentacion === p;
  });
};

/** Fundos que puede usar este usuario (perfiles.fundos; vacío = todos). */
TOP.misFundos = function () {
  var m = AT.esAdmin() || !AT.perfil ? [] : (AT.perfil.fundos || []).filter(Boolean);
  var ops = TOP.listas.fundo.slice();
  return m.length ? ops.filter(function (f) { return m.indexOf(f) > -1; }).concat(m.filter(function (f) { return ops.indexOf(f) < 0; })) : ops;
};
TOP.puedeEditar = function (ev) {
  if (!ev || ev.anulada) return false;
  return AT.esAdmin() || (AT.puedeCapturar() && AT.tieneAcceso('campo.top.evaluar') && ev.evaluador_id === AT.perfil.id);
};

/** Trae las filas de `tabla` de varias evaluaciones (en tandas para no alargar la URL). */
TOP.porEvaluaciones = function (tabla, ids) {
  if (!ids.length) return Promise.resolve([]);
  var tandas = [];
  for (var i = 0; i < ids.length; i += 120) tandas.push(ids.slice(i, i + 120));
  // El servidor entrega como máximo 1000 filas por consulta: se pide por páginas hasta traerlo todo
  // (antes se cortaba en 1000 y faltaban tomas de tiempo y verificaciones en el Resumen y el Excel).
  var PAG = 1000;
  // Orden estable por la clave de cada tabla para que las páginas no se repitan ni salten filas.
  var orden = { top_cumplimiento: ['evaluacion_id', 'item_id', 'ronda'], top_ergonomia: ['evaluacion_id'], top_encuestas: ['evaluacion_id'] }[tabla] || ['id'];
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
  return Promise.all(tandas.map(tanda)).then(function (rs) {
    return rs.reduce(function (a, b) { return a.concat(b); }, []);
  });
};

/** Evaluaciones vigentes de un filtro { desde, hasta, presentacion, fundo } con todo su detalle. */
TOP.cargarDatos = function (f) {
  f = f || {};
  var q = sb.from('top_evaluaciones').select('*').eq('anulada', false).order('fecha', { ascending: false }).limit(1000);
  if (f.desde) q = q.gte('fecha', f.desde);
  if (f.hasta) q = q.lte('fecha', f.hasta);
  // MIXTO = jarra y granel juntos (igual que Todos): no filtra.
  if (f.presentacion === 'JARRA' || f.presentacion === 'BANDEJA') q = q.eq('presentacion', f.presentacion);
  if (f.fundo) q = q.eq('fundo', f.fundo);
  // Kg, Semana, Líder y Cosechador se filtran en el navegador (TOP.filtrarDatos).
  return Promise.all([TOP.cargarCatalogos(), q]).then(function (r) {
    if (r[1].error) throw new Error(r[1].error.message);
    var evals = r[1].data, ids = evals.map(function (e) { return e.id; });
    return Promise.all([TOP.porEvaluaciones('top_tiempos', ids), TOP.porEvaluaciones('top_cumplimiento', ids),
      TOP.porEvaluaciones('top_reba', ids), TOP.porEvaluaciones('top_ergonomia', ids), TOP.porEvaluaciones('top_encuestas', ids)]).then(function (d) {
      return { evals: evals, tiempos: d[0], cump: TOP.cumpDelMaterial(d[1], evals), reba: d[2], ergo: d[3], enc: d[4], filtro: f };
    });
  });
};

/* ------------------------------------------------ filtros del Resumen que se aplican en el navegador */
/** Kg del material: «JARRA 0.5 KG» → «0.5»; «BANDEJA 2.0-5.0 KG» → «2.0-5.0»; «BULK 3.5» → «3.5». */
TOP.kgDe = function (material) {
  var m = String(material || '').replace(/,/g, '.').match(/(\d+(?:\.\d+)?(?:\s*-\s*\d+(?:\.\d+)?)?)/);
  return m ? m[1].replace(/\s+/g, '') : '';
};
TOP.kgOpciones = function () {
  var v = {};
  (TOP.listas.material || []).forEach(function (m) { var k = TOP.kgDe(m); if (k) v[k] = true; });
  return Object.keys(v).sort(function (a, b) { return parseFloat(a) - parseFloat(b) || a.localeCompare(b); });
};
/** Semana ISO de una fecha «AAAA-MM-DD» → «AAAA-Sss». */
TOP.semanaDe = function (fecha) {
  if (!fecha) return '';
  var d = new Date(Date.UTC(+fecha.substring(0, 4), +fecha.substring(5, 7) - 1, +fecha.substring(8, 10)));
  var dia = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dia);
  var ini = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return d.getUTCFullYear() + '-S' + TOP.pad(Math.ceil(((d - ini) / 86400000 + 1) / 7));
};
TOP.semanaTxt = function (s) { return s ? 'Semana ' + Number(s.substring(6)) + ' · ' + s.substring(0, 4) : '—'; };
/** Clave de un cosechador para promediar por persona (por nombre, como el conteo de «Cosechadores TOP»). */
TOP.claveCos = function (e) { return TOP.norm(e.cosechador).replace(/\s+/g, ' ').trim() || ('ev:' + e.id); };

/** Deja en D solo lo que cumple Semana, Líder, Cosechador y Kg (los demás filtros van al servidor). */
TOP.filtrarDatos = function (D, f) {
  if (!f.semana && !f.lider && !f.cosechador && !f.kg) return D;
  var evals = D.evals.filter(function (e) {
    return (!f.semana || TOP.semanaDe(e.fecha) === f.semana) && (!f.lider || (e.lider || '') === f.lider) &&
      (!f.cosechador || TOP.claveCos(e) === f.cosechador) && (!f.kg || TOP.kgDe(e.material) === f.kg);
  });
  var ids = {};
  evals.forEach(function (e) { ids[e.id] = true; });
  var de = function (l) { return (l || []).filter(function (x) { return ids[x.evaluacion_id]; }); };
  return { evals: evals, tiempos: de(D.tiempos), cump: de(D.cump), reba: de(D.reba), ergo: de(D.ergo), enc: de(D.enc), filtro: f };
};

TOP.prom = function (l) {
  var v = l.filter(function (x) { return x !== null && x !== undefined && !isNaN(x); });
  return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null;
};
/** Nivel REBA de un puntaje (también de un promedio, redondeado). */
TOP.rebaNivel = function (f) { f = Math.round(f); return f <= 1 ? 0 : (f <= 3 ? 1 : (f <= 7 ? 2 : (f <= 10 ? 3 : 4))); };
/** Documentos del estándar (top_estandar_items.tipo) en el orden del Resumen. */
TOP.DOCS = [
  { tipo: 'LUP', t: 'LUP Guía para la cosecha' },
  { tipo: 'FORMATO', t: 'Estándar de puesto' },
  { tipo: 'INSTRUCTIVO', t: 'Instructivo' }
];
/** Cuántos aspectos más desfavorables se listan por sección del checklist (PPT de mejoras). */
TOP.ERGO_TOP = { '1': 2, '2': 5, '3': 2, '8': 2 };

/** Segmentos de una postura REBA con su exigencia relativa (valor con modificadores ÷ máximo posible). */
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

/* ------------------------------------------------ análisis (Resumen, Propuesta y reportes) */
TOP.analizar = function (D, suplemento) {
  var sup = (Number(suplemento) || 0) / 100, A = {};
  var cerrados = D.tiempos.filter(function (t) { return t.duracion_seg !== null && t.duracion_seg >= 0; });

  // Tiempos por actividad: cada toma es una muestra.
  A.actividades = TOP.actividades.map(function (a) {
    var muestras = cerrados.filter(function (t) { return t.actividad_id === a.id; });
    var est = TOP.estadistica(muestras.map(function (t) { return t.duracion_seg; }));
    var evals = {};
    muestras.forEach(function (t) { evals[t.evaluacion_id] = true; });
    est.actividad = a;
    est.nEval = Object.keys(evals).length;
    est.estandar = est.n ? Math.round(est.med * (1 + sup)) : null;
    return est;
  });

  // Jornada por evaluación: total por clase de actividad y su porcentaje.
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

  // Cumplimiento por ítem.
  A.items = TOP.items.map(function (it) {
    var filas = D.cump.filter(function (c) { return c.item_id === it.id && c.resultado; });
    var n = { C: 0, NC: 0, NA: 0 };
    filas.forEach(function (c) { n[c.resultado]++; });
    var aplican = n.C + n.NC;
    var practicas = {};
    D.cump.filter(function (c) { return c.item_id === it.id && c.practica_top; }).forEach(function (c) { practicas[c.practica_top.trim()] = (practicas[c.practica_top.trim()] || 0) + 1; });
    return { item: it, C: n.C, NC: n.NC, NA: n.NA, total: filas.length, pct: aplican ? n.C / aplican * 100 : null,
      practicas: Object.keys(practicas).map(function (p) { return { t: p, n: practicas[p] }; }).sort(function (a, b) { return b.n - a.n; }),
      obs: D.cump.filter(function (c) { return c.item_id === it.id && c.observacion; }).map(function (c) { return c.observacion; }),
      fotos: D.cump.filter(function (c) { return c.item_id === it.id; }).reduce(function (l, c) { return l.concat(c.fotos || []); }, []) };
  }).filter(function (x) { return x.total > 0 || x.practicas.length; });
  var c = 0, nc = 0;
  A.items.forEach(function (x) { c += x.C; nc += x.NC; });
  A.cumplimiento = c + nc ? c / (c + nc) * 100 : null;

  // REBA.
  A.reba = { n: D.reba.length, niveles: [0, 0, 0, 0, 0], prom: TOP.estadistica(D.reba.map(function (r) { return r.puntaje_final; })) };
  D.reba.forEach(function (r) { if (r.nivel !== null) A.reba.niveles[r.nivel]++; });
  A.reba.segmentos = ['cuello', 'tronco', 'piernas', 'brazo', 'antebrazo', 'muneca'].map(function (k) {
    var seg = TOP.REBA_SEG.filter(function (s) { return s.k === k; })[0], max = seg.op[seg.op.length - 1].v;
    var est = TOP.estadistica(D.reba.map(function (r) { return r[k]; }));
    return { k: k, t: seg.t, prom: est.prom, max: max, nMax: D.reba.filter(function (r) { return r[k] === max; }).length };
  });
  A.reba.porActividad = TOP.actividades.map(function (a) {
    var filas = D.reba.filter(function (r) { return r.actividad_id === a.id; });
    return { actividad: a, n: filas.length, est: TOP.estadistica(filas.map(function (r) { return r.puntaje_final; })),
      max: filas.reduce(function (m, r) { return Math.max(m, r.puntaje_final || 0); }, 0) };
  }).filter(function (x) { return x.n; });

  // Ergonomía.
  var nErgo = D.ergo.length;
  A.ergo = { n: nErgo, secciones: TOP.ERGO.map(function (s) {
    var items = s.items.map(function (it) {
      var r = { SI: 0, NO: 0, NS: 0 };
      D.ergo.forEach(function (e) { var v = (e.respuestas || {})[it[0]]; if (r[v] !== undefined) r[v]++; });
      var resp = r.SI + r.NO, momentos = [0, 0, 0, 0, 0];
      if (s.dolor) D.ergo.forEach(function (e) { ((e.dolor || {})[it[0]] || []).forEach(function (m) { if (m >= 1 && m <= 5) momentos[m - 1]++; }); });
      return { c: it[0], t: it[1], malo: it[2], SI: r.SI, NO: r.NO, NS: r.NS, desfav: resp ? r[it[2]] / resp * 100 : null, momentos: momentos };
    });
    // % de la sección = promedio simple del % de cada pregunta (cada pregunta pesa igual, como la tabla
    // del formato: 100/7, 100/13, 100/5). Las sub-preguntas 8.5.1–8.5.4 cuentan juntas como la pregunta 8.5.
    var grupos = {}, orden = [];
    items.forEach(function (i) {
      var g = i.c.split('.').slice(0, 2).join('.');
      if (!grupos[g]) { grupos[g] = []; orden.push(g); }
      grupos[g].push(i.desfav);
    });
    var top = TOP.ERGO_TOP[s.t.charAt(0)] || 2;
    return { t: s.t, dolor: !!s.dolor, items: items, desfav: TOP.prom(orden.map(function (g) { return TOP.prom(grupos[g]); })),
      peores: items.filter(function (i) { return i.desfav; }).sort(function (a, b) { return b.desfav - a.desfav; }).slice(0, top) };
  }) };

  // Encuesta de factores de rendimiento (encuesta.js).
  var encs = (D.enc || []).filter(function (x) { return x.acepto; });
  var quien = function (x) { var e = D.evals.filter(function (v) { return v.id === x.evaluacion_id; })[0]; return e ? e.cosechador : ''; };
  var dist = function (k) {
    return ENC.OP[k].map(function (o) {
      return { v: o[0], t: o[1], n: encs.filter(function (x) { return String((x.respuestas || {})[k]) === String(o[0]); }).length };
    });
  };
  var textos = function (k) {
    return encs.filter(function (x) { return ((x.respuestas || {})[k] || '').trim(); })
      .map(function (x) { return { t: x.respuestas[k].trim(), quien: quien(x) }; });
  };
  A.enc = {
    n: encs.length, noAcepto: (D.enc || []).length - encs.length,
    p1: dist('p1'), p3: dist('p3'), p4: dist('p4'), p8: dist('p8'), presentaciones: dist('presentaciones'),
    // Factores que quitan tiempo: 1º = 3 pts, 2º = 2, 3º = 1.
    factores: ENC.OP.p6.map(function (o) {
      var pos = [0, 0, 0];
      encs.forEach(function (x) { var i = ((x.respuestas || {}).p6 || []).indexOf(o[0]); if (i > -1) pos[i]++; });
      return { v: o[0], t: o[1], pos: pos, menciones: pos[0] + pos[1] + pos[2], puntos: pos[0] * 3 + pos[1] * 2 + pos[2] };
    }).filter(function (f) { return f.menciones; }).sort(function (a, b) { return b.puntos - a.puntos; }),
    otros: textos('p6_otro'), metodo: textos('p2'), distinto: textos('p3_que'), granel: textos('p5_granel'), jarra: textos('p5_jarra'),
    resuelve: textos('p7'), trucos: textos('p9'), mejoras: textos('p10')
  };

  TOP.analizarPorCosechador(D, A, cerrados);
  return A;
};

/**
 * Resultados por cosechador (PPT de mejoras): cada persona pesa igual en los KPI del Resumen.
 *  · Tiempo productivo: % productivo de cada jornada → promedio del cosechador → promedio general.
 *  · Cumplimiento: % de cada ronda (C ÷ (C + NC)) → promedio del cosechador → promedio general.
 *  · REBA: promedio de sus posturas → promedio general (con el nivel y la acción del promedio).
 *  · Tiempo por actividad: tiempo acumulado de la actividad en cada jornada, promediado entre jornadas.
 */
TOP.analizarPorCosechador = function (D, A, cerrados) {
  var cos = {}, lista = [];
  D.evals.forEach(function (e) {
    var k = TOP.claveCos(e);
    if (!cos[k]) { cos[k] = { clave: k, nombre: e.cosechador || '—', evals: [], pctProd: [], pctEspera: [], pctCump: [], reba: [] }; lista.push(cos[k]); }
    cos[k].evals.push(e);
  });
  var cosDe = {};
  D.evals.forEach(function (e) { cosDe[e.id] = cos[TOP.claveCos(e)]; });

  A.jornadas.forEach(function (j) {
    var c = cosDe[j.ev.id];
    c.pctProd.push(j.tot.productiva / j.total * 100);
    c.pctEspera.push(j.tot.espera / j.total * 100);
  });
  var rondas = {};
  D.cump.forEach(function (x) {
    if (x.resultado !== 'C' && x.resultado !== 'NC') return;
    var k = x.evaluacion_id + '|' + (x.ronda || 1), r = rondas[k] = rondas[k] || { ev: x.evaluacion_id, C: 0, NC: 0 };
    r[x.resultado]++;
  });
  Object.keys(rondas).forEach(function (k) { var r = rondas[k]; if (cosDe[r.ev]) cosDe[r.ev].pctCump.push(r.C / (r.C + r.NC) * 100); });
  D.reba.forEach(function (r) { if (cosDe[r.evaluacion_id] && r.puntaje_final !== null) cosDe[r.evaluacion_id].reba.push(r); });

  lista.forEach(function (c) {
    c.prod = TOP.prom(c.pctProd);
    c.espera = TOP.prom(c.pctEspera);
    c.cump = TOP.prom(c.pctCump);
    c.rebaProm = TOP.prom(c.reba.map(function (r) { return r.puntaje_final; }));
    c.rebaNivel = c.rebaProm === null ? null : TOP.rebaNivel(c.rebaProm);
    // Partes del cuerpo con más riesgo: exigencia relativa promedio de cada segmento en sus posturas.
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
  var esp = TOP.prom(lista.map(function (c) { return c.espera; }));
  A.kpi = {
    prod: TOP.prom(lista.map(function (c) { return c.prod; })), espera: esp,
    cump: TOP.prom(lista.map(function (c) { return c.cump; })),
    reba: TOP.prom(lista.map(function (c) { return c.rebaProm; })),
    nProd: lista.filter(function (c) { return c.prod !== null; }).length,
    nCump: lista.filter(function (c) { return c.cump !== null; }).length,
    nReba: lista.filter(function (c) { return c.rebaProm !== null; }).length
  };
  A.reba.nivelesCos = [0, 0, 0, 0, 0];
  lista.forEach(function (c) { if (c.rebaNivel !== null) A.reba.nivelesCos[c.rebaNivel]++; });

  // Tiempo acumulado por jornada de cada actividad.
  A.actividades.forEach(function (x) {
    var porEval = {};
    cerrados.forEach(function (t) { if (t.actividad_id === x.actividad.id) porEval[t.evaluacion_id] = (porEval[t.evaluacion_id] || 0) + t.duracion_seg; });
    var sumas = Object.keys(porEval).map(function (k) { return porEval[k]; });
    x.acum = TOP.prom(sumas);
    x.nJornadas = sumas.length;
  });

  // Cumplimiento por documento del estándar (LUP, Estándar de puesto, Instructivo).
  A.docs = TOP.DOCS.map(function (d) {
    var its = A.items.filter(function (x) { return x.item.tipo === d.tipo; });
    var ids = {};
    its.forEach(function (x) { ids[x.item.id] = true; });
    var porCos = {};
    D.cump.forEach(function (x) {
      if (!ids[x.item_id] || (x.resultado !== 'C' && x.resultado !== 'NC') || !cosDe[x.evaluacion_id]) return;
      var k = cosDe[x.evaluacion_id].clave, p = porCos[k] = porCos[k] || { C: 0, NC: 0 };
      p[x.resultado]++;
    });
    var titulos = {};
    its.forEach(function (x) { titulos[x.item.estandar] = true; });
    its.forEach(function (x) { x.pctNC = x.C + x.NC ? x.NC / (x.C + x.NC) * 100 : null; });
    return { tipo: d.tipo, t: d.t, titulos: Object.keys(titulos), nCos: Object.keys(porCos).length,
      pct: TOP.prom(Object.keys(porCos).map(function (k) { return porCos[k].C / (porCos[k].C + porCos[k].NC) * 100; })),
      items: its.slice().sort(function (a, b) { return (b.pctNC === null ? -1 : b.pctNC) - (a.pctNC === null ? -1 : a.pctNC); }) };
  }).filter(function (d) { return d.items.length; });
};

/** Sugerencias de actualización del estándar a partir de lo que hacen los TOP. */
TOP.sugerencias = function (A) {
  var s = [];
  A.items.forEach(function (x) {
    if (x.pct === null || (x.C + x.NC) < 1) return;
    var it = x.item, base = (x.C + x.NC) + ' TOP evaluados: ' + x.C + ' cumplen y ' + x.NC + ' no (' + DR.num(x.pct, 0) + '% de cumplimiento).';
    var prac = x.practicas.length ? ' Práctica observada en los TOP: «' + x.practicas[0].t + '»' + (x.practicas[0].n > 1 ? ' (' + x.practicas[0].n + ' casos)' : '') + '.' : '';
    if (x.pct < 50) {
      s.push({ ambito: 'estandar', tipo: x.practicas.length ? 'modificar' : 'eliminar', presentacion: it.presentacion, item_id: it.id,
        texto_actual: it.descripcion, texto_propuesto: x.practicas.length ? x.practicas[0].t : '',
        sustento: 'La mayoría de los TOP no sigue este paso. ' + base + prac, peso: 100 - x.pct });
    } else if (x.pct < 80) {
      s.push({ ambito: 'estandar', tipo: 'modificar', presentacion: it.presentacion, item_id: it.id, texto_actual: it.descripcion,
        texto_propuesto: x.practicas.length ? x.practicas[0].t : '', sustento: 'Cumplimiento parcial entre los TOP. ' + base + prac, peso: 80 - x.pct });
    } else if (x.practicas.length) {
      s.push({ ambito: 'estandar', tipo: 'modificar', presentacion: it.presentacion, item_id: it.id, texto_actual: it.descripcion,
        texto_propuesto: x.practicas[0].t, sustento: 'Los TOP cumplen el paso y además aplican una práctica que podría incorporarse. ' + base + prac, peso: 10 });
    }
  });
  A.actividades.forEach(function (x) {
    if (!x.n) return;
    var a = x.actividad, base = x.n + ' tomas en ' + x.nEval + ' TOP: mediana ' + TOP.seg(x.med) + ', promedio ' + TOP.seg(x.prom) +
      ', rango intercuartil ' + TOP.seg(x.p25) + '–' + TOP.seg(x.p75) + ' (CV ' + DR.num(x.cv, 0) + '%).';
    if (a.clase === 'espera') {
      s.push({ ambito: 'actividad', tipo: 'eliminar', actividad_id: a.id, texto_actual: a.nombre, tiempo_estandar_seg: 0,
        texto_propuesto: 'Eliminar la espera atacando su causa (abastecimiento, recojo o instrucciones a tiempo).',
        sustento: 'Actividad sin valor agregado registrada aun en el personal TOP. ' + base, peso: 50 + x.n });
    } else {
      s.push({ ambito: 'actividad', tipo: a.clase === 'soporte' && x.cv > 40 ? 'reducir' : 'mantener', actividad_id: a.id, texto_actual: a.nombre,
        tiempo_estandar_seg: x.estandar, texto_propuesto: 'Tiempo estándar: ' + TOP.seg(x.estandar) + ' (mediana TOP + suplemento).',
        sustento: (a.clase === 'soporte' && x.cv > 40 ? 'Alta variación entre TOP: estandarizar el método del más rápido. ' : 'Tiempo estándar sustentado en el personal TOP. ') + base, peso: 20 });
    }
  });
  if (A.reba.n) {
    var alto = A.reba.niveles[3] + A.reba.niveles[4];
    var peor = A.reba.segmentos.slice().sort(function (a, b) { return (b.prom || 0) / b.max - (a.prom || 0) / a.max; })[0];
    if (alto || (A.reba.prom.prom || 0) >= 4) {
      s.push({ ambito: 'ergonomia', tipo: 'nuevo', texto_actual: '',
        texto_propuesto: 'Incluir en el estándar la postura correcta de ' + peor.t.toLowerCase() + ' y pausas activas.',
        sustento: A.reba.n + ' evaluaciones REBA: ' + alto + ' en riesgo alto o muy alto; puntaje promedio ' + DR.num(A.reba.prom.prom, 1) +
          '. Segmento más exigido: ' + peor.t + ' (promedio ' + DR.num(peor.prom, 1) + ' de ' + peor.max + ').', peso: 60 + alto });
    }
  }
  if (A.enc && A.enc.n) {
    A.enc.factores.slice(0, 3).forEach(function (f, i) {
      s.push({ ambito: 'otro', tipo: 'reducir', texto_actual: f.t,
        texto_propuesto: 'Atacar «' + f.t.toLowerCase() + '» como causa de tiempo perdido en el estándar.',
        sustento: 'Encuesta a ' + A.enc.n + ' cosechadores TOP: ' + f.menciones + ' lo ponen entre los 3 factores que más tiempo les quitan (' +
          f.pos[0] + ' en 1º lugar, ' + f.pos[1] + ' en 2º, ' + f.pos[2] + ' en 3º).', peso: 45 - i * 5 + f.puntos });
    });
    A.enc.trucos.forEach(function (t) {
      s.push({ ambito: 'estandar', tipo: 'nuevo', texto_actual: '', texto_propuesto: t.t,
        sustento: 'Truco declarado por el cosechador TOP ' + t.quien + ' en la encuesta (pregunta 9): validar con tiempos y cumplimiento antes de incorporarlo.', peso: 15 });
    });
    A.enc.mejoras.forEach(function (t) {
      s.push({ ambito: 'otro', tipo: 'modificar', texto_actual: '', texto_propuesto: t.t,
        sustento: 'Mejora pedida por el cosechador TOP ' + t.quien + ' (pregunta 10: puesto, herramienta o instructivo).', peso: 12 });
    });
  }
  return s.sort(function (a, b) { return b.peso - a.peso; });
};
