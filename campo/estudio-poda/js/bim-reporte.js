/* ============================================================================
 * bim-reporte.js — EXCEL DEL DIAGRAMA BIMANUAL (objeto BIMREP)
 * Dos modos: 'muestra' (promedio por muestra) y 'general' (segundos por toma).
 * Por cada herramienta:
 *  · hoja «<Herramienta>» con el diseño de «PODA - ARÁNDANO» (Bimanual Poda Arándano.xlsx):
 *    título, encabezado, N° | Descripción MI | Tiempo [seg] | ○ → D ▽ | ○ → D ▽ | Tiempo [seg] |
 *    Descripción MD | N°, símbolo sombreado en la columna de su tipo, TOTAL con SUM, RESUMEN con
 *    COUNTA y SUMIF, y la nota «CONTINUAR HASTA CULMINAR LA PLANTA»;
 *  · hoja «Matriz <Herramienta>»: pasos × muestras (o × tomas) con el promedio en fórmula;
 *    los tiempos del diagrama son fórmulas que apuntan a esa matriz.
 * Más la hoja «Tiempos» con los datos crudos (también las muestras descartadas, marcadas).
 * Tiempos en segundos con formato 0.000. ExcelJS con REPORTE.lib (reporte.js).
 * ==========================================================================*/
var BIMREP = {};
BIMREP.SRC = '../../vendor/exceljs.min.js';
BIMREP.FUENTE = 'Roboto';
BIMREP.VERDE = 'FFE2EFDA';   // tono del título y encabezados del formato
BIMREP.SOMBRA = { O: 'FFE2F0D0', T: 'FFD5EEF8', D: 'FFFCE3D3', S: 'FFEDE4F7' };
BIMREP.COL_IZQ = { O: 'G', T: 'H', D: 'I', S: 'J' };
BIMREP.COL_DER = { O: 'K', T: 'L', D: 'M', S: 'N' };

BIMREP.lib = function () {
  if (window.REPORTE && REPORTE.lib) return REPORTE.lib(BIMREP.SRC, 'ExcelJS');
  return DR.cargarScript(BIMREP.SRC).then(function () {
    if (!window.ExcelJS) throw new Error('No se pudo cargar el generador de Excel. Revisa tu conexión.');
    return window.ExcelJS;
  });
};
BIMREP.bajar = function (blob, nombre) {
  if (window.REPORTE && REPORTE.descargar) { REPORTE.descargar(blob, nombre); return; }
  var url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
};
/** Fórmula con el valor de Integra como resultado guardado (Excel recalcula al abrir). */
BIMREP.fo = function (ws, celda, formula, resultado) {
  if (window.REPORTE && REPORTE.fo) { REPORTE.fo(ws, celda, formula, resultado); return; }
  var v = { formula: formula };
  if (resultado !== undefined && resultado !== null && resultado !== '') v.result = resultado;
  ws.getCell(celda).value = v;
};
BIMREP.nombreHoja = function (t) { return String(t).replace(/[\\\/\?\*\[\]:]/g, ' ').substring(0, 31); };
BIMREP.diaX = function (s) { if (!s) return null; var p = s.substring(0, 10).split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); };
BIMREP.fhX = function (iso) {
  var l = TOP.aLocal(iso);
  if (!l) return null;
  var p = l.split(/[-T:]/).map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4], p[5]));
};
BIMREP.r3 = function (v) { return v === null || v === undefined || isNaN(v) ? null : Math.round(v * 1000) / 1000; };

/** descargar(modo 'muestra'|'general', D) — D = { muestras, bimt, evals } (también acepta bimMuestras/bimTiempos/evaluaciones). */
BIMREP.descargar = function (modo, D) {
  var X = BIMRES.datos(D), gen = modo === 'general';
  var hs = BIMRES.herramientas(X.muestras);
  if (!hs.length) { DR.toast('No hay muestras bimanuales válidas para exportar.', 'info'); return Promise.resolve(); }
  return BIMREP.lib().then(function (ExcelJS) {
    var wb = new ExcelJS.Workbook();
    wb.creator = 'Integra · Don Ricardo';
    wb.calcProperties = { fullCalcOnLoad: true };
    hs.forEach(function (h) {
      var R = BIMRES.calcular(X.muestras, X.bimt, X.evals, h);
      var nm = BIMREP.nombreHoja(TOP.herrTxt(h)), nmMat = BIMREP.nombreHoja('Matriz ' + TOP.herrTxt(h));
      var wsD = wb.addWorksheet(nm), ref = BIMREP.matriz(wb.addWorksheet(nmMat), nmMat, R, gen, X);
      BIMREP.diagrama(wsD, R, gen, X, ref);
    });
    BIMREP.tiempos(wb.addWorksheet('Tiempos'), X);
    return wb.xlsx.writeBuffer();
  }).then(function (buf) {
    if (!buf) return;
    BIMREP.bajar(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      'Bimanual_Poda_' + (gen ? 'General' : 'Por_muestra') + '_' + TOP.hoy() + '.xlsx');
    DR.toast('Excel del bimanual descargado.');
  });
};

/**
 * Matriz pasos × muestras (o × tomas). Devuelve ref[paso_id][mano] = celda absoluta del promedio
 * (o de los segundos por toma) para que el diagrama la use en fórmula.
 */
BIMREP.matriz = function (ws, nombre, R, gen, X) {
  var cols = gen ? R.tomas.map(function (t) {
    var ev = (X.evals || []).filter(function (x) { return x.id === t.evaluacion_id; })[0];
    return { t: (X.evals.length > 1 && ev ? ev.codigo + ' · ' : '') + 'Toma ' + t.sesion + ' (' + t.muestras.length + ' m.)', k: t.k };
  }) : R.muestras.map(function (m) { var ev = X.evals.length > 1 ? X.evals.filter(function (x) { return x.id === m.evaluacion_id; })[0] : null;
    return { t: (ev ? ev.codigo + ' · ' : '') + 'T' + (m.sesion || 1) + ' · M' + m.numero, id: m.id }; });
  var fijas = ['N°', 'Paso', 'Mano', 'Tipo', 'Descripción'], F0 = fijas.length;
  var cab = fijas.concat(cols.map(function (c) { return c.t; })).concat(gen ? ['Tomas con el paso', 'Seg/toma (Σ ÷ ' + R.nTomas + ')', 'Veces por toma'] : ['n', 'Promedio', 'Mín', 'Máx', 'DE']);
  ws.addRow(cab);
  var fila1 = ws.getRow(1);
  fila1.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  fila1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2E7D32' } };
  fila1.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  fila1.height = 42;
  ws.views = [{ state: 'frozen', xSplit: F0, ySplit: 1 }];
  [6, 8, 6, 6, 46].forEach(function (w, i) { ws.getColumn(i + 1).width = w; });
  cols.forEach(function (c, i) { ws.getColumn(F0 + 1 + i).width = 11; });
  var L = function (n) { return ws.getColumn(n).letter; };
  var cIni = L(F0 + 1), cFin = L(F0 + Math.max(cols.length, 1)), extra = F0 + cols.length + 1, ref = {};
  for (var x = 0; x < 5; x++) ws.getColumn(extra + x).width = 12;
  var r = 2;
  R.pasos.forEach(function (p, i) {
    ['I', 'D'].forEach(function (h) {
      var vals = [p.n, p.id, h === 'I' ? 'Izq' : 'Der', (TOP.TIPOS[p.tipo[h]] || {}).s || p.tipo[h], p.desc[h]];
      cols.forEach(function (c) {
        var v;
        if (gen) v = R.general.filas[i][h].S[c.k];
        else v = ((R.val[p.id] || {})[h] || {})[c.id];
        vals.push(v === undefined || v === null ? null : BIMREP.r3(v));
      });
      ws.addRow(vals);
      var rg = cIni + r + ':' + cFin + r;
      if (gen) {
        var f = R.general.filas[i];
        BIMREP.fo(ws, L(extra) + r, 'COUNT(' + rg + ')', Object.keys(f[h].S).length);
        BIMREP.fo(ws, L(extra + 1) + r, 'IF(COUNT(' + rg + ')=0,"",SUM(' + rg + ')/' + Math.max(R.nTomas, 1) + ')', BIMREP.r3(f[h].G));
        ws.getCell(L(extra + 2) + r).value = BIMREP.r3(f.F);
        ref[p.id + h] = "'" + nombre + "'!$" + L(extra + 1) + '$' + r;
      } else {
        var e = R.porMuestra.filas[i][h];
        BIMREP.fo(ws, L(extra) + r, 'COUNT(' + rg + ')', e.n || 0);
        BIMREP.fo(ws, L(extra + 1) + r, 'IF(COUNT(' + rg + ')=0,"",AVERAGE(' + rg + '))', e.n ? BIMREP.r3(e.prom) : null);
        BIMREP.fo(ws, L(extra + 2) + r, 'IF(COUNT(' + rg + ')=0,"",MIN(' + rg + '))', e.n ? BIMREP.r3(e.min) : null);
        BIMREP.fo(ws, L(extra + 3) + r, 'IF(COUNT(' + rg + ')=0,"",MAX(' + rg + '))', e.n ? BIMREP.r3(e.max) : null);
        BIMREP.fo(ws, L(extra + 4) + r, 'IF(COUNT(' + rg + ')<2,"",STDEV(' + rg + '))', e.n > 1 ? BIMREP.r3(e.de) : null);
        ref[p.id + h] = "'" + nombre + "'!$" + L(extra + 1) + '$' + r;
      }
      for (var cc = F0 + 1; cc <= extra + 4; cc++) ws.getRow(r).getCell(cc).numFmt = '0.000';
      ws.getRow(r).getCell(extra).numFmt = '0';
      r++;
    });
  });
  ws.getColumn(5).alignment = { wrapText: true, vertical: 'top' };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cab.length } };
  r += 1;
  ws.getCell('A' + r).value = gen ? 'Cada columna es una toma de datos: suma de los segundos de sus muestras. Seg/toma = Σ ÷ n.° de tomas (' + R.nTomas + ').' :
    'Cada columna es una muestra válida (no descartada). Si un paso se midió dos veces en la misma muestra, vale la última.';
  ws.getCell('A' + r).font = { italic: true, color: { argb: 'FF666666' } };
  return ref;
};
/** Hoja con el formato «PODA - ARÁNDANO». */
BIMREP.diagrama = function (ws, R, gen, X, ref) {
  var FU = BIMREP.FUENTE, delgado = { style: 'thin', color: { argb: 'FF000000' } };
  var borde = { top: delgado, left: delgado, bottom: delgado, right: delgado };
  var celda = function (dir, v, o) {
    o = o || {};
    var c = ws.getCell(dir);
    if (v !== undefined) c.value = v;
    c.font = { name: FU, size: o.size || 8, bold: !!o.b, color: o.color ? { argb: o.color } : undefined };
    c.alignment = { horizontal: o.h || 'center', vertical: 'middle', wrapText: o.wrap !== false };
    if (o.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: o.fill } };
    if (o.borde !== false) c.border = borde;
    if (o.fmt) c.numFmt = o.fmt;
    return c;
  };
  var rango = function (r, v, o) {
    var a = r.split(':')[0];
    if (r.indexOf(':') > -1) {
      ws.mergeCells(r);
      // borde en todas las celdas del rango (ExcelJS no lo extiende solo)
      var p = r.split(':'), c1 = ws.getCell(p[0]), c2 = ws.getCell(p[1]);
      for (var rr = c1.row; rr <= c2.row; rr++) for (var cc = c1.col; cc <= c2.col; cc++) ws.getCell(rr, cc).border = borde;
    }
    return celda(a, v, o);
  };
  [1.6, 9.7, 11.4, 12.1, 11.7, 9.7, 5.6, 6, 4.9, 4.6, 5, 5.3, 5, 5.4, 11.3, 11.4, 11, 11.1, 11.4, 16].forEach(function (w, i) { ws.getColumn(i + 1).width = w; });
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };

  // Encabezado (una evaluación o varias).
  var evs = X.evals.filter(function (e) { return R.muestras.some(function (m) { return m.evaluacion_id === e.id; }); });
  var uno = evs.length === 1 ? evs[0] : null, unicos = function (k) {
    var v = {};
    evs.forEach(function (e) { if (e[k]) v[e[k]] = true; });
    return Object.keys(v);
  };
  var fechas = evs.map(function (e) { return e.fecha; }).filter(Boolean).sort();
  var opr = unicos('operacion'), met = unicos('metodo');
  rango('B2:S2', 'DIAGRAMA BIMANUAL', { b: true, size: 12, fill: BIMREP.VERDE });
  ws.getRow(2).height = 18;
  celda('B3', 'Operación:', { b: true, h: 'left' }); rango('C3:F3', opr.join(' / ') || 'Poda Arándano 2026-2027');
  celda('B4', 'Lugar:', { b: true, h: 'left' }); rango('C4:F4', uno ? [uno.fundo, uno.lote].filter(Boolean).join(' · ') : unicos('fundo').join(', '));
  celda('B5', 'Método:', { b: true, h: 'left' }); rango('C5:F5', met.join(' / '));
  celda('B6', 'Operario (s):', { b: true, h: 'left' });
  celda('C6', uno ? uno.podador : (evs.length + ' podadores'));
  celda('D6', 'Ficha Num.', { b: true, h: 'left' }); rango('E6:F6', uno ? uno.codigo : evs.map(function (e) { return e.codigo; }).slice(0, 6).join(', ') + (evs.length > 6 ? '…' : ''));
  celda('B7', 'Elaborado por:', { b: true, h: 'left' }); celda('C7', unicos('evaluador_txt').join(', '));
  celda('D7', 'Fecha:', { b: true, h: 'left' });
  if (fechas.length && fechas[0] === fechas[fechas.length - 1]) rango('E7:F7', BIMREP.diaX(fechas[0]), { fmt: 'dd/mm/yyyy' });
  else rango('E7:F7', fechas.length ? TOP.fecha(fechas[0]) + ' – ' + TOP.fecha(fechas[fechas.length - 1]) : '');
  var ciclo = R.porMuestra.ciclo;
  rango('G3:S3', 'Herramienta: ' + TOP.herrTxt(R.herramienta), { b: true, h: 'left' });
  rango('G4:S4', gen ? 'General: segundos por toma de datos (Σ de las muestras de cada toma ÷ ' + R.nTomas + ' tomas)' :
    'Por muestra: promedio de cada paso en ' + R.nMuestras + ' muestras válidas', { h: 'left' });
  rango('G5:S5', 'Supervisor: ' + (unicos('supervisor').join(', ') || '—'), { h: 'left' });
  rango('G6:S6', 'Ciclo promedio (Σ T̄ de los pasos de ciclo): ' + (ciclo.T.n ? BIMRES.s3(ciclo.T.prom) + ' s · izq ' + BIMRES.s3(ciclo.I.prom) + ' · der ' + BIMRES.s3(ciclo.D.prom) + ' (' + ciclo.T.n + ' muestras)' : '—'), { h: 'left' });
  rango('G7:S7', 'Tomas: ' + R.nTomas + ' · Generado en Integra el ' + TOP.fecha(TOP.hoy()), { h: 'left' });

  // Encabezado de columnas.
  celda('B8', '', {}); rango('C8:F8', '');
  rango('G8:J8', 'Símbolo', { b: true }); rango('K8:N8', 'Símbolo', { b: true });
  celda('O8', ''); rango('P8:S8', '');
  celda('B9', 'N°', { b: true }); rango('C9:E9', 'Descripción Mano Izquierda', { b: true }); celda('F9', 'Tiempo [seg]', { b: true });
  TOP.ORDEN_TIPOS.forEach(function (k) {
    celda(BIMREP.COL_IZQ[k] + '9', TOP.TIPOS[k].s, { b: true, size: 10, fill: BIMREP.SOMBRA[k] });
    celda(BIMREP.COL_DER[k] + '9', TOP.TIPOS[k].s, { b: true, size: 10, fill: BIMREP.SOMBRA[k] });
  });
  celda('O9', 'Tiempo [seg]', { b: true }); rango('P9:R9', 'Descripción Mano Derecha', { b: true }); celda('S9', 'N°', { b: true, size: 10 });
  ws.getRow(9).height = 19.5;

  // Pasos.
  var r0 = 10, r = r0, filasM = R.porMuestra.filas, filasG = R.general.filas, finCiclo = null;
  R.pasos.forEach(function (p, i) {
    var vI = gen ? filasG[i].I.G : (filasM[i].I.n ? filasM[i].I.prom : null);
    var vD = gen ? filasG[i].D.G : (filasM[i].D.n ? filasM[i].D.prom : null);
    celda('B' + r, p.n, { b: true });
    rango('C' + r + ':E' + r, p.desc.I);
    celda('F' + r, undefined, { size: 10, fmt: '0.000' });
    BIMREP.fo(ws, 'F' + r, 'IF(' + ref[p.id + 'I'] + '="","",' + ref[p.id + 'I'] + ')', BIMREP.r3(vI));
    ['G', 'H', 'I', 'J', 'K', 'L', 'M', 'N'].forEach(function (cl) { celda(cl + r, null); });
    if (BIMREP.COL_IZQ[p.tipo.I]) celda(BIMREP.COL_IZQ[p.tipo.I] + r, TOP.TIPOS[p.tipo.I].s, { b: true, size: 10, fill: BIMREP.SOMBRA[p.tipo.I] });
    if (BIMREP.COL_DER[p.tipo.D]) celda(BIMREP.COL_DER[p.tipo.D] + r, TOP.TIPOS[p.tipo.D].s, { b: true, size: 10, fill: BIMREP.SOMBRA[p.tipo.D] });
    celda('O' + r, undefined, { size: 10, fmt: '0.000' });
    BIMREP.fo(ws, 'O' + r, 'IF(' + ref[p.id + 'D'] + '="","",' + ref[p.id + 'D'] + ')', BIMREP.r3(vD));
    rango('P' + r + ':R' + r, p.desc.D);
    celda('S' + r, p.n, { b: true });
    if (p.frecuencia === 'OCASIONAL') celda('T' + r, gen ? 'Fuera de ciclo · ' + BIMRES.s3(filasG[i].F) + ' veces por toma' : 'Fuera de ciclo', { size: 7, fill: 'FFF2F2F2' });
    else finCiclo = r;
    ws.getRow(r).height = 31.95;
    r++;
  });
  var rUlt = r - 1;
  if (finCiclo !== null) {
    if (finCiclo > r0) rango('T' + r0 + ':T' + finCiclo, 'CONTINUAR HASTA CULMINAR LA PLANTA', { b: true, fill: 'FFFFFF00' });
    else celda('T' + r0, 'CONTINUAR HASTA CULMINAR LA PLANTA', { b: true, fill: 'FFFFFF00' });
  }
  // TOTAL con SUM.
  var tot = gen ? R.general.total : R.porMuestra.total;
  rango('C' + r + ':E' + r, 'Total', { b: true, fill: BIMREP.VERDE });
  celda('F' + r, undefined, { b: true, fmt: '0.000', fill: BIMREP.VERDE }); BIMREP.fo(ws, 'F' + r, 'SUM(F' + r0 + ':F' + rUlt + ')', BIMREP.r3(tot.I));
  celda('O' + r, undefined, { b: true, fmt: '0.000', fill: BIMREP.VERDE }); BIMREP.fo(ws, 'O' + r, 'SUM(O' + r0 + ':O' + rUlt + ')', BIMREP.r3(tot.D));
  rango('P' + r + ':R' + r, 'Total', { b: true, fill: BIMREP.VERDE });
  var rTot = r;
  ws.getRow(r).height = 20;

  // RESUMEN con COUNTA y SUMIF.
  var T = gen ? R.general.tipos : R.porMuestra.tipos;
  r += 2;
  var a = r;
  rango('B' + a + ':C' + (a + 1), 'Tipo de actividades', { b: true, fill: BIMREP.VERDE });
  rango('D' + a + ':F' + a, 'N.° de actividades', { b: true, fill: BIMREP.VERDE });
  rango('G' + a + ':I' + (a + 1), '', { fill: BIMREP.VERDE });
  rango('O' + a + ':R' + a, 'Tiempo por tipo', { b: true, fill: BIMREP.VERDE });
  celda('D' + (a + 1), 'Mano izquierda', { b: true, fill: BIMREP.VERDE }); celda('E' + (a + 1), 'Mano derecha', { b: true, fill: BIMREP.VERDE });
  celda('F' + (a + 1), 'Total', { b: true, fill: BIMREP.VERDE });
  celda('O' + (a + 1), 'Seg. izq', { b: true, fill: BIMREP.VERDE }); celda('P' + (a + 1), 'Seg. der', { b: true, fill: BIMREP.VERDE });
  celda('Q' + (a + 1), '% izq', { b: true, fill: BIMREP.VERDE }); celda('R' + (a + 1), '% der', { b: true, fill: BIMREP.VERDE });
  ws.getRow(a).height = 18; ws.getRow(a + 1).height = 23.4;
  var r1 = a + 2, r4 = a + 5, rT = a + 6;
  rango('B' + r1 + ':B' + r4, 'RESUMEN', { b: true });
  T.filas.forEach(function (f, j) {
    var rr = r1 + j, ci = BIMREP.COL_IZQ[f.k], cd = BIMREP.COL_DER[f.k];
    var ri = ci + '$' + r0 + ':$' + ci + '$' + rUlt, rd = cd + '$' + r0 + ':$' + cd + '$' + rUlt;
    celda('C' + rr, f.s, { b: true, size: 10, fill: BIMREP.SOMBRA[f.k] });
    celda('D' + rr, undefined, { size: 9 }); BIMREP.fo(ws, 'D' + rr, 'COUNTA($' + ri + ')', f.nI);
    celda('E' + rr, undefined, { size: 9 }); BIMREP.fo(ws, 'E' + rr, 'COUNTA($' + rd + ')', f.nD);
    celda('F' + rr, undefined, { size: 9, b: true }); BIMREP.fo(ws, 'F' + rr, 'D' + rr + '+E' + rr, f.n);
    rango('G' + rr + ':I' + rr, f.t);
    celda('O' + rr, undefined, { size: 9, fmt: '0.000' }); BIMREP.fo(ws, 'O' + rr, 'SUMIF($' + ri + ',"<>",$F$' + r0 + ':$F$' + rUlt + ')', BIMREP.r3(f.segI));
    celda('P' + rr, undefined, { size: 9, fmt: '0.000' }); BIMREP.fo(ws, 'P' + rr, 'SUMIF($' + rd + ',"<>",$O$' + r0 + ':$O$' + rUlt + ')', BIMREP.r3(f.segD));
    celda('Q' + rr, undefined, { size: 9, fmt: '0.0%' }); BIMREP.fo(ws, 'Q' + rr, 'IF($O$' + rT + '=0,"",O' + rr + '/$O$' + rT + ')', f.pctI === null ? null : f.pctI / 100);
    celda('R' + rr, undefined, { size: 9, fmt: '0.0%' }); BIMREP.fo(ws, 'R' + rr, 'IF($P$' + rT + '=0,"",P' + rr + '/$P$' + rT + ')', f.pctD === null ? null : f.pctD / 100);
    ws.getRow(rr).height = 21.6;
  });
  celda('B' + rT, '', { borde: false }); celda('C' + rT, 'Total', { b: true });
  ['D', 'E', 'F'].forEach(function (cl, j) {
    celda(cl + rT, undefined, { size: 9, b: true });
    BIMREP.fo(ws, cl + rT, 'SUM(' + cl + r1 + ':' + cl + r4 + ')', [T.total.nI, T.total.nD, T.total.n][j]);
  });
  celda('O' + rT, undefined, { size: 9, b: true, fmt: '0.000' }); BIMREP.fo(ws, 'O' + rT, 'SUM(O' + r1 + ':O' + r4 + ')', BIMREP.r3(T.total.segI));
  celda('P' + rT, undefined, { size: 9, b: true, fmt: '0.000' }); BIMREP.fo(ws, 'P' + rT, 'SUM(P' + r1 + ':P' + r4 + ')', BIMREP.r3(T.total.segD));
  // Control: el total de la tabla RESUMEN es igual al TOTAL del diagrama.
  celda('Q' + rT, undefined, { size: 8 }); BIMREP.fo(ws, 'Q' + rT, 'IF(ABS(O' + rT + '-F' + rTot + ')<0.001,"✔","✘")', '✔');
  celda('R' + rT, undefined, { size: 8 }); BIMREP.fo(ws, 'R' + rT, 'IF(ABS(P' + rT + '-O' + rTot + ')<0.001,"✔","✘")', '✔');

  var n = rT + 2;
  ws.mergeCells('B' + n + ':S' + n);
  ws.getCell('B' + n).value = 'Tiempos en segundos (3 decimales). Solo muestras no descartadas; si un paso se midió dos veces en la misma muestra, vale la última. ' +
    'Los tiempos salen de la hoja «Matriz»; los datos crudos están en «Tiempos».';
  ws.getCell('B' + n).font = { name: FU, size: 8, italic: true, color: { argb: 'FF666666' } };
  ws.getCell('B' + n).alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(n).height = 24;
};

/** Datos crudos: un renglón por tiempo medido (incluye las muestras descartadas, marcadas). */
BIMREP.tiempos = function (ws, X) {
  var mu = {}, ev = {};
  X.muestras.forEach(function (m) { mu[m.id] = m; });
  X.evals.forEach(function (e) { ev[e.id] = e; });
  var cols = [['Código', 'codigo', 11], ['Fecha', 'fecha', 11, 'dd/mm/yyyy'], ['Podador', 'podador', 28], ['Supervisor', 'supervisor', 22], ['Herramienta', 'herr', 16],
    ['Toma', 'sesion', 7], ['Muestra', 'numero', 8], ['Estado', 'estado', 12], ['Descartada', 'desc', 10], ['Nota', 'nota', 24], ['Paso (id)', 'paso', 9], ['Orden', 'orden', 7],
    ['Mano', 'mano', 6], ['Tipo', 'tipo', 6], ['Símbolo', 'sim', 7], ['Descripción', 'descr', 46], ['ms', 'ms', 9], ['Segundos', 'seg', 10, '0.000'], ['Interrumpido', 'int', 11],
    ['Inicio muestra', 'ini', 18, 'dd/mm/yyyy hh:mm:ss'], ['Fin muestra', 'fin', 18, 'dd/mm/yyyy hh:mm:ss'], ['Id muestra', 'id', 38]];
  ws.columns = cols.map(function (c) { return { header: c[0], key: c[1], width: c[2], style: c[3] ? { numFmt: c[3] } : {} }; });
  var filas = X.bimt.filter(function (t) { return mu[t.muestra_id]; }).sort(function (a, b) {
    var ma = mu[a.muestra_id], mb = mu[b.muestra_id];
    return (ma.evaluacion_id < mb.evaluacion_id ? -1 : (ma.evaluacion_id > mb.evaluacion_id ? 1 : 0)) || (ma.sesion - mb.sesion) || (ma.numero - mb.numero) ||
      ((a.orden || 0) - (b.orden || 0)) || (a.paso_id - b.paso_id) || (a.mano < b.mano ? 1 : -1);
  });
  var segCol = ws.getColumn('seg').letter, msCol = ws.getColumn('ms').letter;
  filas.forEach(function (t, i) {
    var m = mu[t.muestra_id], e = ev[m.evaluacion_id] || {};
    ws.addRow({ codigo: e.codigo, fecha: BIMREP.diaX(e.fecha), podador: e.podador, supervisor: e.supervisor, herr: TOP.herrTxt(m.herramienta), sesion: m.sesion, numero: m.numero,
      estado: m.estado, desc: m.descartada ? 'Sí' : 'No', nota: m.nota || '', paso: t.paso_id, orden: t.orden, mano: t.mano === 'I' ? 'Izq' : 'Der', tipo: t.tipo,
      sim: (TOP.TIPOS[t.tipo] || {}).s || '', descr: t.descripcion || '', ms: t.ms, int: t.interrumpido ? 'Sí' : 'No', ini: BIMREP.fhX(m.inicio), fin: BIMREP.fhX(m.fin), id: m.id });
    BIMREP.fo(ws, segCol + (i + 2), msCol + (i + 2) + '/1000', BIMREP.r3(t.ms / 1000));
  });
  var cab = ws.getRow(1);
  cab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cab.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0097CE' } };
  cab.alignment = { vertical: 'middle', wrapText: true };
  cab.height = 30;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
};
