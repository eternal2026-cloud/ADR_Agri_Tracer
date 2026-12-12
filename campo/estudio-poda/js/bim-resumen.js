/* ============================================================================
 * bim-resumen.js — RESUMEN DEL DIAGRAMA BIMANUAL (objeto BIMRES)
 * Por herramienta. Solo cuentan las muestras no descartadas; si un paso se midió
 * dos veces en la misma muestra, vale la última (igual que la PK de poda_bim_tiempos).
 *  a) Por muestra: T̄(p,h) = Σ t(m,p,h) / n(p,h) (con mín, máx y DE); total por mano = Σ T̄;
 *     ciclo promedio = Σ T̄ de los pasos de ciclo (mayor de las dos manos): usa todas las muestras
 *     válidas aunque a alguna le falten pasos (el estudio está en evaluación).
 *  b) General: S(s,p,h) = suma de las muestras de cada toma; Ḡ(p,h) = Σ S / N_tomas
 *     (segundos por toma); frecuencia por toma F = Σ k / N_tomas.
 *  Tabla RESUMEN como el formato: conteo O/T/D/S por mano y total, con segundos y %.
 * Datos: D = { muestras, bimt, evals } (TOP.cargarDatos / datos.js).
 * ==========================================================================*/
var BIMRES = { herr: '', modo: 'muestra' };

BIMRES.s3 = function (v) { return v === null || v === undefined || isNaN(v) ? '—' : Number(v).toFixed(3); };
BIMRES.pct = function (v) { return v === null || v === undefined || isNaN(v) ? '—' : Number(v).toFixed(1) + '%'; };

/** Última medición de cada (muestra, paso, mano). */
BIMRES.dedup = function (tiempos) {
  var m = {}, orden = [];
  (tiempos || []).forEach(function (t) {
    var k = t.muestra_id + '|' + t.paso_id + '|' + t.mano;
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

/**
 * calcular(muestras, tiempos, evals, herramienta?)
 * Sin herramienta: { herramientas, porHerramienta: { K: resultado }, nMuestras, nDescartadas } (la herramienta sale de cada muestra).
 * Con herramienta: { herramienta, porMuestra, general, resumenTipos, pasos, muestras, tomas, nMuestras, nCompletas, nTomas }.
 */
BIMRES.calcular = function (muestras, tiempos, evals, herramienta) {
  muestras = muestras || []; tiempos = tiempos || [];
  if (typeof herramienta !== 'string' || !herramienta) {
    var hs = BIMRES.herramientas(muestras), por = {};
    hs.forEach(function (h) { por[h] = BIMRES.calcular(muestras, tiempos, evals, h); });
    return { herramientas: hs, porHerramienta: por, nMuestras: muestras.filter(function (m) { return !m.descartada; }).length,
      nDescartadas: muestras.filter(function (m) { return m.descartada; }).length };
  }
  var ms = muestras.filter(function (m) { return !m.descartada && m.herramienta === herramienta; })
    .sort(function (a, b) { return a.evaluacion_id < b.evaluacion_id ? -1 : (a.evaluacion_id > b.evaluacion_id ? 1 : (a.sesion - b.sesion) || (a.numero - b.numero)); });
  var porId = {};
  ms.forEach(function (m) { porId[m.id] = m; });
  var ts = BIMRES.dedup(tiempos.filter(function (t) { return porId[t.muestra_id]; }));

  // Pasos del diagrama: los medidos. Descripción y tipo: la copia guardada al medir (vale la última).
  var info = {};
  ts.forEach(function (t) {
    var p = info[t.paso_id];
    if (!p) {
      var cat = TOP.paso(t.paso_id);
      p = info[t.paso_id] = { id: t.paso_id, orden: cat ? cat.orden : (t.orden || 999), frecuencia: cat ? cat.frecuencia : 'CICLO', contexto: cat ? cat.contexto : '',
        desc: { I: cat ? cat.desc_izq : '', D: cat ? cat.desc_der : '' }, tipo: { I: cat ? cat.tipo_izq : '', D: cat ? cat.tipo_der : '' } };
    }
    if (t.tipo) p.tipo[t.mano] = t.tipo;
    if (t.descripcion) p.desc[t.mano] = t.descripcion;
  });
  var pasos = Object.keys(info).map(function (k) { return info[k]; }).sort(function (a, b) {
    return (a.frecuencia === 'OCASIONAL' ? 1 : 0) - (b.frecuencia === 'OCASIONAL' ? 1 : 0) || a.orden - b.orden || a.id - b.id;
  });
  pasos.forEach(function (p, i) { p.n = i + 1; });

  // val[paso][mano][muestra] = segundos
  var val = {};
  ts.forEach(function (t) {
    var v = val[t.paso_id] = val[t.paso_id] || { I: {}, D: {} };
    v[t.mano][t.muestra_id] = t.ms / 1000;
  });
  var valores = function (pid, h) { var o = (val[pid] || {})[h] || {}; return Object.keys(o).map(function (k) { return o[k]; }); };

  /* ---- a) por muestra */
  var filasM = pasos.map(function (p) { return { paso: p, I: TOP.estadistica(valores(p.id, 'I')), D: TOP.estadistica(valores(p.id, 'D')) }; });
  var totM = { I: 0, D: 0 };
  filasM.forEach(function (f) { if (f.I.n) totM.I += f.I.prom; if (f.D.n) totM.D += f.D.prom; });
  var deCiclo = {};
  pasos.forEach(function (p) { if (p.frecuencia !== 'OCASIONAL') deCiclo[p.id] = true; });
  var sumas = ms.map(function (m) {
    var s = { m: m, I: 0, D: 0, cI: 0, cD: 0, n: 0 };
    pasos.forEach(function (p) {
      ['I', 'D'].forEach(function (h) {
        var x = ((val[p.id] || {})[h] || {})[m.id];
        if (x === undefined) return;
        s[h] += x; s.n++;
        if (deCiclo[p.id]) s['c' + h] += x;
      });
    });
    s.ciclo = Math.max(s.cI, s.cD);
    return s;
  });
  var cic = { I: 0, D: 0 }, nM = ms.length;
  filasM.forEach(function (f) { if (deCiclo[f.paso.id]) { if (f.I.n) cic.I += f.I.prom; if (f.D.n) cic.D += f.D.prom; } });
  var porMuestra = {
    filas: filasM, total: totM,
    ciclo: { I: { n: nM, prom: nM ? cic.I : null }, D: { n: nM, prom: nM ? cic.D : null }, T: { n: nM, prom: nM ? Math.max(cic.I, cic.D) : null } },
    muestras: sumas
  };
  porMuestra.tipos = BIMRES.tipos(pasos, function (p, h) { var f = filasM[p.n - 1][h]; return f.n ? f.prom : 0; });

  /* ---- b) general: por toma de datos (evaluación + sesión) */
  var tomas = [], tomaDe = {};
  ms.forEach(function (m) {
    var k = m.evaluacion_id + '|' + (m.sesion || 1);
    if (!tomaDe[k]) { tomaDe[k] = { k: k, evaluacion_id: m.evaluacion_id, sesion: m.sesion || 1, muestras: [] }; tomas.push(tomaDe[k]); }
    tomaDe[k].muestras.push(m);
  });
  var N = tomas.length;
  var filasG = pasos.map(function (p) {
    var f = { paso: p, I: { S: {}, G: null }, D: { S: {}, G: null }, F: null };
    var kTot = 0;
    tomas.forEach(function (tm) {
      ['I', 'D'].forEach(function (h) {
        var s = 0, hay = false;
        tm.muestras.forEach(function (m) { var x = ((val[p.id] || {})[h] || {})[m.id]; if (x !== undefined) { s += x; hay = true; } });
        if (hay) f[h].S[tm.k] = s;
      });
      // k = veces que se midió el paso en la toma (muestras con el paso, cualquier mano)
      kTot += tm.muestras.filter(function (m) { return ((val[p.id] || {}).I || {})[m.id] !== undefined || ((val[p.id] || {}).D || {})[m.id] !== undefined; }).length;
    });
    ['I', 'D'].forEach(function (h) {
      var l = Object.keys(f[h].S).map(function (k) { return f[h].S[k]; });
      f[h].G = l.length && N ? l.reduce(function (a, b) { return a + b; }, 0) / N : null;
    });
    f.F = N ? kTot / N : null;
    return f;
  });
  var totG = { I: 0, D: 0 };
  filasG.forEach(function (f) { if (f.I.G !== null) totG.I += f.I.G; if (f.D.G !== null) totG.D += f.D.G; });
  var general = { filas: filasG, total: totG, nTomas: N, muestrasPorToma: N ? ms.length / N : null };
  general.tipos = BIMRES.tipos(pasos, function (p, h) { var g = filasG[p.n - 1][h].G; return g === null ? 0 : g; });

  return { herramienta: herramienta, pasos: pasos, val: val, muestras: ms, tomas: tomas, nMuestras: ms.length, nCompletas: ms.length, nTomas: N,
    porMuestra: porMuestra, general: general, resumenTipos: porMuestra.tipos };
};

/** Conteo y segundos por tipo (O/T/D/S) de cada mano. seg(p, h) → segundos del paso. */
BIMRES.tipos = function (pasos, seg) {
  var tot = { nI: 0, nD: 0, segI: 0, segD: 0 };
  var filas = TOP.ORDEN_TIPOS.map(function (k) {
    var f = { k: k, t: TOP.TIPOS[k].t, s: TOP.TIPOS[k].s, nI: 0, nD: 0, segI: 0, segD: 0 };
    pasos.forEach(function (p) {
      if (p.tipo.I === k) { f.nI++; f.segI += seg(p, 'I'); }
      if (p.tipo.D === k) { f.nD++; f.segD += seg(p, 'D'); }
    });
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
  return { muestras: D.muestras || D.bimMuestras || [], bimt: D.bimt || D.bimTiempos || [], evals: D.evals || D.evaluaciones || [] };
};

BIMRES.pintar = function (cont, D) {
  if (!cont) return;
  var X = BIMRES.datos(D), hs = BIMRES.herramientas(X.muestras, true);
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
  var R = BIMRES.calcular(X.muestras, X.bimt, X.evals, BIMRES.herr), gen = BIMRES.modo === 'general';
  var desc = X.muestras.filter(function (m) { return m.descartada && m.herramienta === BIMRES.herr; });
  var h = abre('bim-res', dentro ? '' : 'Diagrama bimanual') + '<div class="sub">' +
      (gen ? 'General: segundos por toma de datos (Σ de las muestras de cada toma ÷ n.° de tomas).' : 'Por muestra: promedio de cada paso en las muestras válidas.') +
      ' Solo cuentan las muestras no descartadas.</div>' +
    (hs.length > 1 ? '<div class="opciones bim-res-herr">' + hs.map(function (k) {
      return '<button type="button" class="opcion' + (k === BIMRES.herr ? ' activa' : '') + '" data-resherr="' + DR.esc(k) + '">' + DR.esc(TOP.herrTxt(k)) + '</button>';
    }).join('') + '</div>' : '<div class="bim-herr-uno">' + TOP.icoHerr(BIMRES.herr) + '<b>' + DR.esc(TOP.herrTxt(BIMRES.herr)) + '</b></div>') +
    '<div class="opciones bim-res-modo">' + [['muestra', 'Por muestra'], ['general', 'General']].map(function (o) {
      return '<button type="button" class="opcion' + (BIMRES.modo === o[0] ? ' activa' : '') + '" data-resmodo="' + o[0] + '">' + o[1] + '</button>';
    }).join('') + '</div>' +
    '<div class="kpis">' +
      UI.kpi('Muestras', R.nMuestras, desc.length ? desc.length + ' descartadas' : 'válidas', '#76B729') +
      UI.kpi('Tomas', R.nTomas, R.general.muestrasPorToma ? BIMRES.s3(R.general.muestrasPorToma).replace(/\.?0+$/, '') + ' muestras por toma' : '', '#0097CE') +
      (gen ? UI.kpi('Seg. por toma', BIMRES.s3(Math.max(R.general.total.I, R.general.total.D)) + '<small>s</small>', 'Izq ' + BIMRES.s3(R.general.total.I) + ' · Der ' + BIMRES.s3(R.general.total.D), '#EF7C3B') :
        UI.kpi('Ciclo promedio', R.porMuestra.ciclo.T.n ? BIMRES.s3(R.porMuestra.ciclo.T.prom) + '<small>s</small>' : '—',
          R.porMuestra.ciclo.T.n ? 'Σ T̄ pasos de ciclo · Izq ' + BIMRES.s3(R.porMuestra.ciclo.I.prom) + ' · Der ' + BIMRES.s3(R.porMuestra.ciclo.D.prom) : 'Sin muestras', '#EF7C3B')) +
    '</div>' +
    BIMRES.tablaDiagrama(R, gen) + BIMRES.tablaTipos(gen ? R.general.tipos : R.porMuestra.tipos) +
    (dentro ? '' : '<div class="acciones" style="margin-top:12px"><button type="button" class="btn sec chico" data-bimxl="muestra">Excel · Por muestra</button>' +
      '<button type="button" class="btn sec chico" data-bimxl="general">Excel · General</button></div>') + cierra;

  // Lista de muestras (tocar una abre su diagrama).
  var todas = X.muestras.filter(function (m) { return m.herramienta === BIMRES.herr; }).sort(function (a, b) { return (a.sesion - b.sesion) || (a.numero - b.numero); });
  var sum = {};
  R.porMuestra.muestras.forEach(function (s) { sum[s.m.id] = s; });
  var codigo = function (id) { var e = X.evals.filter(function (x) { return x.id === id; })[0]; return e ? e.codigo : ''; };
  h += abre('bim-res-muestras', 'Muestras') + '<div class="sub">' + todas.length + ' muestra(s) con ' + DR.esc(TOP.herrTxt(BIMRES.herr)) + ' · toca una para ver su diagrama</div>' +
    '<div class="bim-muestras">' + todas.map(function (m) {
      var s = sum[m.id];
      return '<div class="bim-muestra' + (m.descartada ? ' descartada' : '') + '"><button type="button" class="bim-muestra-btn" data-vermuestra="' + m.id + '">' +
        '<b>' + (X.evals.length > 1 ? DR.esc(codigo(m.evaluacion_id)) + ' · ' : '') + 'Toma ' + (m.sesion || 1) + ' · M' + m.numero + '</b>' +
        '<small>' + (m.descartada ? 'Descartada' : 'Válida') + (m.nota ? ' · ' + DR.esc(m.nota) : '') + '</small>' +
        '<span>' + (s ? 'Izq ' + BIMRES.s3(s.I) + ' · Der ' + BIMRES.s3(s.D) + ' s' : '') + '</span></button>' +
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

BIMRES.celdaT = function (f, h, gen, filaG) {
  if (gen) {
    var g = filaG[h].G;
    return '<td class="num"><b>' + BIMRES.s3(g) + '</b></td>';
  }
  var e = f[h];
  if (!e.n) return '<td class="num">—</td>';
  return '<td class="num"><b>' + BIMRES.s3(e.prom) + '</b><small>n ' + e.n + (e.n > 1 ? ' · ' + BIMRES.s3(e.min) + '–' + BIMRES.s3(e.max) + ' · DE ' + BIMRES.s3(e.de) : '') + '</small></td>';
};

BIMRES.tablaDiagrama = function (R, gen) {
  var sim = function (k) { return window.BIM ? BIM.sim(k) : DR.esc(k); }, ocas = false;
  var filas = R.pasos.map(function (p, i) {
    var f = R.porMuestra.filas[i], g = R.general.filas[i], sep = '';
    if (p.frecuencia === 'OCASIONAL' && !ocas) { ocas = true; sep = '<tr class="bim-sep"><td colspan="7">Fuera de ciclo (ocasionales)</td></tr>'; }
    return sep + '<tr><td>' + p.n + '</td><td class="bim-desc">' + DR.esc(p.desc.I) + '</td>' + BIMRES.celdaT(f, 'I', gen, g) +
      '<td class="bim-c">' + sim(p.tipo.I) + '</td><td class="bim-c">' + sim(p.tipo.D) + '</td>' + BIMRES.celdaT(f, 'D', gen, g) +
      '<td class="bim-desc">' + DR.esc(p.desc.D) + (gen ? '<small>' + BIMRES.s3(g.F).replace(/0+$/, '').replace(/\.$/, '') + ' veces por toma</small>' : '') + '</td></tr>';
  }).join('');
  var tot = gen ? R.general.total : R.porMuestra.total;
  return '<div class="tabla-cont bim-tabla"><table><thead><tr><th>N°</th><th>Mano izquierda</th><th class="num">' + (gen ? 'Seg/toma' : 'T̄') + ' izq</th><th>Izq</th><th>Der</th>' +
    '<th class="num">' + (gen ? 'Seg/toma' : 'T̄') + ' der</th><th>Mano derecha</th></tr></thead><tbody>' + filas +
    '<tr class="fila-total"><td></td><td>Total</td><td class="num">' + BIMRES.s3(tot.I) + '</td><td></td><td></td><td class="num">' + BIMRES.s3(tot.D) + '</td><td>Total</td></tr>' +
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
  var sim = function (k) { return window.BIM ? BIM.sim(k) : DR.esc(k); };
  var R = BIMRES.calcular([{ id: m.id, evaluacion_id: m.evaluacion_id, sesion: m.sesion, numero: m.numero, herramienta: m.herramienta, estado: m.estado, descartada: false }],
    X.bimt.filter(function (t) { return t.muestra_id === m.id; }), X.evals, m.herramienta);
  var ts = BIMRES.dedup(X.bimt.filter(function (t) { return t.muestra_id === m.id; }));
  var interr = ts.some(function (t) { return t.interrumpido; });
  UI.abrirHoja('<h2>Toma ' + (m.sesion || 1) + ' · Muestra ' + m.numero + '</h2><div class="sub">' + DR.esc(TOP.herrTxt(m.herramienta)) + ' · ' +
      (m.descartada ? 'Descartada' : 'Válida') + (m.nota ? ' · ' + DR.esc(m.nota) : '') +
      (m.inicio ? ' · ' + TOP.horaSeg(m.inicio) + (m.fin ? ' → ' + TOP.horaSeg(m.fin) : '') : '') + '</div>' +
    (interr ? '<div class="aviso alerta" style="margin-top:10px">Algún tiempo se recuperó tras recargar la página (menos preciso).</div>' : '') +
    '<div class="tabla-cont bim-tabla" style="margin-top:12px"><table><thead><tr><th>N°</th><th>Mano izquierda</th><th class="num">Izq [s]</th><th>Izq</th><th>Der</th><th class="num">Der [s]</th><th>Mano derecha</th></tr></thead><tbody>' +
    R.pasos.map(function (p, i) {
      var f = R.porMuestra.filas[i];
      return '<tr><td>' + p.n + '</td><td class="bim-desc">' + DR.esc(p.desc.I) + '</td><td class="num">' + (f.I.n ? BIMRES.s3(f.I.prom) : '—') + '</td><td class="bim-c">' + sim(p.tipo.I) + '</td>' +
        '<td class="bim-c">' + sim(p.tipo.D) + '</td><td class="num">' + (f.D.n ? BIMRES.s3(f.D.prom) : '—') + '</td><td class="bim-desc">' + DR.esc(p.desc.D) + '</td></tr>';
    }).join('') +
    '<tr class="fila-total"><td></td><td>Total</td><td class="num">' + BIMRES.s3(R.porMuestra.total.I) + '</td><td></td><td></td><td class="num">' + BIMRES.s3(R.porMuestra.total.D) + '</td><td>Total</td></tr>' +
    '</tbody></table></div><div class="acciones">' +
    (D && D.edita && window.BIM && EVAL.ev && m.evaluacion_id === EVAL.ev.id ? '<button type="button" class="btn azul" onclick="BIM.corregirMuestra(\'' + m.id + '\')">Corregir tiempos</button>' : '') +
    '<button type="button" class="btn sec" onclick="UI.cerrarHoja()">Cerrar</button></div>');
};
