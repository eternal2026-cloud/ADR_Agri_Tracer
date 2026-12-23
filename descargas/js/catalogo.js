/* ============================================================================
 * catalogo.js — MÓDULOS Y PESTAÑAS DE «DESCARGAS»
 * Mismas pestañas y nombres que el Google Sheet (sync-sheets). Debe coincidir con CATALOGO de
 * supabase/functions/descargas/index.ts: al agregar una pestaña allá, agregarla aquí.
 * sinFecha: la pestaña no se filtra por fecha (lista vigente o resumen acumulado).
 * ==========================================================================*/
var CAT = {};

CAT.MODULOS = [
  { id: 'arandano', t: 'Arándano · Tiempos de ciclo', color: '#4B5FA8', pestanas: [
    { id: 'Ciclos_BD', t: 'Ciclos (BD)' },
    { id: 'Resumen_Semanal', t: 'Resumen semanal por fundo', sinFecha: true }] },
  { id: 'acp', t: 'Arándano Campo-Planta', color: '#0097CE', pestanas: [
    { id: 'ACP_BD', t: 'Ciclos campo-planta y % firmeza (BD)' }] },
  { id: 'uva', t: 'Uva · Tiempo de ciclo', color: '#7A3E8E', pestanas: [
    { id: 'UVA_Registros', t: 'Registros (como la APK, sin Casa Chica)' },
    { id: 'UVA_CasaChica', t: 'Casa Chica (su propia BD, 10 etapas)' },
    { id: 'UVA_Etapas', t: 'Etapas (todos los fundos)' }] },
  { id: 'top', t: 'Estudio de cosechador TOP', color: '#76B729', pestanas: [
    { id: 'TOP_Evaluaciones', t: 'Evaluaciones' },
    { id: 'TOP_Tiempos', t: 'Tiempos por actividad' },
    { id: 'TOP_Estandares', t: 'Verificación de estándares' },
    { id: 'TOP_REBA', t: 'REBA' },
    { id: 'TOP_Ergonomia', t: 'Checklist ergonómico' },
    { id: 'TOP_Encuesta', t: 'Encuesta' },
    { id: 'TOP_Propuestas', t: 'Propuestas de estándar', sinFecha: true }] },
  { id: 's5', t: 'Auditoría 5S', color: '#D9622B', pestanas: [
    { id: '5S_BD', t: 'BD por zona' },
    { id: '5S_Observaciones', t: 'Observaciones (con enlace a fotos)' },
    { id: '5S_Resumen', t: 'Resumen por auditoría' }] },
  { id: 'mp', t: 'Revisión plan de mantenimiento', color: '#5B9BD5', pestanas: [
    { id: 'PM_Revisiones', t: 'Revisiones' },
    { id: 'PM_Hallazgos', t: 'Hallazgos (con enlace a fotos)' },
    { id: 'PM_Resultados', t: 'Resultados por encargado' }] },
  { id: 'sci', t: 'Satisfacción del cliente interno', color: '#8FA35A', pestanas: [
    { id: 'SCI_BD', t: 'BD por ítem (Power BI)' },
    { id: 'SCI_Resultados', t: 'Resultados por encuesta' }] },
  { id: 'reub', t: 'Reubicación de personal', color: '#EF7C3B', pestanas: [
    { id: 'Personal_Reubicacion', t: 'Personal vigente', sinFecha: true },
    { id: 'Auditoria_Escaneos', t: 'Escaneos de fotocheck' }] }
];

/** Todas las pestañas, en el orden del Sheet. */
CAT.TODAS = CAT.MODULOS.reduce(function (l, m) { return l.concat(m.pestanas.map(function (p) { return p.id; })); }, []);

CAT.pestana = function (id) {
  for (var i = 0; i < CAT.MODULOS.length; i++) {
    for (var j = 0; j < CAT.MODULOS[i].pestanas.length; j++) if (CAT.MODULOS[i].pestanas[j].id === id) return CAT.MODULOS[i].pestanas[j];
  }
  return null;
};

/** Fechas relativas, como las variantes dinámicas de SAP (se calculan el día que se descarga). */
CAT.RELATIVOS = [
  { id: 'hoy', t: 'Hoy' },
  { id: 'ayer', t: 'Ayer' },
  { id: 'ultimos_7', t: 'Últimos 7 días' },
  { id: 'ultimos_30', t: 'Últimos 30 días' },
  { id: 'semana_actual', t: 'Semana actual (lunes a hoy)' },
  { id: 'semana_anterior', t: 'Semana anterior (lunes a domingo)' },
  { id: 'mes_actual', t: 'Mes actual' },
  { id: 'mes_anterior', t: 'Mes anterior' },
  { id: 'anio_actual', t: 'Año actual' }
];

/** 'YYYY-MM-DD' de hoy en Lima (la PC puede tener otra zona). */
CAT.hoyLima = function () {
  try { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch (e) { return new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10); }
};
CAT._d = function (s) { var p = s.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); };
CAT._s = function (d) { return d.toISOString().slice(0, 10); };
CAT._mas = function (s, dias) { var d = CAT._d(s); d.setUTCDate(d.getUTCDate() + dias); return CAT._s(d); };

/** { desde, hasta } de una fecha relativa (ambos incluidos). */
CAT.rangoRelativo = function (id, hoy) {
  hoy = hoy || CAT.hoyLima();
  var d = CAT._d(hoy), dow = (d.getUTCDay() + 6) % 7; // lunes = 0
  var y = d.getUTCFullYear(), m = d.getUTCMonth();
  switch (id) {
    case 'hoy': return { desde: hoy, hasta: hoy };
    case 'ayer': return { desde: CAT._mas(hoy, -1), hasta: CAT._mas(hoy, -1) };
    case 'ultimos_7': return { desde: CAT._mas(hoy, -6), hasta: hoy };
    case 'ultimos_30': return { desde: CAT._mas(hoy, -29), hasta: hoy };
    case 'semana_actual': return { desde: CAT._mas(hoy, -dow), hasta: hoy };
    case 'semana_anterior': return { desde: CAT._mas(hoy, -dow - 7), hasta: CAT._mas(hoy, -dow - 1) };
    case 'mes_actual': return { desde: CAT._s(new Date(Date.UTC(y, m, 1))), hasta: hoy };
    case 'mes_anterior': return { desde: CAT._s(new Date(Date.UTC(y, m - 1, 1))), hasta: CAT._s(new Date(Date.UTC(y, m, 0))) };
    case 'anio_actual': return { desde: y + '-01-01', hasta: hoy };
  }
  return { desde: null, hasta: null };
};

/** Rango efectivo de una configuración: { desde, hasta, texto }. */
CAT.rango = function (fechas) {
  var f = fechas || { modo: 'todo' };
  if (f.modo === 'rango') return { desde: f.desde || null, hasta: f.hasta || null, texto: (f.desde ? CAT.fechaTxt(f.desde) : 'inicio') + ' → ' + (f.hasta ? CAT.fechaTxt(f.hasta) : 'hoy') };
  if (f.modo === 'relativo') {
    var r = CAT.rangoRelativo(f.relativo), op = CAT.RELATIVOS.filter(function (x) { return x.id === f.relativo; })[0];
    return { desde: r.desde, hasta: r.hasta, texto: (op ? op.t : 'Relativo') + (r.desde ? ' (' + CAT.fechaTxt(r.desde) + ' → ' + CAT.fechaTxt(r.hasta) + ')' : '') };
  }
  return { desde: null, hasta: null, texto: 'Todo el histórico' };
};
CAT.fechaTxt = function (s) { var p = String(s || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(s || ''); };

/** Pestañas efectivas de una configuración (todo = las del Sheet). */
CAT.pestanasDe = function (cfg) {
  if (!cfg) return [];
  if (cfg.todo) return CAT.TODAS.slice();
  return CAT.TODAS.filter(function (id) { return (cfg.pestanas || []).indexOf(id) >= 0; });
};
