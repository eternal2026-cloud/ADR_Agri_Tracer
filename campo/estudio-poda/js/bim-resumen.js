/* ============================================================================
 * bim-resumen.js — RESUMEN DEL DIAGRAMA BIMANUAL (objeto BIMRES)
 * Por herramienta y POR MANO (0083): cada mano tiene su propia lista de acciones;
 * el diagrama pone la izquierda y la derecha lado a lado, cada una con su número.
 * Solo cuentan las muestras no descartadas; si una acción se midió dos veces en la
 * misma muestra, vale la última (igual que el índice único de poda_bim_tiempos).
 * Lo medido antes de 0083 (pasos con las dos manos) quedó enlazado a la acción del
 * mismo texto; si no, se agrupa por paso y mano.
 *  a) Por muestra: T̄(a) = Σ t(m,a) / n(a) (con mín, máx y DE); total por mano = Σ T̄;
 *     ciclo promedio = el total de la mano más larga.
 *  b) General: S(s,a) = suma de las muestras de cada toma; Ḡ(a) = Σ S / N_tomas
 *     (segundos por toma); frecuencia por toma F = Σ k / N_tomas.
 *  Tabla RESUMEN como el formato: conteo O/T/D/S por mano y total, con segundos y %.
 * Datos: D = { muestras, bimt, evals } (TOP.cargarDatos / datos.js).
 * ==========================================================================*/
var BIMRES = { herr: '', modo: 'muestra' };

BIMRES.s3 = function (v) { return v === null || v === undefined || isNaN(v) ? '—' : Number(v).toFixed(3); };
BIMRES.pct = function (v) { return v === null || v === undefined || isNaN(v) ? '—' : Number(v).toFixed(1) + '%'; };

/** Clave de una acción medida: la acción del catálogo por mano o, si no tiene, el paso viejo + la mano. */
BIMRES.clave = function (t) { return t.accion_id ? 'a' + t.accion_id : 'p' + t.paso_id + t.mano; };

/** Última medición de cada (muestra, acción). */
BIMRES.dedup = function (tiempos) {
  var m = {}, orden = [];
  (tiempos || []).forEach(function (t) {
    var k = t.muestra_id + '|' + BIMRES.clave(t);
    if (!m[k]) orden.push(k);
    m[k] = t;
  });
  return orden.map(function (k) { return m[k]; });
};

/** Herramientas presentes en las muestras, en el orden de TOP.HERRAMIENTAS. */
BIMRES.herramientas = function (muestras, conDescartadas) {
  var hay = {};
  (muestras || []).forEach(function (m) { if (conDescartadas || !m.descartada) hay[m.herramienta] = true; });
  return TOP.HERRAMIENTAS.map(function (h) { return h.k; }).filter(function (k) { return hay[k]; })
    .concat(Object.keys(hay).filter(function (k) { return !TOP.HERRAMIENTAS.some(function (h) { return h.k === k; }); }));
};

/** Texto de un tiempo: la copia guardada al medir, si no el catálogo. */
BIMRES.desc = function (t) {
  if (t.descripcion) return t.descripcion;
  var a = t.accion_id && TOP.accion ? TOP.accion(t.accion_id) : null;
  if (a) return a.descripcion;
  var p = t.paso_id ? TOP.paso(t.paso_id) : null;
  return p ? (t.mano === 'I' ? p.desc_izq : p.desc_der) : '';
};

/**
 * calcular(muestras, tiempos, evals, herramienta?, lista?)
 * Sin herramienta: { herramientas, porHerramienta: { K: resultado }, nMuestras, nDescartadas }.
 * Con herramienta: { herramienta, manos: { I: [acción], D: [acción] }, nFilas, val, porMuestra, general, resumenTipos,
 *   muestras, tomas, nMuestras, nTomas, nTiempos, nAcciones, nConTiempo }.
 * Si hay una sola evaluación y se pasa `lista` (poda_bim_lista), incluye también los pasos de su Lista del día
 * que aún llevan 0 tiempos medidos, para que el auxiliar vea el avance completo sin alterar los promedios.
 */
BIMRES.calcular = function (muestras, tiempos, evals, herramienta, lista) {
  muestras = muestras || []; tiempos = tiempos || [];
  if (typeof herramienta !== 'string' || !herramienta) {
    var hs = BIMRES.herramientas(muestras), por = {};
    hs.forEach(function (h) { por[h] = BIMRES.calcular(muestras, tiempos, evals, h, lista); });
    return { herramientas: hs, porHerramienta: por, nMuestras: muestras.filter(function (m) { return !m.descartada; }).length,
      nDescartadas: muestras.filter(function (m) { return m.descartada; }).length };
  }
  var ms = muestras.filter(function (m) { return !m.descartada && m.herramienta === herramienta; })
    .sort(function (a, b) { return a.evaluacion_id < b.evaluacion_id ? -1 : (a.evaluacion_id > b.evaluacion_id ? 1 : (a.sesion - b.sesion) || (a.numero - b.numero)); });
  var porId = {};
  ms.forEach(function (m) { porId[m.id] = m; });
  var ts = BIMRES.dedup(tiempos.filter(function (t) { return porId[t.muestra_id]; }));

  // Acciones de cada mano: si es una sola evaluación con Lista del día, se siembra primero ese orden (incluye n = 0).
  var info = {}, n0 = 0, fam = TOP.familia(herramienta);
  if (evals && evals.length === 1 && evals[0] && Array.isArray(lista) && lista.length) {
    lista.filter(function (f) { return f.evaluacion_id === evals[0].id && f.familia === fam && (f.mano === 'I' || f.mano === 'D'); })
      .sort(function (a, b) { return a.orden - b.orden; })
      .forEach(function (f) {
        var acc = TOP.accion ? TOP.accion(f.accion_id) : null, k = 'a' + f.accion_id;
        if (!info[k]) info[k] = { k: k, accion_id: f.accion_id, mano: f.mano, desc: acc ? acc.descripcion : ('Acción ' + f.accion_id),
          tipo: (acc && acc.tipo) || 'O', ordenLista: f.orden, ordenes: [], primera: n0++ };
      });
  }
  // Las medidas completan o actualizan el texto y tipo con la copia guardada al medir (vale la última).
  ts.forEach(function (t) {
    var k = BIMRES.clave(t), a = info[k];
    if (!a) a = info[k] = { k: k, accion_id: t.accion_id || null, mano: t.mano, desc: '', tipo: '', ordenLista: null, ordenes: [], primera: n0++ };
    a.desc = BIMRES.desc(t) || a.desc;
    if (t.tipo) a.tipo = t.tipo;
    if (t.orden) a.ordenes.push(t.orden);
  });
  // Orden de cada mano: primero la Lista del día (si aplica); luego el puesto promedio en que se midió.
  var manos = { I: [], D: [] };
  Object.keys(info).forEach(function (k) { var a = info[k]; a.ordenProm = a.ordenes.length ? TOP.prom(a.ordenes) : 999; manos[a.mano].push(a); });
  ['I', 'D'].forEach(function (h) {
    manos[h].sort(function (a, b) {
      var la = a.ordenLista !== null && a.ordenLista !== undefined, lb = b.ordenLista !== null && b.ordenLista !== undefined;
      if (la && lb) return a.ordenLista - b.ordenLista;
      if (la !== lb) return la ? -1 : 1;
      return a.ordenProm - b.ordenProm || a.primera - b.primera;
    });
    manos[h].forEach(function (a, i) { a.n = i + 1; });
  });

  // val[acción][muestra] = segundos
  var val = {};
  ts.forEach(function (t) { var k = BIMRES.clave(t); (val[k] = val[k] || {})[t.muestra_id] = t.ms / 1000; });
  var valores = function (k) { var o = val[k] || {}; return Object.keys(o).map(function (x) { return o[x]; }); };

  /* ---- a) por muestra */
  var totM = { I: 0, D: 0 };
  ['I', 'D'].forEach(function (h) { manos[h].forEach(function (a) { a.M = TOP.estadistica(valores(a.k)); if (a.M.n) totM[h] += a.M.prom; }); });
  var sumas = ms.map(function (m) {
    var s = { m: m, I: 0, D: 0, n: 0, nI: 0, nD: 0, unica: null };
    ['I', 'D'].forEach(function (h) {
      manos[h].forEach(function (a) {
        var x = (val[a.k] || {})[m.id];
        if (x !== undefined) { s[h] += x; s.n++; s['n' + h]++; if (s.n === 1) s.unica = { mano: h, n: a.n, desc: a.desc, seg: x }; else s.unica = null; }
      });
    });
    s.ciclo = Math.max(s.I, s.D);
    return s;
  });
  var nM = ms.length;
  var porMuestra = {
    total: totM,
    ciclo: { I: { n: nM, prom: nM ? totM.I : null }, D: { n: nM, prom: nM ? totM.D : null }, T: { n: nM, prom: nM ? Math.max(totM.I, totM.D) : null } },
    muestras: sumas
  };
  porMuestra.tipos = BIMRES.tipos(manos, function (a) { return a.M.n ? a.M.prom : 0; });

  /* ---- b) general: por toma de datos (evaluación + sesión) */
  var tomas = [], tomaDe = {};
  ms.forEach(function (m) {
    var k = m.evaluacion_id + '|' + (m.sesion || 1);
    if (!tomaDe[k]) { tomaDe[k] = { k: k, evaluacion_id: m.evaluacion_id, sesion: m.sesion || 1, muestras: [] }; tomas.push(tomaDe[k]); }
    tomaDe[k].muestras.push(m);
  });
  var N = tomas.length, totG = { I: 0, D: 0 };
  ['I', 'D'].forEach(function (h) {
    manos[h].forEach(function (a) {
      var kTot = 0;
      a.S = {};
      tomas.forEach(function (tm) {
        var s = 0, hay = 0;
        tm.muestras.forEach(function (m) { var x = (val[a.k] || {})[m.id]; if (x !== undefined) { s += x; hay++; } });
        if (hay) a.S[tm.k] = s;
        kTot += hay;
      });
      var l = Object.keys(a.S).map(function (k) { return a.S[k]; });
      a.G = l.length && N ? l.reduce(function (x, y) { return x + y; }, 0) / N : null;
      a.F = N ? kTot / N : null;
      if (a.G !== null) totG[h] += a.G;
    });
  });
  var general = { total: totG, nTomas: N, muestrasPorToma: N ? ms.length / N : null };
  general.tipos = BIMRES.tipos(manos, function (a) { return a.G === null ? 0 : a.G; });

  var nAcciones = manos.I.length + manos.D.length;
  var nConTiempo = manos.I.concat(manos.D).filter(function (a) { return a.M && a.M.n > 0; }).length;
  return { herramienta: herramienta, manos: manos, nFilas: Math.max(manos.I.length, manos.D.length), val: val, muestras: ms, tomas: tomas,
    nMuestras: ms.length, nCompletas: ms.length, nTomas: N, nTiempos: ts.length, nAcciones: nAcciones, nConTiempo: nConTiempo,
    porMuestra: porMuestra, general: general, resumenTipos: porMuestra.tipos };
};

/** Conteo y segundos por tipo (O/T/D/S) de cada mano. seg(acción) → segundos. */
BIMRES.tipos = function (manos, seg) {
  var tot = { nI: 0, nD: 0, segI: 0, segD: 0 };
  var filas = TOP.ORDEN_TIPOS.map(function (k) {
    var f = { k: k, t: TOP.TIPOS[k].t, s: TOP.TIPOS[k].s, nI: 0, nD: 0, segI: 0, segD: 0 };
    manos.I.forEach(function (a) { if (a.tipo === k) { f.nI++; f.segI += seg(a); } });
    manos.D.forEach(function (a) { if (a.tipo === k) { f.nD++; f.segD += seg(a); } });
    tot.nI += f.nI; tot.nD += f.nD; tot.segI += f.segI; tot.segD += f.segD;
    return f;
  });
  filas.forEach(function (f) {
    f.n = f.nI + f.nD; f.seg = f.segI + f.segD;
    f.pctI = tot.segI ? f.segI / tot.segI * 100 : null;
    f.pctD = tot.segD ? f.segD / tot.segD * 100 : null;
    f.pct = tot.segI + tot.segD ? f.seg / (tot.segI + tot.segD) * 100 : null;
  });
  tot.n = tot.nI + tot.nD; tot.seg = tot.segI + tot.segD;
  return { filas: filas, total: tot };
};

/* ------------------------------------------------ pantalla */
BIMRES.datos = function (D) {
  D = D || {};
  return { muestras: D.muestras || D.bimMuestras || [], bimt: D.bimt || D.bimTiempos || [], evals: D.evals || D.evaluaciones || [],
    lista: D.lista || D.bimLista || [] };
};

BIMRES.pintar = function (cont, D) {
  if (!cont) return;
  var X = BIMRES.datos(D), hs = BIMRES.herramientas(X.muestras, true);
  if (X.evals.length === 1 && X.evals[0] && X.lista.length) {
    ((X.evals[0].herramientas) || []).forEach(function (hk) {
      var fam = TOP.familia(hk);
      if (hs.indexOf(hk) < 0 && X.lista.some(function (f) { return f.evaluacion_id === X.evals[0].id && f.familia === fam; })) hs.push(hk);
    });
  }
  // Dentro de un panel ajeno (Resumen general: título y botones Excel ya puestos): sin panel propio.
  var dentro = !!(cont.closest && cont.closest('section.panel'));
  var abre = function (cls, tit) { return dentro ? '<div class="' + cls + '">' + (tit ? '<div class="top-sub-tit">' + tit + '</div>' : '') : '<section class="panel entra ' + cls + '">' + (tit ? '<h2>' + tit + '</h2>' : ''); };
  var cierra = dentro ? '</div>' : '</section>';
  if (!hs.length) {
    cont.innerHTML = abre('bim-res', dentro ? '' : 'Diagrama bimanual') + '<div class="vacio">Aún no hay muestras bimanuales' + (X.evals.length > 1 ? ' con estos filtros' : '') + '.</div>' + cierra;
    DR.entrarPaneles('#' + (cont.id || 'contenido'));
    return;
  }
  if (hs.indexOf(BIMRES.herr) < 0) BIMRES.herr = hs[0];
  var R = BIMRES.calcular(X.muestras, X.bimt, X.evals, BIMRES.herr, X.lista), gen = BIMRES.modo === 'general';
  var desc = X.muestras.filter(function (m) { return m.descartada && m.herramienta === BIMRES.herr; });
  var h = abre('bim-res', dentro ? '' : 'Diagrama bimanual') + '<div class="sub">' +
      (gen ? 'General: segundos por toma de datos (Σ de las muestras de cada toma ÷ n.° de tomas).' :
        'Por muestra: cada paso promedia únicamente los tiempos en que fue medido (los pasos no incluidos en un registro no quedan vacíos ni en cero). El total por mano suma el promedio T̄ de sus pasos.') +
      ' Solo cuentan los registros no descartados.</div>' +
    (hs.length > 1 ? '<div class="opciones bim-res-herr">' + hs.map(function (k) {
      return '<button type="button" class="opcion' + (k === BIMRES.herr ? ' activa' : '') + '" data-resherr="' + DR.esc(k) + '">' + DR.esc(TOP.herrTxt(k)) + '</button>';
    }).join('') + '</div>' : '<div class="bim-herr-uno">' + TOP.icoHerr(BIMRES.herr) + '<b>' + DR.esc(TOP.herrTxt(BIMRES.herr)) + '</b></div>') +
    '<div class="opciones bim-res-modo">' + [['muestra', 'Por muestra'], ['general', 'General']].map(function (o) {
      return '<button type="button" class="opcion' + (BIMRES.modo === o[0] ? ' activa' : '') + '" data-resmodo="' + o[0] + '">' + o[1] + '</button>';
    }).join('') + '</div>' +
    '<div class="kpis">' +
      UI.kpi('Tiempos medidos', R.nTiempos, R.nAcciones ? R.nConTiempo + ' de ' + R.nAcciones + ' pasos con tiempos' : 'sin pasos', '#76B729') +
      UI.kpi('Registros', R.nMuestras, (desc.length ? desc.length + ' descartados' : 'válidos') + (R.nTomas ? ' · ' + R.nTomas + (R.nTomas === 1 ? ' toma' : ' tomas') : ''), '#0097CE') +
      (gen ? UI.kpi('Seg. por toma', BIMRES.s3(Math.max(R.general.total.I, R.general.total.D)) + '<small>s</small>', 'Izq ' + BIMRES.s3(R.general.total.I) + ' · Der ' + BIMRES.s3(R.general.total.D), '#EF7C3B') :
        UI.kpi('Ciclo promedio', R.porMuestra.ciclo.T.n ? BIMRES.s3(R.porMuestra.ciclo.T.prom) + '<small>s</small>' : '—',
          R.porMuestra.ciclo.T.n ? 'Σ T̄ mano más larga · Izq ' + BIMRES.s3(R.porMuestra.ciclo.I.prom) + ' · Der ' + BIMRES.s3(R.porMuestra.ciclo.D.prom) : 'Sin tiempos', '#EF7C3B')) +
    '</div>' +
    BIMRES.tablaDiagrama(R, gen) + BIMRES.tablaTipos(gen ? R.general.tipos : R.porMuestra.tipos) +
    (dentro ? '' : '<div class="acciones" style="margin-top:12px"><button type="button" class="btn sec chico" data-bimxl="muestra">Excel · Por muestra</button>' +
      '<button type="button" class="btn sec chico" data-bimxl="general">Excel · General</button></div>') + cierra;

  // Lista de muestras / registros (tocar uno abre su detalle exacto).
  var todas = X.muestras.filter(function (m) { return m.herramienta === BIMRES.herr; }).sort(function (a, b) { return (a.sesion - b.sesion) || (a.numero - b.numero); });
  var sum = {};
  R.porMuestra.muestras.forEach(function (s) { sum[s.m.id] = s; });
  var codigo = function (id) { var e = X.evals.filter(function (x) { return x.id === id; })[0]; return e ? e.codigo : ''; };
  var resumenMuestra = function (s) {
    if (!s || !s.n) return '';
    if (s.unica) return (s.unica.mano === 'I' ? 'Izq' : 'Der') + ' P' + s.unica.n + ' · ' + BIMRES.s3(s.unica.seg) + ' s';
    if (s.nI && !s.nD) return 'Izq ' + BIMRES.s3(s.I) + ' s (' + s.nI + ' p.)';
    if (s.nD && !s.nI) return 'Der ' + BIMRES.s3(s.D) + ' s (' + s.nD + ' p.)';
    return 'Izq ' + BIMRES.s3(s.I) + ' · Der ' + BIMRES.s3(s.D) + ' s';
  };
  var subMuestra = function (m, s) {
    var base = (m.descartada ? 'Descartada' : 'Válida');
    if (s && s.unica) base += ' · 1 paso (' + DR.recortar(s.unica.desc, 34) + ')';
    else if (s && s.n) base += ' · ' + s.n + ' pasos medidos';
    if (m.nota && (!s || !s.unica || m.nota !== 'Por paso')) base += ' · ' + m.nota;
    return DR.esc(base);
  };
  h += abre('bim-res-muestras', 'Registros guardados (' + todas.length + ')') + '<div class="sub">Con ' + DR.esc(TOP.herrTxt(BIMRES.herr)) + ' · cada registro guarda solo los pasos cronometrados en él (toca uno para ver su detalle)</div>' +
    '<div class="bim-muestras">' + todas.map(function (m) {
      var s = sum[m.id];
      return '<div class="bim-muestra' + (m.descartada ? ' descartada' : '') + '"><button type="button" class="bim-muestra-btn" data-vermuestra="' + m.id + '">' +
        '<b>' + (X.evals.length > 1 ? DR.esc(codigo(m.evaluacion_id)) + ' · ' : '') + 'Toma ' + (m.sesion || 1) + ' · M' + m.numero + '</b>' +
        '<small>' + subMuestra(m, s) + '</small>' +
        '<span>' + DR.esc(resumenMuestra(s)) + '</span></button>' +
        (D && D.edita ? '<button type="button" class="btn mini sec" data-corrmuestra="' + m.id + '">Corregir</button>' +
          '<button type="button" class="btn mini sec" data-descmuestra="' + m.id + '">' + (m.descartada ? 'Restaurar' : 'Descartar') + '</button>' : '') + '</div>';
    }).join('') + '</div>' + cierra;
  cont.innerHTML = h;
  DR.entrarPaneles('#' + (cont.id || 'contenido'));

  DR.$$('[data-resherr]', cont).forEach(function (b) { b.onclick = function () { BIMRES.herr = b.getAttribute('data-resherr'); BIMRES.pintar(cont, D); }; });
  DR.$$('[data-resmodo]', cont).forEach(function (b) { b.onclick = function () { BIMRES.modo = b.getAttribute('data-resmodo'); BIMRES.pintar(cont, D); }; });
  DR.$$('[data-bimxl]', cont).forEach(function (b) {
    b.onclick = function () {
      b.classList.add('cargando');
      BIMREP.descargar(b.getAttribute('data-bimxl'), D).then(function () { b.classList.remove('cargando'); })
        .catch(function (e) { b.classList.remove('cargando'); DR.toast(e.message, 'error'); });
    };
  });
  DR.$$('[data-vermuestra]', cont).forEach(function (b) {
    b.onclick = function () { BIMRES.verMuestra(X.muestras.filter(function (m) { return m.id === b.getAttribute('data-vermuestra'); })[0], X, D); };
  });
  DR.$$('[data-corrmuestra]', cont).forEach(function (b) {
    b.onclick = function () { if (window.BIM && EVAL.ev) BIM.corregirMuestra(b.getAttribute('data-corrmuestra')); };
  });
  DR.$$('[data-descmuestra]', cont).forEach(function (b) {
    b.onclick = function () {
      var m = X.muestras.filter(function (x) { return x.id === b.getAttribute('data-descmuestra'); })[0];
      if (!m || !window.BIM) return;
      b.classList.add('cargando');
      BIM.descartar(m.id, !m.descartada, function () { if (D.alCambiar) D.alCambiar(); else BIMRES.pintar(cont, D); });
    };
  });
};

/** Celda de tiempo de una acción (o vacía si esa mano no tiene acción en la fila). */
BIMRES.celdaT = function (a, gen) {
  if (!a) return '<td class="num"></td>';
  var e = a.M;
  if (gen) {
    if (!e || !e.n) return '<td class="num"><small>0 tiempos</small></td>';
    return '<td class="num"><b>' + BIMRES.s3(a.G) + '</b><small>' + e.n + (e.n === 1 ? ' tiempo' : ' tiempos') + ' · ' + BIMRES.s3(a.F).replace(/0+$/, '').replace(/\.$/, '') + '/toma</small></td>';
  }
  if (!e || !e.n) return '<td class="num"><small>0 tiempos</small></td>';
  return '<td class="num"><b>' + BIMRES.s3(e.prom) + '</b><small>' + e.n + (e.n === 1 ? ' tiempo' : ' tiempos') + (e.n > 1 ? ' · ' + BIMRES.s3(e.min) + '–' + BIMRES.s3(e.max) + ' · DE ' + BIMRES.s3(e.de) : '') + '</small></td>';
};

/** Diagrama: cada mano con su lista y su numeración, lado a lado. */
BIMRES.tablaDiagrama = function (R, gen) {
  var sim = function (k) { return k ? (window.BIM ? BIM.sim(k) : DR.esc(k)) : ''; }, filas = '';
  for (var i = 0; i < R.nFilas; i++) {
    var a = R.manos.I[i], b = R.manos.D[i];
    filas += '<tr><td>' + (a ? a.n : '') + '</td><td class="bim-desc">' + (a ? DR.esc(a.desc) : '') + '</td>' + BIMRES.celdaT(a, gen) +
      '<td class="bim-c">' + sim(a && a.tipo) + '</td><td class="bim-c">' + sim(b && b.tipo) + '</td>' + BIMRES.celdaT(b, gen) +
      '<td class="bim-desc">' + (b ? DR.esc(b.desc) : '') + '</td><td>' + (b ? b.n : '') + '</td></tr>';
  }
  var tot = gen ? R.general.total : R.porMuestra.total;
  return '<div class="tabla-cont bim-tabla"><table><thead><tr><th>N°</th><th>Mano izquierda</th><th class="num">' + (gen ? 'Seg/toma' : 'T̄') + ' izq</th><th>Izq</th><th>Der</th>' +
    '<th class="num">' + (gen ? 'Seg/toma' : 'T̄') + ' der</th><th>Mano derecha</th><th>N°</th></tr></thead><tbody>' + filas +
    '<tr class="fila-total"><td></td><td>Total</td><td class="num">' + BIMRES.s3(tot.I) + '</td><td></td><td></td><td class="num">' + BIMRES.s3(tot.D) + '</td><td>Total</td><td></td></tr>' +
    '</tbody></table></div>';
};

BIMRES.tablaTipos = function (T) {
  var sim = function (k) { return window.BIM ? BIM.sim(k) : DR.esc(k); };
  return '<div class="top-sub-tit">Resumen por tipo</div><div class="tabla-cont bim-tabla"><table><thead><tr><th>Tipo</th><th class="num">N.° izq</th><th class="num">N.° der</th><th class="num">Total</th>' +
    '<th class="num">Seg izq</th><th class="num">Seg der</th><th class="num">% izq</th><th class="num">% der</th><th class="num">% total</th></tr></thead><tbody>' +
    T.filas.map(function (f) {
      return '<tr><td>' + sim(f.k) + ' ' + DR.esc(f.t) + '</td><td class="num">' + f.nI + '</td><td class="num">' + f.nD + '</td><td class="num">' + f.n + '</td>' +
        '<td class="num">' + BIMRES.s3(f.segI) + '</td><td class="num">' + BIMRES.s3(f.segD) + '</td><td class="num">' + BIMRES.pct(f.pctI) + '</td>' +
        '<td class="num">' + BIMRES.pct(f.pctD) + '</td><td class="num">' + BIMRES.pct(f.pct) + '</td></tr>';
    }).join('') +
    '<tr class="fila-total"><td>Total</td><td class="num">' + T.total.nI + '</td><td class="num">' + T.total.nD + '</td><td class="num">' + T.total.n + '</td>' +
      '<td class="num">' + BIMRES.s3(T.total.segI) + '</td><td class="num">' + BIMRES.s3(T.total.segD) + '</td><td class="num">' + (T.total.segI ? '100.0%' : '—') + '</td>' +
      '<td class="num">' + (T.total.segD ? '100.0%' : '—') + '</td><td class="num">' + (T.total.seg ? '100.0%' : '—') + '</td></tr></tbody></table></div>';
};

/** Diagrama de una sola muestra (hoja emergente). */
BIMRES.verMuestra = function (m, X, D) {
  if (!m) return;
  var sim = function (k) { return k ? (window.BIM ? BIM.sim(k) : DR.esc(k)) : ''; };
  var propios = X.bimt.filter(function (t) { return t.muestra_id === m.id; });
  var R = BIMRES.calcular([{ id: m.id, evaluacion_id: m.evaluacion_id, sesion: m.sesion, numero: m.numero, herramienta: m.herramienta, estado: m.estado, descartada: false }],
    propios, X.evals, m.herramienta);
  var interr = propios.some(function (t) { return t.interrumpido; }), filas = '';
  for (var i = 0; i < R.nFilas; i++) {
    var a = R.manos.I[i], b = R.manos.D[i];
    filas += '<tr><td>' + (a ? a.n : '') + '</td><td class="bim-desc">' + (a ? DR.esc(a.desc) : '') + '</td><td class="num">' + (a && a.M.n ? BIMRES.s3(a.M.prom) : '') + '</td>' +
      '<td class="bim-c">' + sim(a && a.tipo) + '</td><td class="bim-c">' + sim(b && b.tipo) + '</td>' +
      '<td class="num">' + (b && b.M.n ? BIMRES.s3(b.M.prom) : '') + '</td><td class="bim-desc">' + (b ? DR.esc(b.desc) : '') + '</td><td>' + (b ? b.n : '') + '</td></tr>';
  }
  UI.abrirHoja('<h2>Toma ' + (m.sesion || 1) + ' · Muestra ' + m.numero + '</h2><div class="sub">' + DR.esc(TOP.herrTxt(m.herramienta)) + ' · ' +
      (m.descartada ? 'Descartada' : 'Válida') + ' · ' + R.nTiempos + (R.nTiempos === 1 ? ' paso guardado' : ' pasos guardados') +
      (m.nota ? ' · ' + DR.esc(m.nota) : '') +
      (m.inicio ? ' · ' + TOP.horaSeg(m.inicio) + (m.fin ? ' → ' + TOP.horaSeg(m.fin) : '') : '') + '</div>' +
    '<div class="ayuda-campo" style="margin-top:6px">Solo se guardan los pasos cronometrados en este registro; los demás pasos de la lista no se guardan vacíos ni en cero.</div>' +
    (interr ? '<div class="aviso alerta" style="margin-top:10px">Algún tiempo se recuperó tras recargar la página (menos preciso).</div>' : '') +
    '<div class="tabla-cont bim-tabla" style="margin-top:12px"><table><thead><tr><th>N°</th><th>Mano izquierda</th><th class="num">Izq [s]</th><th>Izq</th><th>Der</th><th class="num">Der [s]</th><th>Mano derecha</th><th>N°</th></tr></thead><tbody>' +
    filas +
    '<tr class="fila-total"><td></td><td>Total</td><td class="num">' + BIMRES.s3(R.porMuestra.total.I) + '</td><td></td><td></td><td class="num">' + BIMRES.s3(R.porMuestra.total.D) + '</td><td>Total</td><td></td></tr>' +
    '</tbody></table></div><div class="acciones">' +
    (D && D.edita && window.BIM && EVAL.ev && m.evaluacion_id === EVAL.ev.id ? '<button type="button" class="btn azul" onclick="BIM.corregirMuestra(\'' + m.id + '\')">Corregir tiempos</button>' : '') +
    '<button type="button" class="btn sec" onclick="UI.cerrarHoja()">Cerrar</button></div>');
};
