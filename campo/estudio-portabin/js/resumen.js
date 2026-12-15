/* ============================================================================
 * resumen.js — RESUMEN DEL ESTUDIO DE PORTABIN
 * Filtros (fecha, fundo, lote, origen), KPI, cobertura (qué tramos tienen metros), gráfico de puntos de km/h
 * por tramo con atípicas marcadas, comparación por fundo/lote/suelo/tractor con barras y la lista de registros.
 * Exporta el Excel BD (igual al Excel original) y el GeoJSON de las rutas (reporte.js).
 * Datos: PB.cargarTodo() (datos.js) → { registros, recorridos, opciones }; cálculos en calculo.js.
 * Componentes visuales de ciclos/js/ui.js (UI.kpi, UI.panel, UI.tabla) y barras gf-* de estilos.css.
 * ==========================================================================*/
var PBRES = { base: null, D: null, cont: null };

PBRES.COLOR = { ingreso: '#0097CE', carga: '#76B729', salida: '#EF7C3B', total: '#C98A2E' };
PBRES.CLAVE = 'integra.portabin.filtro';

PBRES.leerFiltro = function () {
  try { var f = JSON.parse(localStorage.getItem(PBRES.CLAVE) || 'null'); if (f) return f; } catch (e) { /* sin filtro guardado */ }
  return { desde: '', hasta: '', fundo: '', lote: '', origen: '' };
};
PBRES.guardarFiltro = function (f) { try { localStorage.setItem(PBRES.CLAVE, JSON.stringify(f)); } catch (e) { /* modo privado */ } };

PBRES.opcion = function (v, t, sel) { return '<option value="' + DR.esc(v) + '"' + (sel === v ? ' selected' : '') + '>' + DR.esc(t) + '</option>'; };
PBRES.fecha = function (iso) { if (!iso) return '—'; var p = String(iso).substring(0, 10).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; };
PBRES.kmhTxt = function (v) { return v === null || v === undefined ? '—' : DR.num(v, 2); };
PBRES.ordenTxt = function (a, b) { return String(a).localeCompare(String(b), 'es', { numeric: true }); };

/** Pinta el Resumen dentro de cont. */
PBRES.pintar = function (cont) {
  PBRES.cont = cont;
  var f = PBRES.leerFiltro();
  cont.innerHTML = '<div class="vista pb-res">' + UI.encabezado('Ingeniería · Campo › Estudio de portabin', 'Resumen del estudio',
    'Velocidad del portabin (km/h) en el ingreso, la carga y la salida, por fundo, lote, suelo y tractor.',
    '<div class="acciones" style="margin-top:0"><button type="button" class="btn sec chico" id="pbBtnExcel">Excel BD</button>' +
    '<button type="button" class="btn sec chico" id="pbBtnGeo">GeoJSON de rutas</button></div>') +
    '<section class="panel entra"><div class="form" id="pbFiltro">' +
    '<div class="campo"><label>Desde</label><input type="date" data-campo="desde" value="' + DR.esc(f.desde || '') + '"></div>' +
    '<div class="campo"><label>Hasta</label><input type="date" data-campo="hasta" value="' + DR.esc(f.hasta || '') + '"></div>' +
    '<div class="campo"><label>Fundo</label><select data-campo="fundo"><option value="">Todos</option></select></div>' +
    '<div class="campo"><label>Lote</label><select data-campo="lote"><option value="">Todos</option></select></div>' +
    '<div class="campo"><label>Origen</label><select data-campo="origen">' + PBRES.opcion('', 'Todos', f.origen || '') +
      PBRES.opcion('EXCEL', 'Excel histórico', f.origen || '') + PBRES.opcion('APP', 'Registrado en la app', f.origen || '') + '</select></div>' +
    '</div></section><div id="pbResCuerpo"><div class="vacio">Cargando información…</div></div></div>';
  DR.entrarPaneles('#' + (cont.id || 'contenido'));
  DR.$('#pbBtnExcel').onclick = function () { PBRES.exportar('excel', this); };
  DR.$('#pbBtnGeo').onclick = function () { PBRES.exportar('geojson', this); };
  DR.$$('#pbFiltro [data-campo]').forEach(function (el) {
    el.onchange = function () {
      var nf = UI.leerForm('pbFiltro');
      if (el.getAttribute('data-campo') === 'fundo') nf.lote = '';   // el lote depende del fundo
      PBRES.guardarFiltro(nf);
      PBRES.aplicar(nf);
    };
  });
  PB.cargarTodo().then(function (base) {
    PBRES.base = base || { registros: [], recorridos: [], opciones: [] };
    PBRES.aplicar(f);
  }).catch(function (e) { UI.error(DR.$('#pbResCuerpo'), e); });
};

/** Filtra los datos cargados (sin volver al servidor) y dibuja. */
PBRES.aplicar = function (f) {
  if (!PBRES.base) return;
  PBRES.llenarOpciones(PBRES.base, f);
  PBRES.D = PBRES.filtrar(PBRES.base, f);
  PBRES.dibujar(DR.$('#pbResCuerpo'), PBRES.D);
};

/** D filtrado: registros por fecha, fundo y lote; recorridos de esos registros. */
PBRES.filtrar = function (base, f) {
  var regs = (base.registros || []).filter(function (r) {
    var fe = String(r.fecha || '').substring(0, 10);
    if (f.desde && fe < f.desde) return false;
    if (f.hasta && fe > f.hasta) return false;
    if (f.fundo && (r.fundo || '') !== f.fundo) return false;
    if (f.lote && (r.lote || '') !== f.lote) return false;
    if (f.origen && (r.origen === 'EXCEL' ? 'EXCEL' : 'APP') !== f.origen) return false;
    return true;
  }).sort(function (a, b) { return a.fecha === b.fecha ? PBRES.ordenTxt(a.codigo || '', b.codigo || '') : (a.fecha < b.fecha ? -1 : 1); });
  var pos = {};
  regs.forEach(function (r, i) { pos[r.id] = i + 1; });
  var recs = (base.recorridos || []).filter(function (x) { return pos[x.registro_id]; })
    .sort(function (a, b) { return (pos[a.registro_id] - pos[b.registro_id]) || ((a.numero || 0) - (b.numero || 0)); });
  return { registros: regs, recorridos: recs, opciones: base.opciones || [], filtro: f };
};

PBRES.llenarOpciones = function (base, f) {
  var fundos = {}, lotes = {};
  (base.registros || []).forEach(function (r) {
    if (r.fundo) fundos[r.fundo] = true;
    if (r.lote && (!f.fundo || r.fundo === f.fundo)) lotes[r.lote] = true;
  });
  var llenar = function (campo, mapa) {
    var sel = DR.$('#pbFiltro [data-campo="' + campo + '"]');
    if (!sel) return;
    var l = Object.keys(mapa).sort(PBRES.ordenTxt), act = f[campo] || '';
    if (act && l.indexOf(act) < 0) l.unshift(act);
    sel.innerHTML = PBRES.opcion('', 'Todos', act) + l.map(function (x) { return PBRES.opcion(x, x, act); }).join('');
  };
  llenar('fundo', fundos);
  llenar('lote', lotes);
};

PBRES.exportar = function (tipo, btn) {
  if (!PBRES.D) return;
  if (!PBRES.D.registros.length) { DR.toast('No hay registros para este filtro.', 'error'); return; }
  btn.classList.add('cargando');
  Promise.resolve().then(function () { return tipo === 'excel' ? PBREP.excel(PBRES.D) : PBREP.geojson(PBRES.D); })
    .catch(function (e) { DR.toast(e && e.message ? e.message : String(e), 'error'); })
    .then(function () { btn.classList.remove('cargando'); });
};

/* ------------------------------------------------------------ análisis */
/** Por recorrido: registro, tramos calculados y el total (si los tres tramos están completos). */
PBRES.analizar = function (D) {
  var regPorId = {};
  D.registros.forEach(function (r) { regPorId[r.id] = r; });
  var filas = D.recorridos.map(function (x) {
    var tr = {}, s = 0, m = 0, completo = true;
    PBC.TRAMOS.forEach(function (t) {
      tr[t] = PBC.tramo(x, t);
      if (tr[t].pendiente) completo = false; else { s += tr[t].s; m += tr[t].m; }
    });
    return { rec: x, reg: regPorId[x.registro_id] || {}, tr: tr, total: completo ? { s: s, m: m, kmh: PBC.kmh(m, s) } : null,
      pendiente: PBC.pendiente(x), pallets: PBC.n(x.pallets) };
  });
  var recsPorReg = {};
  D.recorridos.forEach(function (x) { (recsPorReg[x.registro_id] = recsPorReg[x.registro_id] || []).push(x); });
  return { filas: filas, recsPorReg: recsPorReg };
};

/* ------------------------------------------------------------ muestras y gráficos */
PBRES.cuantil = function (orden, q) {
  if (!orden.length) return null;
  var p = (orden.length - 1) * q, b = Math.floor(p), c = Math.min(b + 1, orden.length - 1);
  return orden[b] + (orden[c] - orden[b]) * (p - b);
};

/** Por tramo: cada muestra con metros y tiempo (km/h) y cuáles son atípicas.
 *  Atípica: con 5 o más muestras, más allá de Q1 − 3·RIC o Q3 + 3·RIC. Se marca y no entra en mediana ni promedio. */
PBRES.muestras = function (A) {
  var o = {};
  PBC.TRAMOS.forEach(function (t) {
    var l = A.filas.filter(function (f) { return f.tr[t].kmh !== null; }).map(function (f) {
      return { f: f, t: t, kmh: f.tr[t].kmh, s: f.tr[t].s, m: f.tr[t].m, app: f.reg.origen !== 'EXCEL' };
    });
    var ord = l.map(function (x) { return x.kmh; }).sort(function (a, b) { return a - b; });
    var q1 = PBRES.cuantil(ord, 0.25), q3 = PBRES.cuantil(ord, 0.75), med = PBRES.cuantil(ord, 0.5);
    var ric = Math.max((q3 || 0) - (q1 || 0), (med || 0) * 0.15);
    l.forEach(function (x) { x.atipico = l.length >= 5 && (x.kmh > q3 + 3 * ric || x.kmh < q1 - 3 * ric); });
    var ok = l.filter(function (x) { return !x.atipico; }), km = ok.map(function (x) { return x.kmh; });
    o[t] = { todas: l, ok: ok, atipicas: l.filter(function (x) { return x.atipico; }),
      med: PBC.mediana(km), prom: PBC.prom(km), seg: PBC.prom(ok.map(function (x) { return x.s; })), m: PBC.prom(ok.map(function (x) { return x.m; })),
      nApp: ok.filter(function (x) { return x.app; }).length };
  });
  return o;
};

/** Tope «redondo» del eje (1, 2, 2.5, 5 × 10^k). */
PBRES.tope = function (v) {
  if (!(v > 0)) return 1;
  var e = Math.pow(10, Math.floor(Math.log10(v))), pasos = [1, 2, 2.5, 5, 10];
  for (var i = 0; i < pasos.length; i++) if (pasos[i] * e >= v) return pasos[i] * e;
  return 10 * e;
};

/** Histograma de puntos de un tramo. Eje X: km/h. Eje Y: cuántas muestras cayeron en ese rango de km/h
 *  (los puntos se apilan; cada punto es una muestra y al tocarlo abre su registro). La línea punteada es la mediana.
 *  La escala sale de las muestras normales; una atípica que se pasa queda al borde con su valor. */
PBRES.CAJAS = 20;
PBRES.PASO = 15;   // px por punto apilado
PBRES.puntos = function (M, t) {
  var x = M[t], N = PBRES.CAJAS, P = PBRES.PASO;
  var tope = PBRES.tope(Math.max.apply(null, (x.ok.length ? x.ok : x.todas).map(function (p) { return p.kmh; }).concat([0.1])) * 1.05);
  var pos = function (v) { return (Math.min(1, v / tope) * 100).toFixed(2) + '%'; };
  var cajas = [];
  x.todas.slice().sort(function (a, b) { return a.kmh - b.kmh; }).forEach(function (p) {
    var c = Math.min(N - 1, Math.floor(p.kmh / tope * N));
    (cajas[c] = cajas[c] || []).push(p);
  });
  var alto = cajas.reduce(function (m, c) { return Math.max(m, c ? c.length : 0); }, 1);
  var dec = (tope / 4) % 1 ? (((tope / 4) * 10) % 1 ? 2 : 1) : 0, ancho = tope / N, decA = ((ancho * 10) % 1) ? 2 : 1;
  var h = '<div class="pb-pts" role="img" aria-label="Cuántas muestras de ' + PBC.TXT[t] + ' hay en cada rango de km/h">' +
    '<div class="pb-pts-y"><span class="pb-pts-ytit">muestras</span>';
  var pasoY = alto > 8 ? 2 : 1;
  for (var n = pasoY; n <= alto; n += pasoY) h += '<span style="bottom:' + ((n - 0.5) * P) + 'px">' + n + '</span>';
  h += '</div><div class="pb-pts-area" style="height:' + (alto * P + 6) + 'px">';
  for (var i = 0; i <= 4; i++) h += '<span class="pb-pts-l" style="left:' + (i * 25) + '%"></span>';
  for (n = 1; n <= alto; n++) h += '<span class="pb-pts-h" style="bottom:' + (n * P) + 'px"></span>';
  if (x.med !== null) h += '<span class="pb-pts-med" style="left:' + pos(x.med) + '"></span>';
  cajas.forEach(function (c, ci) {
    if (!c) return;
    var izq = ((ci + 0.5) / N * 100).toFixed(2) + '%';
    c.forEach(function (p, k) {
      var fuera = p.kmh > tope;
      var tip = (p.f.reg.codigo || '') + ' · recorrido ' + (p.f.rec.numero || '') + ' · ' + DR.num(p.kmh, 2) + ' km/h (' + DR.num(p.m, 1) + ' m en ' + PBC.mmss(p.s) + ')' +
        (p.app ? ' · App' : ' · Excel') + (p.atipico ? ' · ATÍPICO' : '');
      h += '<a class="pb-pt' + (p.atipico ? ' atipico' : p.app ? ' app' : '') + (fuera ? ' fuera' : '') + '" href="#registro/' + DR.esc(p.f.reg.id) + '" title="' + DR.esc(tip) +
        '" style="left:' + izq + ';bottom:' + (k * P + P / 2) + 'px;--c:' + PBRES.COLOR[t] + '">' + (fuera ? '<b>' + DR.num(p.kmh, 0) + '</b>' : '') + '</a>';
    });
  });
  h += '</div><div class="pb-pts-eje">';
  for (i = 0; i <= 4; i++) h += '<span style="left:' + (i * 25) + '%">' + DR.num(tope * i / 4, dec) + (i === 4 ? ' km/h' : '') + '</span>';
  return h + '</div><div class="pb-pts-nota">Cada columna junta las muestras de un rango de ' + DR.num(ancho, decA) + ' km/h.</div></div>';
};

/** Barras horizontales simples (cada fila: nombre, barra, cifra). */
PBRES.hbarras = function (items, color) {
  var max = items.reduce(function (m, i) { return Math.max(m, i.valor || 0); }, 0) || 1;
  return '<div class="pb-hb">' + items.map(function (it) {
    return '<div class="pb-hb-f"><span class="pb-hb-n" title="' + DR.esc(it.etq) + '">' + DR.esc(it.etq) + '</span>' +
      '<span class="pb-hb-p"><i style="width:' + Math.max(2, (it.valor || 0) / max * 100).toFixed(1) + '%;background:' + color + '"></i></span>' +
      '<span class="pb-hb-c">' + it.texto + '</span></div>';
  }).join('') + '</div>';
};

PBRES.DIMS = [
  { k: 'fundo', t: 'Fundo', f: function (f) { return f.reg.fundo; } },
  { k: 'lote', t: 'Lote', f: function (f) { return f.reg.lote || 'Sin lote'; } },
  { k: 'tipo_suelo', t: 'Tipo de suelo', f: function (f) { return f.reg.tipo_suelo; } },
  { k: 'condicion_suelo', t: 'Condición', f: function (f) { return f.reg.condicion_suelo; } },
  { k: 'tractor', t: 'Tractor', f: function (f) { return f.reg.tractor; } }
];
PBRES.dim = 'fundo';

/** Comparación por la dimensión elegida: una columna por tramo con la mediana de km/h de cada grupo (sin atípicas). */
PBRES.comparar = function (M) {
  var d = PBRES.DIMS.filter(function (x) { return x.k === PBRES.dim; })[0] || PBRES.DIMS[0];
  var chips = '<div class="pb-chips" role="tablist">' + PBRES.DIMS.map(function (x) {
    return '<button type="button" class="pb-chip' + (x.k === d.k ? ' activo' : '') + '" data-dim="' + x.k + '">' + DR.esc(x.t) + '</button>';
  }).join('') + '</div>';
  var cols = PBC.TRAMOS.map(function (t) {
    var g = {};
    M[t].ok.forEach(function (p) { var k = d.f(p.f) || 'Sin dato'; (g[k] = g[k] || []).push(p.kmh); });
    var items = Object.keys(g).map(function (k) {
      var med = PBC.mediana(g[k]);
      return { etq: k, valor: med, texto: '<b>' + PBRES.kmhTxt(med) + '</b> <small>(' + g[k].length + ')</small>' };
    }).sort(function (a, b) { return b.valor - a.valor; });
    return '<div class="pb-col"><h3 style="--c:' + PBRES.COLOR[t] + '">' + PBC.TXT[t] + '</h3>' +
      (items.length ? PBRES.hbarras(items, PBRES.COLOR[t]) : '<div class="vacio">Sin muestras medidas.</div>') + '</div>';
  }).join('');
  var nGrupos = {};
  PBC.TRAMOS.forEach(function (t) { M[t].ok.forEach(function (p) { nGrupos[d.f(p.f) || 'Sin dato'] = 1; }); });
  var aviso = Object.keys(nGrupos).length === 1 && nGrupos['Sin dato']
    ? '<p class="ayuda-campo pb-aviso-dim">Las muestras medidas no tienen «' + DR.esc(d.t.toLowerCase()) + '» anotado: aún no se puede comparar.</p>' : '';
  return '<section class="panel entra" id="pbComparar"><h2>Comparar velocidad por</h2>' + chips +
    '<div class="sub">Mediana de km/h de cada grupo; entre paréntesis, cuántas muestras medidas tiene. Cada tramo tiene su propia escala.</div>' +
    aviso + '<div class="pb-cols">' + cols + '</div></section>';
};

PBRES.dibujar = function (c, D) {
  if (!c) return;
  if (!D.registros.length) {
    c.innerHTML = '<div class="panel entra"><div class="vacio">No hay registros de portabin para este filtro.</div></div>';
    DR.entrarPaneles('#' + (c.id || 'pbResCuerpo'));
    return;
  }
  var A = PBRES.analizar(D), M = PBRES.muestras(A);
  var pallets = PBC.prom(A.filas.map(function (f) { return f.pallets; }));
  var estados = D.registros.map(function (r) { return PBC.estadoRegistro(A.recsPorReg[r.id]); });
  var nCompletos = estados.filter(function (e) { return e === 'COMPLETO'; }).length;
  var nPendReg = estados.filter(function (e) { return e === 'PENDIENTE'; }).length;
  var nExcel = D.registros.filter(function (r) { return r.origen === 'EXCEL'; }).length, nApp = D.registros.length - nExcel;

  // Cobertura: de cada tramo, cuántos tienen metros y tiempo, solo tiempo o nada.
  var cob = {}, totTramos = 0, totMedidos = 0;
  PBC.TRAMOS.forEach(function (t) {
    var o = { med: 0, soloT: 0, soloM: 0, nada: 0, medApp: 0, app: 0 };
    A.filas.forEach(function (f) {
      var x = f.tr[t], app = f.reg.origen !== 'EXCEL';
      if (app) o.app++;
      if (x.kmh !== null) { o.med++; if (app) o.medApp++; }
      else if (x.s !== null && x.s > 0) o.soloT++;
      else if (x.m !== null) o.soloM++;
      else o.nada++;
    });
    cob[t] = o; totTramos += A.filas.length; totMedidos += o.med;
  });
  var nAtip = PBC.TRAMOS.reduce(function (s, t) { return s + M[t].atipicas.length; }, 0);

  var h = '<div class="kpis entra">' +
    UI.kpi('Registros', DR.num(D.registros.length), nCompletos + ' completos · ' + nPendReg + ' por medir<br>' + nExcel + ' del Excel · ' + nApp + ' de la app', '#C98A2E') +
    UI.kpi('Tramos medidos', DR.num(totMedidos) + ' <small>de ' + DR.num(totTramos) + '</small>', 'con metros y tiempo (' + A.filas.length + ' recorridos × 3 tramos)', totMedidos < totTramos ? '#EF7C3B' : '#76B729') +
    UI.kpi('Pallets por recorrido', pallets === null ? '—' : DR.num(pallets, 1), 'promedio de pallets cargados', '#76B729') +
    UI.kpi('Muestras a revisar', DR.num(nAtip), nAtip ? 'velocidad fuera de lo normal: no entran en el cálculo' : 'ninguna fuera de lo normal', nAtip ? '#E5484D' : '#0097CE') +
    '</div>';

  // ¿Qué está medido?
  var n = A.filas.length || 1;
  h += '<section class="panel entra"><h2>¿Qué está medido?</h2><div class="sub">Solo los tramos con metros <b>y</b> tiempo dan km/h. Los que tienen solo tiempo esperan que el auxiliar mida la distancia.</div>' +
    PBC.TRAMOS.map(function (t) {
      var o = cob[t], seg = function (v, cls) { return v ? '<i class="' + cls + '" style="width:' + (v / n * 100).toFixed(1) + '%">' + v + '</i>' : ''; };
      return '<div class="pb-cob"><div class="pb-cob-n"><b>' + PBC.TXT[t] + '</b><small>' + o.med + ' de ' + A.filas.length + ' medidos' +
        (o.app ? ' · app: ' + o.medApp + ' de ' + o.app : '') + '</small></div>' +
        '<div class="pb-cob-b">' + seg(o.med, 'med') + seg(o.soloT, 'solo-t') + seg(o.soloM, 'solo-m') + seg(o.nada, 'nada') + '</div></div>';
    }).join('') +
    '<div class="pb-leyenda"><span><i class="med"></i>Metros y tiempo</span><span><i class="solo-t"></i>Solo tiempo (falta medir)</span>' +
    (PBC.TRAMOS.some(function (t) { return cob[t].soloM; }) ? '<span><i class="solo-m"></i>Solo metros</span>' : '') +
    (PBC.TRAMOS.some(function (t) { return cob[t].nada; }) ? '<span><i class="nada"></i>Sin datos</span>' : '') + '</div></section>';

  // Velocidad por tramo: cada punto es una muestra.
  h += '<section class="panel entra"><h2>Velocidad por tramo</h2><div class="sub">Abajo, la velocidad en km/h; hacia arriba, cuántas muestras tienen esa velocidad. ' +
    'Cada punto es un tramo medido (metros ÷ segundos × 3.6) y la línea punteada es la mediana. Toca un punto para abrir su registro.</div>' +
    PBC.TRAMOS.map(function (t) {
      var x = M[t];
      if (!x.todas.length) return '<div class="pb-tr"><div class="pb-tr-cab"><b style="--c:' + PBRES.COLOR[t] + '">' + PBC.TXT[t] + '</b></div><div class="vacio">Aún no hay tramos medidos.</div></div>';
      return '<div class="pb-tr"><div class="pb-tr-cab"><b style="--c:' + PBRES.COLOR[t] + '">' + PBC.TXT[t] + '</b>' +
        '<span class="pb-tr-med">' + PBRES.kmhTxt(x.med) + ' <small>km/h mediana</small></span></div>' +
        '<div class="pb-tr-sub">' + x.ok.length + ' muestra' + (x.ok.length === 1 ? '' : 's') + (x.nApp ? ' (' + x.nApp + ' de la app)' : '') +
        ' · promedio ' + PBRES.kmhTxt(x.prom) + ' km/h · ' + PBC.mmss(x.seg) + ' y ' + DR.num(x.m, 1) + ' m en promedio' +
        (x.atipicas.length ? ' · <b class="pb-rojo">' + x.atipicas.length + ' atípica' + (x.atipicas.length === 1 ? '' : 's') + '</b>' : '') + '</div>' +
        PBRES.puntos(M, t) + '</div>';
    }).join('') +
    '<div class="pb-leyenda"><span><i class="pt-excel"></i>Excel histórico</span><span><i class="pt-app"></i>Registrado en la app</span><span><i class="pt-atip"></i>Atípico (revisar)</span><span><i class="pt-med"></i>Mediana</span></div></section>';

  // Muestras a revisar.
  if (nAtip) {
    var at = [];
    PBC.TRAMOS.forEach(function (t) { M[t].atipicas.forEach(function (p) { at.push(p); }); });
    h += '<section class="panel entra pb-revisar"><h2>Muestras a revisar</h2><div class="sub">Su velocidad se aleja mucho del resto: puede ser un error de metros o de tiempo. No entran en la mediana ni en el promedio.</div>' +
      at.map(function (p) {
        return '<a class="pb-rev" href="#registro/' + DR.esc(p.f.reg.id) + '"><span><b>' + DR.esc(p.f.reg.codigo || '') + '</b> · ' + DR.esc(PBC.TXT[p.t]) + ' del recorrido ' + p.f.rec.numero +
          '<small>' + DR.esc([p.f.reg.fundo, p.f.reg.lote].filter(Boolean).join(' · ')) + ' · ' + DR.num(p.m, 1) + ' m en ' + PBC.mmss(p.s) + '</small></span>' +
          '<b class="pb-rojo">' + DR.num(p.kmh, 1) + ' km/h</b></a>';
      }).join('') + '</section>';
  }

  h += PBRES.comparar(M);

  // Lista de registros (plegada).
  var pillEstado = function (e) {
    var cls = e === 'COMPLETO' ? 'verde' : (e === 'PENDIENTE' ? 'naranja' : 'gris');
    return '<span class="pill ' + cls + '">' + DR.esc(PBC.ESTADO_TXT[e]) + '</span>';
  };
  var medidosDe = function (r) {
    var recs = A.recsPorReg[r.id] || [], m = 0;
    recs.forEach(function (x) { PBC.TRAMOS.forEach(function (t) { if (PBC.tramo(x, t).kmh !== null) m++; }); });
    return m + '/' + recs.length * 3;
  };
  var lista = D.registros.slice().reverse();
  h += '<details class="panel entra pb-lista-reg"><summary><b>Registros incluidos</b><small>' + lista.length + ' · toca para ver la lista</small></summary>' + UI.tabla([
    { t: 'Código', r: function (r) { return '<a href="#registro/' + DR.esc(r.id) + '">' + DR.esc(r.codigo || '—') + '</a>'; } },
    { t: 'Fecha', r: function (r) { return PBRES.fecha(r.fecha); } },
    { t: 'Fundo · lote', r: function (r) { return DR.esc([r.fundo, r.lote].filter(Boolean).join(' · ')); } },
    { t: 'Tramos medidos', num: true, r: medidosDe },
    { t: 'Estado', r: function (r) { return pillEstado(PBC.estadoRegistro(A.recsPorReg[r.id])); } },
    { t: 'Suelo', r: function (r) { return DR.esc([r.tipo_suelo, r.condicion_suelo].filter(Boolean).join(' · ')); } },
    { t: 'Origen', r: function (r) { return r.origen === 'EXCEL' ? 'Excel' : 'App'; } }
  ], lista) + '</details>';

  c.innerHTML = h;
  PBRES.enlazarComparar(M);
  DR.entrarPaneles('#' + (c.id || 'pbResCuerpo'));
};

/** Botones de «Comparar por»: redibujan solo ese panel. */
PBRES.enlazarComparar = function (M) {
  DR.$$('#pbComparar [data-dim]').forEach(function (b) {
    b.onclick = function () {
      PBRES.dim = b.getAttribute('data-dim');
      var viejo = DR.$('#pbComparar'), tmp = document.createElement('div');
      tmp.innerHTML = PBRES.comparar(M);
      var nuevo = tmp.firstChild;
      nuevo.style.opacity = 1; nuevo.style.transform = 'none';
      viejo.parentNode.replaceChild(nuevo, viejo);
      PBRES.enlazarComparar(M);
    };
  });
};
