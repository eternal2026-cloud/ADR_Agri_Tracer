/* ============================================================================
 * excel.js — ARMA EL EXCEL DE «DESCARGAS» (ExcelJS, cargado bajo demanda)
 * XL.libro(R, meta) recibe la respuesta de la Edge Function `descargas`
 * ({ hojas: [{ titulo, valores, duraciones, formatos, anchos, sinFecha, filtros }], filas, avisos, fundos, plantas, … })
 * y devuelve un Blob .xlsx: primero la hoja «Info» y luego una hoja por pestaña, con el
 * mismo nombre, encabezados y orden de columnas que el Google Sheet.
 *   · Duraciones como número con formato [m]:ss (suman, promedian y pivotean). ×1440 = minutos.
 *   · Fechas/horas de Uva como números de fecha de Excel (dd/mm/yyyy, hh:mm:ss).
 *   · Fotos: celda «Ver foto» con hipervínculo (URL firmada, vence a los 7 días).
 *   · Encabezado fijo con autofiltro, en el color del Sheet.
 * ==========================================================================*/
var XL = {};

XL.FORMATO = { DATE: 'dd/mm/yyyy', TIME: 'hh:mm:ss', DATE_TIME: 'dd/mm/yyyy hh:mm:ss' };
XL.CAB = 'FF5C4736'; // mismo marrón del encabezado del Sheet

XL.lib = function () {
  return DR.cargarScript('../vendor/exceljs.min.js').then(function () {
    if (!window.ExcelJS) throw new Error('No se pudo cargar el generador de Excel. Revisa tu conexión.');
    return window.ExcelJS;
  });
};

/** Valor de la API → celda de Excel ('' queda vacía; { l: url } es una foto). */
XL.celda = function (v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'object' && v.l) return { text: 'Ver foto', hyperlink: v.l };
  return v;
};

XL.hoja = function (wb, h) {
  var cab = h.valores[0] || [], n = cab.length;
  var ws = wb.addWorksheet(h.titulo.substring(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
  var fmt = {};
  (h.duraciones || []).forEach(function (c) { fmt[c] = '[m]:ss'; });
  (h.formatos || []).forEach(function (x) { if (XL.FORMATO[x[1]]) fmt[x[0]] = XL.FORMATO[x[1]]; });
  var anchos = {};
  (h.anchos || []).forEach(function (x) { anchos[x[0]] = Math.round(x[1] / 7); });
  ws.columns = cab.map(function (t, i) {
    var col = { header: String(t), width: anchos[i] || Math.min(Math.max(String(t).length + 2, fmt[i] ? 11 : 10), 40) };
    if (fmt[i]) col.style = { numFmt: fmt[i] };
    return col;
  });
  var filas = new Array(h.valores.length - 1);
  for (var r = 1; r < h.valores.length; r++) {
    var src = h.valores[r], fila = new Array(n);
    for (var c = 0; c < n; c++) fila[c] = XL.celda(src[c]);
    filas[r - 1] = fila;
  }
  if (filas.length) ws.addRows(filas);
  var r1 = ws.getRow(1);
  r1.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  r1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.CAB } };
  r1.alignment = { vertical: 'middle' };
  r1.height = 20;
  if (n) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: n } };
  return ws;
};

/** Texto de los filtros de una hoja: qué se aplicó y qué no aplica (la pestaña no tiene esa columna). */
XL.filtrosHoja = function (R, h) {
  var fx = h.filtros, partes = [];
  var pidio = { fecha: !!(R.desde || R.hasta), fundo: !!(R.fundos || []).length, planta: !!(R.plantas || []).length };
  ['fecha', 'fundo', 'planta'].forEach(function (k) {
    if (!pidio[k]) return;
    var aplicado = fx ? !!fx[k] : (k === 'fecha' ? !h.sinFecha : false);
    partes.push(aplicado ? k + ': filtrado' : k + ': no aplica (sale completa)');
  });
  return partes.length ? partes.join(' · ') : 'sin filtros';
};

XL.listaFiltro = function (l) {
  return (l || []).length ? l.map(function (v) { return v === '' ? '(sin dato)' : v; }).join(', ') : 'Todos';
};

XL.info = function (wb, R, meta) {
  var ws = wb.addWorksheet('Info');
  ws.columns = [{ header: 'Dato', width: 42 }, { header: 'Valor', width: 90 }, { header: 'Filtros', width: 60 }];
  var fl = meta.filtros || {};
  var filas = [
    ['Generado (hora Lima)', R.generado_lima || ''],
    ['Descargado por', R.usuario || ''],
    ['Variante', meta.variante || '(sin guardar)'],
    ['Rango de fechas', meta.rangoTexto || (R.desde || R.hasta ? (R.desde || 'inicio') + ' → ' + (R.hasta || 'hoy') : 'Todo el histórico')],
    ['Fundos', XL.listaFiltro(R.fundos || fl.fundos)],
    ['Plantas', XL.listaFiltro(R.plantas || fl.plantas)],
    ['Filas en total', R.total || 0]
  ];
  (R.hojas || []).forEach(function (h) {
    filas.push(['Filas · ' + h.titulo, (R.filas || {})[h.titulo] || 0, XL.filtrosHoja(R, h)]);
  });
  (R.avisos || []).forEach(function (a) { filas.push(['Aviso', a]); });
  filas.push(['Tiempos', 'Las columnas (min:seg) son duraciones: se ven como minutos:segundos y suman/promedian como números. Para pasarlas a minutos con decimales, multiplica por 1440.']);
  filas.push(['Fotos', '«Ver foto» abre la foto en el navegador. El enlace vence 7 días después de la descarga: para verla más tarde, vuelve a descargar.']);
  filas.push(['Sin filtro de fecha', 'Resumen_Semanal, Personal_Reubicacion y TOP_Propuestas salen completas aunque elijas un rango.']);
  filas.push(['Fundo y planta', 'Se comparan sin distinguir mayúsculas, espacios ni tildes. Una pestaña sin columna de fundo o planta sale completa (ver columna «Filtros»). ' +
    'Con fundo elegido, Resumen_Semanal no trae «Total general» (mezcla todos los fundos). TOP: las hojas hijas siguen a las evaluaciones del fundo. ' +
    'PM_Resultados entra si alguna de sus plantas está elegida; PM_Revisiones no tiene planta.']);
  filas.push(['Origen', 'Integra · Descargas (mismas pestañas y columnas que el Google Sheet).']);
  filas.forEach(function (f) { ws.addRow(f[2] === undefined ? [f[0], f[1]] : [f[0], f[1], f[2]]); });
  var r1 = ws.getRow(1);
  r1.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  r1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.CAB } };
  ws.getColumn(2).alignment = { wrapText: true, vertical: 'top' };
  ws.getColumn(1).alignment = { vertical: 'top' };
  ws.getColumn(3).alignment = { wrapText: true, vertical: 'top' };
};

/** Libro completo → Blob. */
XL.libro = function (R, meta) {
  return XL.lib().then(function (ExcelJS) {
    var wb = new ExcelJS.Workbook();
    wb.creator = 'Integra · Don Ricardo';
    wb.created = new Date();
    XL.info(wb, R, meta || {});
    (R.hojas || []).forEach(function (h) { XL.hoja(wb, h); });
    return wb.xlsx.writeBuffer();
  }).then(function (buf) {
    return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  });
};

XL.guardar = function (blob, nombre) {
  var url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 8000);
};

/** Nombre del archivo: Integra_<variante o Descarga>_<fecha>.xlsx */
XL.nombre = function (variante) {
  var base = String(variante || 'Descarga').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').substring(0, 50) || 'Descarga';
  return 'Integra_' + base + '_' + CAT.hoyLima() + '.xlsx';
};
