/* ============================================================================
 * calculo.js — CÁLCULOS DEL ESTUDIO DE PORTABIN (funciones puras, sin DOM)
 * Un recorrido tiene tres tramos: ingreso → carga → salida. Por tramo:
 *   segundos  de las horas del cronómetro (ingreso_ini, carga_ini, salida_ini, fin) o,
 *             si faltan (registros importados del Excel), de s_ingreso / s_carga / s_salida
 *   metros    m_ingreso / m_carga / m_salida (se miden después: GPS, regla en el mapa o a mano)
 *   km/h      metros / segundos × 3.6
 * Un recorrido está «pendiente» mientras le falten los metros de algún tramo.
 * Lo usan la captura (registro.js, mapa.js) y el Resumen / Excel (resumen.js, reporte.js).
 * ==========================================================================*/
var PBC = {};

PBC.TRAMOS = ['ingreso', 'carga', 'salida'];
PBC.TXT = { ingreso: 'Ingreso', carga: 'Carga', salida: 'Salida' };
/** Hora con la que empieza cada tramo y la que lo cierra. */
PBC.HORAS = { ingreso: ['ingreso_ini', 'carga_ini'], carga: ['carga_ini', 'salida_ini'], salida: ['salida_ini', 'fin'] };
PBC.R = 6371008.8;   // radio medio de la Tierra (m)

/** Número o null (acepta los numeric que llegan como texto). */
PBC.n = function (v) {
  if (v === null || v === undefined || v === '') return null;
  var x = Number(typeof v === 'string' ? v.replace(',', '.') : v);
  return isFinite(x) ? x : null;
};

/** Metros de una línea [[lat,lng],...] (haversine). Puntos inválidos se saltan. */
PBC.distancia = function (puntos) {
  if (!puntos || !puntos.length) return 0;
  var rad = Math.PI / 180, total = 0, prev = null;
  puntos.forEach(function (p) {
    if (!p || p.length < 2) return;
    var la = PBC.n(p[0]), lo = PBC.n(p[1]);
    if (la === null || lo === null || Math.abs(la) > 90 || Math.abs(lo) > 180) return;
    if (prev) {
      var dLa = (la - prev[0]) * rad, dLo = (lo - prev[1]) * rad;
      var a = Math.sin(dLa / 2) * Math.sin(dLa / 2) +
        Math.cos(prev[0] * rad) * Math.cos(la * rad) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
      total += 2 * PBC.R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
    prev = [la, lo];
  });
  return total;
};

/** Segundos entre dos horas ISO (con milisegundos); null si falta una o el orden es inverso. */
PBC.entre = function (ini, fin) {
  if (!ini || !fin) return null;
  var a = new Date(ini).getTime(), b = new Date(fin).getTime();
  if (isNaN(a) || isNaN(b) || b < a) return null;
  return (b - a) / 1000;
};

/** { ingreso, carga, salida } en segundos: de las horas si están (precisión de ms); si no, de s_*. null si falta. */
PBC.segundos = function (rec) {
  var r = {};
  PBC.TRAMOS.forEach(function (t) {
    var h = PBC.HORAS[t], s = rec ? PBC.entre(rec[h[0]], rec[h[1]]) : null;
    if (s === null && rec) s = PBC.n(rec['s_' + t]);
    r[t] = s === null || s < 0 ? null : s;
  });
  return r;
};

/** km/h, o null si faltan metros o tiempo (o son 0). */
PBC.kmh = function (metros, segundos) {
  var m = PBC.n(metros), s = PBC.n(segundos);
  if (m === null || s === null || m <= 0 || s <= 0) return null;
  return m / s * 3.6;
};

/** Un tramo del recorrido: { s, m, kmh, pendiente } (pendiente = falta metros o tiempo). */
PBC.tramo = function (rec, t) {
  var s = PBC.segundos(rec)[t], m = rec ? PBC.n(rec['m_' + t]) : null;
  return { s: s, m: m, kmh: PBC.kmh(m, s), pendiente: m === null || s === null };
};

/** true si al tramo t le faltan metros. Un tramo que quedó sin tiempo (el cronómetro empezó después,
 *  en la carga o la salida) no cuenta como pendiente: igual se puede medir, pero no da km/h.
 *  Mientras el recorrido no tiene ningún tiempo (aún sin cronometrar), todos los tramos sin metros faltan. */
PBC.faltaMedir = function (rec, t) {
  if (!rec || PBC.n(rec['m_' + t]) !== null) return !rec;
  var s = PBC.segundos(rec), algunTiempo = PBC.TRAMOS.some(function (x) { return s[x] !== null; });
  return s[t] !== null || !(rec.fin || algunTiempo);
};
/** true si algún tramo del recorrido falta medir. */
PBC.pendiente = function (rec) {
  return PBC.TRAMOS.some(function (t) { return PBC.faltaMedir(rec, t); });
};

/** Estado de un registro según sus recorridos. */
PBC.estadoRegistro = function (recs) {
  if (!recs || !recs.length) return 'SIN_RECORRIDOS';
  return recs.some(PBC.pendiente) ? 'PENDIENTE' : 'COMPLETO';
};
PBC.ESTADO_TXT = { SIN_RECORRIDOS: 'Sin recorridos', PENDIENTE: 'Pendiente de metros', COMPLETO: 'Completo' };

/** Segundos → «1:24» (redondeado al segundo; desde 1 h, «1:02:05»). null → «—». */
PBC.mmss = function (seg) {
  var x = PBC.n(seg);
  if (x === null) return '—';
  var neg = x < 0, s = Math.round(Math.abs(x)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  var dos = function (v) { return (v < 10 ? '0' : '') + v; };
  return (neg && s ? '-' : '') + (h ? h + ':' + dos(m) : m) + ':' + dos(r);
};

/* ---------------------------------------------------------- estadística */
PBC.validos = function (l) { return (l || []).map(PBC.n).filter(function (v) { return v !== null; }); };
PBC.prom = function (l) {
  var v = PBC.validos(l);
  return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null;
};
PBC.mediana = function (l) {
  var v = PBC.validos(l).sort(function (a, b) { return a - b; });
  if (!v.length) return null;
  var m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

if (typeof module !== 'undefined' && module.exports) module.exports = PBC;
