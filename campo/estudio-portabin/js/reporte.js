/* ============================================================================
 * reporte.js — EXPORTABLES DEL ESTUDIO DE PORTABIN
 * PBREP.excel(D): Excel (ExcelJS, cargado bajo demanda) con tres hojas:
 *   · BD          igual al Excel original «ESTUDIO DE PORTABIN» (un bloque de 7 columnas por recorrido)
 *   · Recorridos  una fila por recorrido y tramo; km/h como fórmula de Excel
 *   · Resumen     km/h por tramo y por fundo con AVERAGEIFS sobre la hoja Recorridos
 * PBREP.geojson(D): FeatureCollection con una LineString por tramo dibujado.
 * D = { registros, recorridos, opciones } ya filtrado (resumen.js).
 * ==========================================================================*/
var PBREP = {};

PBREP.lib = function (src, global) {
  return DR.cargarScript(src).then(function () {
    var g = global.split('.').reduce(function (o, k) { return o && o[k]; }, window);
    if (!g) throw new Error('No se pudo cargar el generador. Revisa tu conexión.');
    return g;
  });
};
PBREP.descargar = function (blob, nombre) {
  var url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
};
PBREP.hoy = function () {
  var d = new Date(), dos = function (v) { return (v < 10 ? '0' : '') + v; };
  return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate());
};
PBREP.nombre = function (ext) { return 'Estudio_Portabin_' + PBREP.hoy() + '.' + ext; };
/** 'yyyy-mm-dd' → Date en UTC (Excel la muestra tal cual, sin correr la zona horaria). */
PBREP.diaX = function (s) { if (!s) return null; var p = String(s).substring(0, 10).split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); };
PBREP.json = function (v) {
  if (!v) return {};
  if (typeof v === 'string') { try { return JSON.parse(v) || {}; } catch (e) { return {}; } }
  return v;
};
/** Recorridos agrupados por registro, en orden de número. */
PBREP.porRegistro = function (D) {
  var g = {};
  (D.recorridos || []).forEach(function (x) { (g[x.registro_id] = g[x.registro_id] || []).push(x); });
  Object.keys(g).forEach(function (k) { g[k].sort(function (a, b) { return (a.numero || 0) - (b.numero || 0); }); });
  return g;
};
PBREP.fo = function (ws, celda, formula, resultado) {
  var v = { formula: formula };
  if (resultado !== undefined && resultado !== null && resultado !== '') v.result = resultado;
  ws.getCell(celda).value = v;
};

/* ------------------------------------------------------------ Excel */
PBREP.excel = function (D) {
  return PBREP.lib('../../vendor/exceljs.min.js', 'ExcelJS').then(function (ExcelJS) {
    var wb = new ExcelJS.Workbook();
    wb.creator = 'Integra · Don Ricardo';
    wb.calcProperties = { fullCalcOnLoad: true };
    var MMSS = '[m]:ss', FECHA = 'dd/mm/yyyy', M2 = '0.00', K2 = '0.00';
    var porReg = PBREP.porRegistro(D);
    var regs = D.registros || [];
    var borde = { top: { style: 'thin', color: { argb: 'FFBFB3A6' } }, left: { style: 'thin', color: { argb: 'FFBFB3A6' } },
      bottom: { style: 'thin', color: { argb: 'FFBFB3A6' } }, right: { style: 'thin', color: { argb: 'FFBFB3A6' } } };
    var cabeza = function (cell, color) {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color || 'FFC98A2E' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = borde;
    };
    var dur = function (s) { var x = PBC.n(s); return x === null ? null : x / 86400; };

    /* ============================== BD (igual al Excel original) ============================== */
    var maxN = 1;
    regs.forEach(function (r) { maxN = Math.max(maxN, (porReg[r.id] || []).length); });
    var BLOQUE = [['TIEMPO DE INGRESO', 's', 'ingreso'], ['METROS RECORRIDOS', 'm', 'ingreso'], ['TIEMPO TOTAL DE CARGA', 's', 'carga'],
      ['METROS RECORRIDOS DE CARGA', 'm', 'carga'], ['# DE PALLETS CARGADOS', 'p', ''], ['TIEMPO DE SALIDA', 's', 'salida'], ['METROS DE SALIDA', 'm', 'salida']];
    var fijasIni = ['FECHA', 'NOMBRES', 'FUNDO', 'CODIGO PORTABIN', 'CODIGO TRACTOR', 'LOTE'];
    var fijasFin = ['TIPO DE SUELO', 'CONDICIÓN DE SUELO', 'CONSIDERACIÓN', 'OBSERVACIONES', 'CÓDIGO', 'ESTADO'];
    var nCols = fijasIni.length + BLOQUE.length * maxN + fijasFin.length;
    var bd = wb.addWorksheet('BD');
    bd.views = [{ state: 'frozen', ySplit: 3, xSplit: 1 }];
    bd.mergeCells(1, 1, 1, nCols);
    bd.getCell(1, 1).value = 'ESTUDIO DE RECORRIDO DEL PORTABIN EN KM/H';
    cabeza(bd.getCell(1, 1), 'FF6E6155');
    bd.getCell(1, 1).font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
    bd.getRow(1).height = 26;
    var colores = ['FF0097CE', 'FF76B729', 'FFEF7C3B', 'FFA27BD6'];
    for (var k = 1; k <= maxN; k++) {
      var c0 = fijasIni.length + 1 + BLOQUE.length * (k - 1);
      bd.mergeCells(2, c0, 2, c0 + BLOQUE.length - 1);
      bd.getCell(2, c0).value = 'RECORRIDO ' + k;
      cabeza(bd.getCell(2, c0), colores[(k - 1) % colores.length]);
    }
    var cab = fijasIni.slice();
    for (k = 1; k <= maxN; k++) BLOQUE.forEach(function (b) { cab.push(b[0] + ' ' + k); });
    cab = cab.concat(fijasFin);
    cab.forEach(function (t, i) { bd.getCell(3, i + 1).value = t; cabeza(bd.getCell(3, i + 1)); });
    bd.getRow(3).height = 44;
    regs.forEach(function (r, i) {
      var fila = 4 + i, recs = porReg[r.id] || [], col = 1;
      var pon = function (v, fmt) { var cell = bd.getCell(fila, col++); cell.value = v === undefined ? null : v; if (fmt) cell.numFmt = fmt; cell.border = borde; };
      pon(PBREP.diaX(r.fecha), FECHA); pon(r.auxiliar); pon(r.fundo); pon(r.portabin); pon(r.tractor); pon(r.lote);
      for (var n = 0; n < maxN; n++) {
        var x = recs[n], sg = x ? PBC.segundos(x) : {};
        BLOQUE.forEach(function (b) {
          if (!x) return pon(null);
          if (b[1] === 's') pon(dur(sg[b[2]]), MMSS);
          else if (b[1] === 'm') pon(PBC.n(x['m_' + b[2]]), M2);
          else pon(PBC.n(x.pallets));
        });
      }
      pon(r.tipo_suelo); pon(r.condicion_suelo); pon(r.consideracion); pon(r.observaciones); pon(r.codigo);
      pon(PBC.ESTADO_TXT[PBC.estadoRegistro(recs)]);
    });
    cab.forEach(function (t, i) {
      bd.getColumn(i + 1).width = i === 0 ? 11 : (/NOMBRES|OBSERVACIONES|CONSIDERACI/.test(t) ? 26 : (/SUELO|ESTADO/.test(t) ? 16 : 12));
    });
    bd.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: nCols } };

    /* ============================== Recorridos (fila por tramo) ============================== */
    var ws = wb.addWorksheet('Recorridos');
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    var cols = [['Código', 'codigo', 10], ['Fecha', 'fecha', 11, FECHA], ['Fundo', 'fundo', 13], ['Lote', 'lote', 8], ['Portabin', 'portabin', 10],
      ['Tractor', 'tractor', 10], ['Tipo de suelo', 'tipo', 15], ['Condición de suelo', 'cond', 15], ['Recorrido', 'num', 9], ['Tramo', 'tramo', 9],
      ['Segundos', 'seg', 10, '0.0'], ['Metros', 'm', 10, M2], ['km/h', 'kmh', 9, K2], ['Tiempo (min:seg)', 'mmss', 10, MMSS],
      ['Pallets (fila de carga)', 'pallets', 10], ['Método de medición', 'metodo', 12], ['N° de puntos de la ruta', 'puntos', 10], ['Estado', 'estado', 12]];
    ws.columns = cols.map(function (c) { return { header: c[0], key: c[1], width: c[2], style: c[3] ? { numFmt: c[3] } : {} }; });
    var L = {};
    cols.forEach(function (c) { L[c[1]] = ws.getColumn(c[1]).letter; });
    var filasR = [];
    regs.forEach(function (r) {
      (porReg[r.id] || []).forEach(function (x) {
        var ruta = PBREP.json(x.ruta), met = PBREP.json(x.metodo);
        PBC.TRAMOS.forEach(function (t) {
          var tr = PBC.tramo(x, t);
          filasR.push({ codigo: r.codigo, fecha: PBREP.diaX(r.fecha), fundo: r.fundo, lote: r.lote, portabin: r.portabin, tractor: r.tractor,
            tipo: r.tipo_suelo, cond: r.condicion_suelo, num: x.numero, tramo: PBC.TXT[t],
            seg: tr.s === null ? null : Math.round(tr.s * 1000) / 1000, m: tr.m, pallets: t === 'carga' ? PBC.n(x.pallets) : null,
            metodo: met[t] || null, puntos: (ruta[t] || []).length || null, estado: tr.pendiente ? 'Pendiente' : 'Completo', _kmh: tr.kmh });
        });
      });
    });
    filasR.forEach(function (f, i) {
      var n = i + 2, kmh = f._kmh;
      delete f._kmh;
      ws.addRow(f);
      PBREP.fo(ws, L.kmh + n, 'IF(AND(N(' + L.seg + n + ')>0,N(' + L.m + n + ')>0),' + L.m + n + '/' + L.seg + n + '*3.6,"")', kmh);
      PBREP.fo(ws, L.mmss + n, 'IF(ISNUMBER(' + L.seg + n + '),' + L.seg + n + '/86400,"")', f.seg === null ? null : f.seg / 86400);
    });
    var cabR = ws.getRow(1);
    cabR.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cabR.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC98A2E' } };
    cabR.alignment = { vertical: 'middle', wrapText: true };
    cabR.height = 32;
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    ws.getColumn('kmh').font = { bold: true, color: { argb: 'FF2E7D32' } };
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };

    /* ============================== Resumen (fórmulas sobre Recorridos) ============================== */
    var rs = wb.addWorksheet('Resumen');
    wb.views = [{ activeTab: 0 }];
    var fin = Math.max(filasR.length, 1) + 1;
    var rg = function (k) { return "'Recorridos'!$" + L[k] + '$2:$' + L[k] + '$' + fin; };
    var fundos = [];
    regs.forEach(function (r) { if (r.fundo && fundos.indexOf(r.fundo) < 0) fundos.push(r.fundo); });
    fundos.sort(function (a, b) { return a.localeCompare(b, 'es'); });
    rs.getCell('A1').value = 'Velocidad del portabin (km/h) por tramo';
    rs.getCell('A1').font = { bold: true, size: 14 };
    rs.getCell('A2').value = 'Promedio de la columna km/h de la hoja Recorridos (solo tramos con metros y tiempo). Excel lo recalcula si se corrigen datos.';
    rs.getCell('A2').font = { italic: true, color: { argb: 'FF6E6155' } };
    var cabS = ['Tramo', 'km/h promedio', 'Tramos con dato', 'km/h mediana (Integra)'].concat(fundos.map(function (f) { return 'km/h · ' + f; }));
    cabS.forEach(function (t, i) { rs.getCell(4, i + 1).value = t; cabeza(rs.getCell(4, i + 1)); });
    rs.getRow(4).height = 32;
    var crit = function (t, f) { return rg('tramo') + ',"' + t + '"' + (f ? ',' + rg('fundo') + ',"' + f.replace(/"/g, '""') + '"' : ''); };
    var valores = function (t, f) {
      var l = filasR.filter(function (x) { return x.tramo === t && (!f || x.fundo === f) && x.seg > 0 && x.m > 0; }).map(function (x) { return x.m / x.seg * 3.6; });
      return { prom: PBC.prom(l), med: PBC.mediana(l), n: l.length };
    };
    PBC.TRAMOS.forEach(function (t, i) {
      var fila = 5 + i, txt = PBC.TXT[t], v = valores(txt);
      rs.getCell(fila, 1).value = txt;
      rs.getCell(fila, 1).font = { bold: true };
      PBREP.fo(rs, 'B' + fila, 'IFERROR(AVERAGEIFS(' + rg('kmh') + ',' + crit(txt) + '),"")', v.prom);
      PBREP.fo(rs, 'C' + fila, 'COUNTIFS(' + rg('kmh') + ',">0",' + crit(txt) + ')', v.n);
      rs.getCell(fila, 4).value = v.med;
      fundos.forEach(function (f, j) {
        var cell = rs.getCell(fila, 5 + j);
        PBREP.fo(rs, cell.address, 'IFERROR(AVERAGEIFS(' + rg('kmh') + ',' + crit(txt, f) + '),"")', valores(txt, f).prom);
      });
      for (var c = 1; c <= cabS.length; c++) {
        rs.getCell(fila, c).border = borde;
        if (c > 1 && c !== 3) rs.getCell(fila, c).numFmt = K2;
      }
    });
    // Recorridos y pallets por fundo
    var f0 = 10;
    ['Fundo', 'Recorridos', 'Pallets promedio por recorrido'].forEach(function (t, i) { rs.getCell(f0, i + 1).value = t; cabeza(rs.getCell(f0, i + 1)); });
    fundos.forEach(function (f, j) {
      var fila = f0 + 1 + j, crF = rg('fundo') + ',"' + f.replace(/"/g, '""') + '"';
      var filasF = filasR.filter(function (x) { return x.fundo === f && x.tramo === PBC.TXT.carga; });
      rs.getCell(fila, 1).value = f;
      PBREP.fo(rs, 'B' + fila, 'COUNTIFS(' + crF + ',' + rg('tramo') + ',"' + PBC.TXT.carga + '")', filasF.length);
      PBREP.fo(rs, 'C' + fila, 'IFERROR(AVERAGEIFS(' + rg('pallets') + ',' + crF + '),"")', PBC.prom(filasF.map(function (x) { return x.pallets; })));
      rs.getCell(fila, 3).numFmt = '0.0';
      for (var c = 1; c <= 3; c++) rs.getCell(fila, c).border = borde;
    });
    rs.getColumn(1).width = 16;
    for (var c = 2; c <= cabS.length; c++) rs.getColumn(c).width = 16;

    // Orden de pestañas: BD, Recorridos, Resumen (BD primero, como el Excel original).
    return wb.xlsx.writeBuffer();
  }).then(function (buf) {
    PBREP.descargar(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), PBREP.nombre('xlsx'));
    DR.toast('Excel descargado.', 'ok');
  });
};

/* ------------------------------------------------------------ GeoJSON */
/** FeatureCollection: una LineString por tramo con ruta dibujada (coordenadas [lng, lat]). */
PBREP.geojsonObj = function (D) {
  var regPorId = {};
  (D.registros || []).forEach(function (r) { regPorId[r.id] = r; });
  var feats = [];
  (D.recorridos || []).forEach(function (x) {
    var r = regPorId[x.registro_id];
    if (!r) return;
    var ruta = PBREP.json(x.ruta), met = PBREP.json(x.metodo);
    PBC.TRAMOS.forEach(function (t) {
      var pts = (ruta[t] || []).filter(function (p) { return p && PBC.n(p[0]) !== null && PBC.n(p[1]) !== null; });
      if (pts.length < 2) return;
      var tr = PBC.tramo(x, t);
      feats.push({ type: 'Feature',
        geometry: { type: 'LineString', coordinates: pts.map(function (p) { return [PBC.n(p[1]), PBC.n(p[0])]; }) },
        properties: { codigo: r.codigo, recorrido: x.numero, tramo: PBC.TXT[t], metros: tr.m,
          kmh: tr.kmh === null ? null : Math.round(tr.kmh * 100) / 100, segundos: tr.s === null ? null : Math.round(tr.s * 10) / 10,
          metros_ruta: Math.round(PBC.distancia(pts) * 100) / 100, metodo: met[t] || null,
          fecha: r.fecha, fundo: r.fundo, lote: r.lote, portabin: r.portabin, tractor: r.tractor,
          tipo_suelo: r.tipo_suelo, condicion_suelo: r.condicion_suelo } });
    });
  });
  return { type: 'FeatureCollection', features: feats };
};

PBREP.geojson = function (D) {
  var fc = PBREP.geojsonObj(D);
  if (!fc.features.length) return Promise.reject(new Error('No hay rutas dibujadas en los recorridos de este filtro.'));
  PBREP.descargar(new Blob([JSON.stringify(fc)], { type: 'application/geo+json' }), PBREP.nombre('geojson'));
  DR.toast('GeoJSON descargado: ' + fc.features.length + ' tramos.', 'ok');
  return Promise.resolve(fc);
};
