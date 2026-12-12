/* ============================================================================
 * captura.js — CAPTURA DEL CICLO ARÁNDANO CAMPO-PLANTA (ciclos_cp, migración 0082)
 * Copia adaptada de ciclos/js/captura.js: mismo asistente por etapas, mismo botón «Ahora»,
 * segundos con − / +, avisos de horas fuera de orden, refresco cada 20 s y aviso de cambios
 * sin guardar. Aquí son 12 etapas (5 de Campo y 7 de Planta) hasta el inicio del
 * enfriamiento en túnel, que cierra el ciclo.
 * Fundo y lote se eligen del mapa de lotes (LOTES_GEO, mapa.js); la variedad se sugiere.
 * Cada tarjeta de la lista (en curso o cerrada) tiene «% firmeza» (rpc_firmeza_cp).
 * Cada guardado envía solo los campos que tocó la persona (no pisa lo de otra).
 * ==========================================================================*/

var OBS_CP = { clave: 'observacion', tipo: 'texto', label: 'Observación del ciclo' };
var DISENOS_CS = ['CS ANTIGUA', 'CS NUEVA'];

/** grupo: 'campo' | 'planta' (encabezados de la barra de etapas y de la tarjeta). */
var ETAPAS = [
  { id: 'cosecha', grupo: 'campo', titulo: 'Cosecha', corto: 'Cosecha', color: '#76B729', campoCierre: 'fin_cosecha', campos: [
    { clave: 'fundo', tipo: 'fundo', label: 'Fundo', requerido: true },
    { clave: 'lote', tipo: 'lote', label: 'Lote', medio: true },
    { clave: 'lider', tipo: 'texto', label: 'Líder de grupo', medio: true },
    { clave: 'variedad', tipo: 'lista', lista: 'variedad', label: 'Variedad' },
    { clave: 'calibre', tipo: 'lista', lista: 'calibre', label: 'Calibre' },
    { clave: 'presentacion', tipo: 'lista', lista: 'presentacion', label: 'Presentación' },
    { clave: 'diseno_cs', tipo: 'lista', fijas: DISENOS_CS, label: 'Diseño de C. Sombra' },
    { clave: 'fecha', tipo: 'fecha', label: 'Fecha', medio: true },
    { clave: 'inicio_cosecha', tipo: 'hora', label: 'Inicio cosecha' },
    { clave: 'fin_cosecha', tipo: 'hora', label: 'Fin cosecha' }
  ] },
  { id: 'jabero', grupo: 'campo', titulo: 'Jabero', corto: 'Jabero', color: '#EF7C3B', campoCierre: 'fin_jabero', campos: [
    { clave: 'inicio_jabero', tipo: 'hora', label: 'Inicio jabero' },
    { clave: 'fin_jabero', tipo: 'hora', label: 'Fin jabero' },
    { clave: 'num_jabas', tipo: 'numero', label: 'N° de jabas', medio: true }
  ] },
  { id: 'motocarga', grupo: 'campo', titulo: 'Motocarga', corto: 'Moto', color: '#0097CE', campoCierre: 'fin_carga_moto', campos: [
    { clave: 'hora_llegada_moto', tipo: 'hora', label: 'Llegada de motocarga' },
    { clave: 'inicio_carga_moto', tipo: 'hora', label: 'Inicio carga a motocarga' },
    { clave: 'fin_carga_moto', tipo: 'hora', label: 'Fin carga a motocarga' },
    { clave: 'placa', tipo: 'texto', label: 'Placa motocarga', medio: true, mayusculas: true }
  ] },
  { id: 'traslado_pdc', grupo: 'campo', titulo: 'Traslado a PDC', corto: 'Tras. PDC', color: '#76B729', campoCierre: 'fin_traslado_pdc', campos: [
    { clave: 'inicio_traslado_pdc', tipo: 'hora', label: 'Inicio traslado a PDC' },
    { clave: 'fin_traslado_pdc', tipo: 'hora', label: 'Fin traslado a PDC' }
  ] },
  { id: 'descarga_armado', grupo: 'campo', titulo: 'Descarga y armado', corto: 'Descarga', color: '#EF7C3B', campoCierre: 'fin_descarga_armado', campos: [
    { clave: 'inicio_descarga_armado', tipo: 'hora', label: 'Inicio descarga y armado' },
    { clave: 'fin_descarga_armado', tipo: 'hora', label: 'Fin descarga y armado' }
  ] },
  { id: 'traslado_pesado', grupo: 'planta', titulo: 'Traslado a pesado', corto: 'Tras. pesado', color: '#0097CE', campoCierre: 'fin_traslado_pesado', campos: [
    { clave: 'inicio_traslado_pesado', tipo: 'hora', label: 'Inicio traslado a pesado' },
    { clave: 'fin_traslado_pesado', tipo: 'hora', label: 'Fin traslado a pesado' }
  ] },
  { id: 'pesado', grupo: 'planta', titulo: 'Pesado', corto: 'Pesado', color: '#76B729', campoCierre: 'fin_pesado', campos: [
    { clave: 'inicio_pesado', tipo: 'hora', label: 'Inicio pesado' },
    { clave: 'fin_pesado', tipo: 'hora', label: 'Fin pesado' }
  ] },
  { id: 'traslado_gasif', grupo: 'planta', titulo: 'Traslado a gasificado', corto: 'Tras. gasif.', color: '#EF7C3B', campoCierre: 'fin_traslado_gasif', campos: [
    { clave: 'inicio_traslado_gasif', tipo: 'hora', label: 'Inicio traslado a gasificado' },
    { clave: 'fin_traslado_gasif', tipo: 'hora', label: 'Fin traslado a gasificado' }
  ] },
  { id: 'gasificado', grupo: 'planta', titulo: 'Gasificado', corto: 'Gasificado', color: '#0097CE', campoCierre: 'fin_gasificado', campos: [
    { clave: 'inicio_gasificado', tipo: 'hora', label: 'Inicio gasificado' },
    { clave: 'fin_gasificado', tipo: 'hora', label: 'Fin gasificado' }
  ] },
  { id: 'traslado_antecamara', grupo: 'planta', titulo: 'Traslado a antecámara', corto: 'Tras. antec.', color: '#76B729', campoCierre: 'fin_traslado_antecamara', campos: [
    { clave: 'inicio_traslado_antecamara', tipo: 'hora', label: 'Inicio traslado a antecámara' },
    { clave: 'fin_traslado_antecamara', tipo: 'hora', label: 'Fin traslado a antecámara' }
  ] },
  { id: 'traslado_tunel', grupo: 'planta', titulo: 'Traslado a túnel', corto: 'Tras. túnel', color: '#EF7C3B', campoCierre: 'fin_traslado_tunel', campos: [
    { clave: 'inicio_traslado_tunel', tipo: 'hora', label: 'Inicio traslado a túnel' },
    { clave: 'fin_traslado_tunel', tipo: 'hora', label: 'Fin traslado a túnel' }
  ] },
  { id: 'enfriamiento_tunel', grupo: 'planta', titulo: 'Enfriamiento en túnel', corto: 'Túnel', color: '#D9622B', campoCierre: 'inicio_enfriamiento_tunel', campos: [
    { clave: 'inicio_enfriamiento_tunel', tipo: 'hora', label: 'Inicio enfriamiento en túnel' }
  ] }
];
// La observación (una sola columna) se puede escribir o corregir en cualquier etapa.
ETAPAS.forEach(function (e) { e.campos.push(OBS_CP); });
var N_CAMPO = ETAPAS.filter(function (e) { return e.grupo === 'campo'; }).length;

/** Tramos (minutos, los calcula el trigger) en el orden del Excel. espera: el producto está detenido. */
var CAMPOS_CP = [
  { clave: 't_cosecha', titulo: 'Cosecha', corto: 'Cosecha' },
  { clave: 't_espera_jabero', espera: true, titulo: 'Espera jabero', corto: 'Esp. jabero' },
  { clave: 't_jabero', titulo: 'Jabero', corto: 'Jabero' },
  { clave: 't_estadia_cs', espera: true, titulo: 'Estadía C. Sombra', corto: 'Estadía C.S.' },
  { clave: 't_carga_moto', titulo: 'Carga motocarga', corto: 'Carga moto' },
  { clave: 't_espera_traslado', espera: true, titulo: 'Espera traslado a PDC', corto: 'Esp. tras. PDC' },
  { clave: 't_traslado_pdc', titulo: 'Traslado a PDC', corto: 'Traslado PDC' },
  { clave: 't_espera_descarga', espera: true, titulo: 'Espera descarga/armado', corto: 'Esp. descarga' },
  { clave: 't_descarga_armado', titulo: 'Descarga y armado', corto: 'Descarga' },
  { clave: 't_espera_traslado_pesado', espera: true, titulo: 'Espera traslado a pesado', corto: 'Esp. tras. pesado' },
  { clave: 't_traslado_pesado', titulo: 'Traslado a pesado', corto: 'Tras. pesado' },
  { clave: 't_espera_pesado', espera: true, titulo: 'Espera pesado', corto: 'Esp. pesado' },
  { clave: 't_pesado', titulo: 'Pesado', corto: 'Pesado' },
  { clave: 't_espera_traslado_gasif', espera: true, titulo: 'Espera traslado a gasificado', corto: 'Esp. tras. gasif.' },
  { clave: 't_traslado_gasif', titulo: 'Traslado a gasificado', corto: 'Tras. gasif.' },
  { clave: 't_espera_gasificado', espera: true, titulo: 'Espera gasificado', corto: 'Esp. gasif.' },
  { clave: 't_gasificado', titulo: 'Gasificado', corto: 'Gasificado' },
  { clave: 't_espera_traslado_antecamara', espera: true, titulo: 'Espera traslado a antecámara', corto: 'Esp. tras. antec.' },
  { clave: 't_traslado_antecamara', titulo: 'Traslado a antecámara', corto: 'Tras. antec.' },
  { clave: 't_estadia_antecamara', espera: true, titulo: 'Estadía en antecámara', corto: 'Estadía antec.' },
  { clave: 't_traslado_tunel', titulo: 'Traslado a túnel', corto: 'Tras. túnel' },
  { clave: 't_espera_enfriamiento', espera: true, titulo: 'Espera enfriamiento', corto: 'Esp. enfriam.' }
];

/** Orden cronológico esperado (la llegada de la moto se valida aparte). */
var CADENA_HORAS = [];
ETAPAS.forEach(function (e) { e.campos.forEach(function (c) { if (c.tipo === 'hora' && c.clave !== 'hora_llegada_moto') CADENA_HORAS.push(c.clave); }); });
var ETIQUETA_HORA = {};
ETAPAS.forEach(function (e) { e.campos.forEach(function (c) { if (c.tipo === 'hora') ETIQUETA_HORA[c.clave] = c.label; }); });

var CAPTURA = {
  TABLA: 'ciclos_cp',
  listas: { fundo: [], variedad: [], calibre: [], presentacion: [] }, listasCargadas: false,
  vista: 'lista', fila: null, borrador: null, etapaIdx: 0,
  sucio: false, guardando: false, insistir: false, cambiados: {},
  abiertos: [], cerrados: [], filtro: '', _pct: 0, _timer: null,
  dia: null, fundoFiltro: ''
};

/* ------------------------------------------------ fundos asignados al usuario ([] = todos) */
CAPTURA.misFundos = function () {
  if (AT.esAdmin() || !AT.perfil) return [];
  return (AT.perfil.fundos || []).filter(Boolean);
};
CAPTURA.fundoPermitido = function (f) {
  var m = CAPTURA.misFundos();
  return !m.length || m.indexOf(f) > -1;
};
/** Fundos para elegir: los del mapa de lotes que el usuario tiene asignados (y sus fundos asignados sin polígonos). */
CAPTURA.fundosElegibles = function () {
  var geo = LOTES_GEO.fundos(), m = CAPTURA.misFundos();
  if (!m.length) return geo;
  return geo.filter(function (f) { return m.indexOf(f) > -1; }).concat(m.filter(function (f) { return geo.indexOf(f) < 0; }));
};
CAPTURA.opciones = function (c) {
  if (c.fijas) return c.fijas.slice();
  if (c.tipo === 'fundo') return CAPTURA.fundosElegibles();
  return (CAPTURA.listas[c.lista] || []).slice();
};

/* ------------------------------------------------ fechas (hora local del celular) */
CAPTURA.pad = function (n) { return (n < 10 ? '0' : '') + n; };
CAPTURA.localDe = function (d) {
  var p = CAPTURA.pad;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
};
CAPTURA.ahoraLocal = function () { return CAPTURA.localDe(new Date()); };
CAPTURA.hoyLocal = function () { return CAPTURA.ahoraLocal().substring(0, 10); };
CAPTURA.aIso = function (v) { if (!v) return null; var d = new Date(v); return isNaN(d.getTime()) ? null : d.toISOString(); };
CAPTURA.aLocal = function (iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d.getTime()) ? '' : CAPTURA.localDe(d); };
CAPTURA.horaCorta = function (local) {
  if (!local) return '—';
  var h = local.substring(11, local.length >= 19 ? 19 : 16);
  return local.substring(0, 10) === CAPTURA.hoyLocal() ? h : local.substring(8, 10) + '/' + local.substring(5, 7) + ' ' + h;
};
CAPTURA.horaPrevia = function (clave) {
  var i = CADENA_HORAS.indexOf(clave);
  return i > 0 ? CADENA_HORAS[i - 1] : null;
};
CAPTURA.durTxt = function (clave, desde, hasta) {
  if (!desde || !hasta) return '';
  var ms = new Date(hasta).getTime() - new Date(desde).getTime();
  if (isNaN(ms) || ms < 0) return '';
  return (/^fin_/.test(clave) ? 'Duró ' : 'Esperó ') + UI.dur(ms / 60000);
};
/** «85.3%» (o '' sin dato). */
CAPTURA.pctTxt = function (v) { return v === null || v === undefined || v === '' ? '' : DR.num(v, 1) + '%'; };

/* ------------------------------------------------ preferencias del celular */
CAPTURA.PREF = 'integra.cp.captura.preferencias';
CAPTURA.PREF_FUNDO = 'integra.cp.captura.filtroFundo';
CAPTURA.leerPrefs = function () { try { return JSON.parse(localStorage.getItem(CAPTURA.PREF) || '{}') || {}; } catch (e) { return {}; } };
CAPTURA.guardarPrefs = function (v) {
  try { localStorage.setItem(CAPTURA.PREF, JSON.stringify({ fundo: v.fundo, lider: v.lider, calibre: v.calibre, presentacion: v.presentacion, diseno_cs: v.diseno_cs })); } catch (e) { /* sin almacenamiento */ }
};

CAPTURA.cargarListas = function () {
  return Promise.all([
    sb.from('listas_maestras').select('tipo,valor').eq('activo', true).order('orden').order('valor'),
    LOTES_GEO.cargar()
  ]).then(function (r) {
    if (r[0].error) throw new Error(r[0].error.message);
    var m = { fundo: [], variedad: [], calibre: [], presentacion: [] };
    (r[0].data || []).forEach(function (f) { if (!m[f.tipo]) m[f.tipo] = []; m[f.tipo].push(f.valor); });
    CAPTURA.listas = m;
    CAPTURA.listasCargadas = true;
  });
};

CAPTURA.proximaIdx = function (fila) {
  for (var i = 0; i < ETAPAS.length; i++) if (!fila || !fila[ETAPAS[i].campoCierre]) return i;
  return -1;
};

CAPTURA.puedeSalir = function () {
  if (CAPTURA.vista !== 'ciclo' || !CAPTURA.sucio) return true;
  return window.confirm('Tienes cambios sin guardar en esta etapa. ¿Salir sin guardarlos?');
};

window.addEventListener('beforeunload', function (e) {
  if (CAPTURA.vista === 'ciclo' && CAPTURA.sucio) { e.preventDefault(); e.returnValue = ''; }
});

/** Guía corta y plegable (se usa en captura y en cada pestaña del resumen). */
CAPTURA.guia = function (lineas) {
  return '<details class="cp-guia entra"><summary>' + DR.ICONOS.chevron + '<span>¿Cómo se usa?</span></summary><ul>' +
    lineas.map(function (l) { return '<li>' + l + '</li>'; }).join('') + '</ul></details>';
};

/* ============================================================ LISTA DE CICLOS */
VISTAS.captura = function (cont) {
  if (!AT.puedeCapturar()) {
    cont.innerHTML = UI.encabezado('Toma de tiempos · Arándano Campo-Planta', 'Captura de datos', '') +
      UI.panel('Sin permiso', '', '<div class="aviso alerta">Tu cuenta no tiene permiso de captura. Pide a un administrador que te lo habilite.</div>');
    DR.entrarPaneles('#contenido');
    return;
  }
  var listo = CAPTURA.listasCargadas ? Promise.resolve() : CAPTURA.cargarListas();
  listo.then(function () { return CAPTURA.diaInicial(); }).then(function () { CAPTURA.pintarLista(); CAPTURA.iniciarRefresco(); }).catch(function (e) { UI.error(cont, e); });
};

CAPTURA.traerCiclo = function (codigo) {
  return sb.from(CAPTURA.TABLA).select('*').eq('codigo', codigo).maybeSingle().then(function (r) {
    if (r.error) throw new Error(r.error.message);
    return r.data;
  });
};

CAPTURA.recordar = function (fila) {
  var fuera = function (f) { return f.codigo !== fila.codigo; };
  CAPTURA.abiertos = CAPTURA.abiertos.filter(fuera);
  CAPTURA.cerrados = CAPTURA.cerrados.filter(fuera);
  if (fila.cerrado) CAPTURA.cerrados.unshift(fila); else CAPTURA.abiertos.unshift(fila);
};

CAPTURA.iniciarRefresco = function () {
  if (CAPTURA._timer) return;
  var ocupado = false;
  var tic = function () {
    if (ocupado || DR.vista !== 'captura' || document.visibilityState !== 'visible' || CAPTURA.guardando || DR.$('#hoja:not(.oculto)')) return;
    ocupado = true;
    var p;
    if (CAPTURA.vista === 'lista' && DR.$('#listaCiclos') && !DR.$('.cc-rapido.cargando')) {
      p = CAPTURA.cargarCiclos().then(function () { if (CAPTURA.vista === 'lista') CAPTURA.pintarTarjetas(false); });
    } else if (CAPTURA.vista === 'ciclo' && CAPTURA.fila && !CAPTURA.sucio) {
      var codigo = CAPTURA.fila.codigo;
      p = CAPTURA.traerCiclo(codigo).then(function (f) {
        if (!f || CAPTURA.vista !== 'ciclo' || !CAPTURA.fila || CAPTURA.fila.codigo !== codigo || CAPTURA.sucio || CAPTURA.guardando) return;
        if (f.actualizado_en === CAPTURA.fila.actualizado_en) return;
        CAPTURA.fila = f;
        CAPTURA.recordar(f);
        CAPTURA.pintarCiclo(0);
        if (!AT.perfil || f.actualizado_por !== AT.perfil.id) DR.toast('Otra persona registró datos en ' + f.codigo + '. Pantalla actualizada.', 'info');
      });
    }
    Promise.resolve(p).catch(function () { /* sin señal: se reintenta */ })
      .then(function () { ocupado = false; });
  };
  CAPTURA._timer = setInterval(tic, 20000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') tic(); });
};

CAPTURA.pintarLista = function () {
  var cont = DR.$('#contenido');
  CAPTURA.vista = 'lista'; CAPTURA.fila = null; CAPTURA.sucio = false; CAPTURA.insistir = false;
  CAPTURA.quitarBarra();
  cont.scrollTop = 0;
  var fundos = CAPTURA.fundosElegibles();
  if (CAPTURA.fundoFiltro && fundos.indexOf(CAPTURA.fundoFiltro) < 0) fundos.unshift(CAPTURA.fundoFiltro);
  cont.innerHTML = UI.encabezado('Arándano Campo-Planta', 'Ciclos campo-planta', 'Desde la cosecha hasta que el producto entra al túnel de enfriamiento.') +
    CAPTURA.guia([
      'Toca <b>Iniciar nuevo ciclo</b>, elige fundo y lote, y marca cada hora con <b>Ahora</b>. Se guarda solo.',
      'Hay 12 etapas: 5 de <b>Campo</b> (cosecha a descarga) y 7 de <b>Planta</b> (pesado, gasificado, antecámara y túnel).',
      'Para seguir un ciclo sin entrar, usa <b>Marcar … ahora</b> en su tarjeta. Otra persona puede continuarlo en planta.',
      'Cuando tengas el resultado de laboratorio, toca <b>% firmeza</b> en la tarjeta del ciclo (aunque ya esté cerrado).'
    ]) +
    '<button class="btn verde grande entra" id="btnNuevoCiclo" type="button">' + DR.ICONOS.mas + '<span>Iniciar nuevo ciclo</span></button>' +
    '<div class="buscador entra" style="margin-top:16px">' + DR.ICONOS.lupa +
    '<input id="inpFiltroCiclos" type="search" placeholder="Buscar código, placa, fundo, lote o líder…" autocomplete="off" value="' + DR.esc(CAPTURA.filtro) + '"></div>' +
    '<div class="filtros-captura entra">' +
      '<div class="campo"><label for="inpDia">Día</label><div class="fc-dia"><input id="inpDia" type="date" value="' + DR.esc(CAPTURA.dia || '') + '">' +
      '<button type="button" class="btn sec chico" id="btnDiaHoy">Hoy</button><button type="button" class="btn sec chico" id="btnDiaTodos">Todos</button></div></div>' +
      '<div class="campo"><label for="selFundo">Fundo</label><select id="selFundo"><option value="">Todos los fundos</option>' +
      fundos.map(function (f) { return '<option value="' + DR.esc(f) + '"' + (f === CAPTURA.fundoFiltro ? ' selected' : '') + '>' + DR.esc(f) + '</option>'; }).join('') + '</select></div>' +
    '</div>' +
    (CAPTURA.misFundos().length ? '<div class="aviso-fundos entra">Tus fundos: <b>' + CAPTURA.misFundos().map(DR.esc).join(' · ') + '</b></div>' : '') +
    '<div id="listaCiclos"><div class="vacio">Cargando ciclos…</div></div>';
  DR.entrarPaneles('#contenido');

  DR.$('#btnNuevoCiclo').onclick = function () { DR.desbloquearAudio(); CAPTURA.nuevoCiclo(); };
  DR.$('#inpFiltroCiclos').oninput = function () { CAPTURA.filtro = this.value; CAPTURA.pintarTarjetas(false); };
  var cambiarDia = function (dia) {
    CAPTURA.dia = dia || '';
    DR.$('#inpDia').value = CAPTURA.dia;
    DR.$('#listaCiclos').innerHTML = '<div class="vacio">Cargando ciclos…</div>';
    CAPTURA.cargarCiclos().then(function () { CAPTURA.pintarTarjetas(true); }).catch(function (e) { DR.toast(e.message, 'error'); });
  };
  DR.$('#inpDia').onchange = function () { cambiarDia(this.value); };
  DR.$('#btnDiaHoy').onclick = function () { cambiarDia(CAPTURA.hoyLocal()); };
  DR.$('#btnDiaTodos').onclick = function () { cambiarDia(''); };
  DR.$('#selFundo').onchange = function () {
    CAPTURA.fundoFiltro = this.value;
    try { localStorage.setItem(CAPTURA.PREF_FUNDO, this.value); } catch (e) { /* sin almacenamiento */ }
    CAPTURA.pintarTarjetas(true);
  };

  CAPTURA.cargarCiclos().then(function () { CAPTURA.pintarTarjetas(true); }).catch(function (e) {
    var l = DR.$('#listaCiclos');
    if (l) l.innerHTML = '<div class="aviso alerta">' + DR.esc(e.message) + '</div>';
  });
};

CAPTURA.diaInicial = function () {
  if (CAPTURA.dia !== null) return Promise.resolve();
  try { CAPTURA.fundoFiltro = localStorage.getItem(CAPTURA.PREF_FUNDO) || ''; } catch (e) { /* sin almacenamiento */ }
  if (CAPTURA.fundoFiltro && !CAPTURA.fundoPermitido(CAPTURA.fundoFiltro)) CAPTURA.fundoFiltro = '';
  var hoy = CAPTURA.hoyLocal(), m = CAPTURA.misFundos();
  var q = sb.from(CAPTURA.TABLA).select('id', { count: 'exact', head: true }).eq('origen', 'app').eq('fecha', hoy);
  if (m.length) q = q.in('fundo', m);
  return q.then(function (r) { CAPTURA.dia = !r.error && r.count ? hoy : ''; }).catch(function () { CAPTURA.dia = ''; });
};

CAPTURA.cargarCiclos = function () {
  // Cerrados de 72 h (no 36 como en ciclos): la firmeza llega del laboratorio uno o dos días después.
  var desde = new Date(Date.now() - 72 * 3600 * 1000).toISOString(), m = CAPTURA.misFundos();
  var q1 = sb.from(CAPTURA.TABLA).select('*').eq('origen', 'app').eq('cerrado', false);
  var q2 = sb.from(CAPTURA.TABLA).select('*').eq('origen', 'app').eq('cerrado', true);
  q2 = CAPTURA.dia ? q2.eq('fecha', CAPTURA.dia) : q2.gte('actualizado_en', desde);
  if (m.length) { q1 = q1.in('fundo', m); q2 = q2.in('fundo', m); }
  return Promise.all([
    q1.order('actualizado_en', { ascending: false }).limit(200),
    q2.order('actualizado_en', { ascending: false }).limit(CAPTURA.dia ? 300 : 20)
  ]).then(function (r) {
    if (r[0].error) throw new Error(r[0].error.message);
    CAPTURA.abiertos = r[0].data || [];
    CAPTURA.cerrados = r[1].error ? [] : (r[1].data || []);
  });
};

CAPTURA.tarjetaHtml = function (f) {
  var idx = CAPTURA.proximaIdx(f), et = idx > -1 ? ETAPAS[idx] : null;
  var segmentos = ETAPAS.map(function (e, i) {
    return '<i class="' + (f[e.campoCierre] ? 'hecho' : (i === idx ? 'actual' : '')) + '" style="--c:' + e.color + '"></i>';
  }).join('');
  var sub = [f.fundo, f.lote ? 'Lote ' + f.lote : '', f.presentacion, f.diseno_cs].filter(Boolean).map(DR.esc).join(' · ');
  var pie = et
    ? '<span>' + (et.grupo === 'campo' ? 'Campo' : 'Planta') + ' · etapa ' + (idx + 1) + ' de ' + ETAPAS.length + ' · Siguiente: <b>' + et.titulo + '</b></span>'
    : '<span><b>Cerrado</b> · ' + (f.t_ciclo_total !== null && f.t_ciclo_total !== undefined ? UI.mmss(f.t_ciclo_total) + ' min:seg (' + DR.num(f.t_ciclo_total / 60, 2) + ' h)' : 'ver detalle') + '</span>';
  var sig = CAPTURA.siguienteHora(f), color = et ? et.color : '#76B729';
  var placa = String(f.placa || '').trim(), pct = CAPTURA.pctTxt(f.firmeza_pct);
  return '<div class="ciclo-item con-rapido entra" style="--c:' + color + '">' +
    '<button type="button" class="ciclo-card" data-codigo="' + DR.esc(f.codigo) + '">' +
    '<div class="cc-top' + (placa ? ' con-placa' : '') + '"><span class="cc-id">' + (placa ? '<span class="cc-placa">' + DR.esc(placa) + '</span>' : '') +
      '<span class="cc-codigo">' + DR.esc(f.codigo) + '</span></span><span class="cc-hace">' + DR.hace(f.actualizado_en) + '</span></div>' +
    '<div class="cc-sub">' + (sub || '&nbsp;') + '</div>' +
    '<div class="cp-etq-grupos"><span>Campo</span><span>Planta</span></div>' +
    '<div class="cc-pasos doce">' + segmentos + '</div>' +
    '<div class="cc-sig">' + pie + DR.ICONOS.chevron + '</div></button>' +
    '<div class="cp-acc">' +
    (sig ? '<button type="button" class="cc-rapido" data-rapido="' + DR.esc(f.codigo) + '">' + DR.ICONOS.reloj +
      '<span>Marcar <b>' + DR.esc(CAPTURA.minus(sig.campo.label)) + '</b> ahora</span></button>' : '') +
    '<button type="button" class="cp-firmeza' + (pct ? ' con-valor' : '') + '" data-firmeza="' + DR.esc(f.codigo) + '" aria-label="Registrar % de firmeza de ' + DR.esc(f.codigo) + '">' +
      (pct ? '<b>' + pct + '</b><small>firmeza</small>' : '<b>%</b><small>firmeza</small>') + '</button>' +
    '</div></div>';
};

CAPTURA.siguienteHora = function (f) {
  if (!f || f.cerrado) return null;
  var idx = CAPTURA.proximaIdx(f);
  if (idx < 0) return null;
  var c = ETAPAS[idx].campos.filter(function (x) { return x.tipo === 'hora' && !f[x.clave]; })[0];
  return c ? { etapa: ETAPAS[idx], campo: c } : null;
};

CAPTURA.marcarRapido = function (btn, codigo) {
  var f = CAPTURA.abiertos.filter(function (x) { return x.codigo === codigo; })[0], sig = CAPTURA.siguienteHora(f);
  if (!sig) return;
  var datos = {}, ahora = new Date();
  datos[sig.campo.clave] = ahora.toISOString();
  btn.disabled = true;
  btn.classList.add('cargando');
  DR.vibrar(25);
  CAPTURA.traerCiclo(codigo).then(function (actual) {
    if (!actual) throw new Error('El ciclo ' + codigo + ' ya no existe.');
    if (actual[sig.campo.clave]) return { fila: actual, yaEstaba: true };
    return AT.rpc('rpc_agregar_etapa_cp', { p_codigo: codigo, p_etapa: sig.etapa.id, p_datos: datos }).then(function (fila) { return { fila: fila }; });
  }).then(function (r) {
    CAPTURA.recordar(r.fila);
    if (r.yaEstaba) DR.toast(codigo + ': otra persona ya marcó «' + sig.campo.label + '». Lista actualizada.', 'info');
    else {
      DR.sonar(true);
      var previa = CAPTURA.horaPrevia(sig.campo.clave), dur = previa ? CAPTURA.durTxt(sig.campo.clave, r.fila[previa], ahora) : '';
      DR.toast(codigo + ' · ' + sig.campo.label + ' ' + CAPTURA.horaCorta(CAPTURA.localDe(ahora)) + ' guardado' + (dur ? ' · ' + dur.toLowerCase() : '') + '.');
    }
    CAPTURA.pintarTarjetas(false);
  }).catch(function (e) {
    btn.disabled = false;
    btn.classList.remove('cargando');
    DR.vibrar([60, 40, 60]);
    DR.toast('No se guardó: ' + e.message, 'error');
  });
};

CAPTURA.pintarTarjetas = function (animar) {
  var cont = DR.$('#listaCiclos');
  if (!cont) return;
  var q = CAPTURA.filtro.trim().toLowerCase();
  var coincide = function (f) {
    if (CAPTURA.fundoFiltro && f.fundo !== CAPTURA.fundoFiltro) return false;
    if (CAPTURA.dia && f.fecha !== CAPTURA.dia) return false;
    return !q || [f.codigo, f.placa, f.fundo, f.lote, f.lider].some(function (v) { return String(v || '').toLowerCase().indexOf(q) > -1; });
  };
  var abiertos = CAPTURA.abiertos.filter(coincide), cerrados = CAPTURA.cerrados.filter(coincide);
  var filtrado = q || CAPTURA.fundoFiltro || CAPTURA.dia;

  var h = '<div class="conteo">En curso · ' + abiertos.length + '</div>';
  h += abiertos.length ? abiertos.map(CAPTURA.tarjetaHtml).join('')
    : '<div class="vacio">' + (filtrado ? 'Ningún ciclo en curso con estos filtros.' : 'No hay ciclos en curso. Inicia uno con el botón verde.') + '</div>';
  if (cerrados.length) h += '<div class="conteo" style="margin-top:18px">' + (CAPTURA.dia ? 'Cerrados' : 'Cerrados recientemente') + ' · ' + cerrados.length + '</div>' + cerrados.map(CAPTURA.tarjetaHtml).join('');
  h += '<div class="acciones" style="justify-content:center"><button type="button" class="btn sec chico" id="btnRecargarCiclos">Actualizar lista</button></div>';
  cont.innerHTML = h;

  var buscar = function (codigo) { return CAPTURA.abiertos.concat(CAPTURA.cerrados).filter(function (f) { return f.codigo === codigo; })[0]; };
  DR.$$('.ciclo-card', cont).forEach(function (b) {
    b.onclick = function () {
      DR.desbloquearAudio();
      var fila = buscar(this.getAttribute('data-codigo'));
      if (fila) CAPTURA.abrirCiclo(fila);
    };
  });
  DR.$$('.cc-rapido', cont).forEach(function (b) {
    b.onclick = function () { DR.desbloquearAudio(); CAPTURA.marcarRapido(this, this.getAttribute('data-rapido')); };
  });
  DR.$$('[data-firmeza]', cont).forEach(function (b) {
    b.onclick = function () {
      var fila = buscar(this.getAttribute('data-firmeza'));
      if (fila) CAPTURA.abrirFirmeza(fila, function () { CAPTURA.pintarTarjetas(false); });
    };
  });
  DR.$('#btnRecargarCiclos').onclick = function () {
    this.disabled = true;
    CAPTURA.cargarCiclos().then(function () { CAPTURA.pintarTarjetas(true); DR.toast('Lista actualizada.', 'info'); })
      .catch(function (e) { DR.toast(e.message, 'error'); });
  };
  if (animar) DR.entrarPaneles('#listaCiclos');
  else DR.$$('.entra', cont).forEach(function (n) { n.style.opacity = 1; n.style.transform = 'none'; });
};

/** Etiqueta en minúscula sin tocar siglas: «Inicio traslado a PDC» → «inicio traslado a PDC». */
CAPTURA.minus = function (t) { return String(t || '').split(" ").map(function (w) { return w.length > 1 && w === w.toUpperCase() ? w : w.toLowerCase(); }).join(" "); };

/* ============================================================ % FIRMEZA (rpc_firmeza_cp) */
CAPTURA.abrirFirmeza = function (fila, despues) {
  var v = fila.firmeza_pct, hay = v !== null && v !== undefined;
  var sub = [fila.fundo, fila.lote ? 'Lote ' + fila.lote : '', fila.fecha].filter(Boolean).map(DR.esc).join(' · ');
  UI.abrirHoja('<div class="asa"></div>' +
    '<div class="res-nombre">% firmeza · ' + DR.esc(fila.codigo) + '</div><div class="res-dni">' + sub + '</div>' +
    '<div class="campo" style="margin-top:14px"><label for="inpFirmeza">Porcentaje de bayas firmes (0 a 100, un decimal)</label>' +
    '<div class="cp-pct"><input id="inpFirmeza" type="text" inputmode="decimal" maxlength="6" value="' + (hay ? DR.esc(String(Number(v))) : '') + '" placeholder="Ej. 72,9" autocomplete="off"><span>%</span></div></div>' +
    '<div class="aviso oculto" id="firmezaAviso" style="margin-top:10px"></div>' +
    '<div class="acciones">' +
      '<button type="button" class="btn sec" id="btnFirmezaCancelar" style="flex:1">Cancelar</button>' +
      (hay ? '<button type="button" class="btn sec" id="btnFirmezaBorrar" style="flex:1">Quitar</button>' : '') +
      '<button type="button" class="btn verde" id="btnFirmezaGuardar" style="flex:1">Guardar</button></div>');
  var inp = DR.$('#inpFirmeza');
  setTimeout(function () { try { inp.focus(); } catch (e) { /* nada */ } }, 350);
  var enviar = function (pct, btn) {
    btn.disabled = true;
    AT.rpc('rpc_firmeza_cp', { p_codigo: fila.codigo, p_pct: pct }).then(function (nueva) {
      UI.cerrarHoja();
      if (nueva && nueva.codigo) { CAPTURA.recordar(nueva); if (CAPTURA.fila && CAPTURA.fila.codigo === nueva.codigo) CAPTURA.fila = nueva; }
      DR.vibrar(30);
      DR.toast(fila.codigo + (pct === null ? ': firmeza quitada.' : ': firmeza ' + CAPTURA.pctTxt(pct) + ' guardada.'));
      if (despues) despues(nueva || fila);
    }).catch(function (e) { btn.disabled = false; DR.toast('No se guardó: ' + e.message, 'error'); });
  };
  DR.$('#btnFirmezaCancelar').onclick = UI.cerrarHoja;
  if (DR.$('#btnFirmezaBorrar')) DR.$('#btnFirmezaBorrar').onclick = function () { enviar(null, this); };
  DR.$('#btnFirmezaGuardar').onclick = function () {
    var txt = String(inp.value || '').replace(',', '.').trim(), n = Number(txt), av = DR.$('#firmezaAviso');
    // Campo de texto (no number): con type=number el navegador borra la coma y «72,9» llegaba como 729.
    var mal = txt === '' || !/^\d{1,3}(\.\d+)?$/.test(txt) || isNaN(n) || n < 0 || n > 100;
    if (mal || (n > 0 && n < 1)) {
      av.textContent = mal ? 'Escribe un número entre 0 y 100 (por ejemplo 72,9).'
        : 'Escribe el porcentaje, no la fracción: 0,729 es 72,9 %.';
      av.classList.remove('oculto');
      DR.vibrar([30, 40, 30]);
      return;
    }
    enviar(Math.round(n * 10) / 10, this);
  };
  inp.onkeydown = function (ev) { if (ev.key === 'Enter') DR.$('#btnFirmezaGuardar').click(); };
};

/* ============================================================ ASISTENTE POR ETAPAS */
CAPTURA.nuevoCiclo = function () {
  var prefs = CAPTURA.leerPrefs(), mios = CAPTURA.fundosElegibles();
  var fundo = prefs.fundo && CAPTURA.fundoPermitido(prefs.fundo) && mios.indexOf(prefs.fundo) > -1 ? prefs.fundo : (mios.length === 1 ? mios[0] : '');
  CAPTURA.fila = null;
  CAPTURA.borrador = { fecha: CAPTURA.hoyLocal(), fundo: fundo || '', lider: prefs.lider || '', calibre: prefs.calibre || '', presentacion: prefs.presentacion || '', diseno_cs: prefs.diseno_cs || '' };
  CAPTURA.etapaIdx = 0;
  CAPTURA.entrarAsistente();
};

CAPTURA.abrirCiclo = function (fila) {
  CAPTURA.traerCiclo(fila.codigo).then(function (f) {
    if (!f) {
      DR.toast('El ciclo ' + fila.codigo + ' ya no existe (lo eliminaron).', 'error');
      CAPTURA.pintarLista();
      return;
    }
    CAPTURA.recordar(f);
    CAPTURA.mostrarCiclo(f);
  }).catch(function () { CAPTURA.mostrarCiclo(fila); });
};

CAPTURA.mostrarCiclo = function (fila) {
  CAPTURA.fila = fila; CAPTURA.borrador = null;
  var idx = CAPTURA.proximaIdx(fila);
  if (idx < 0) { CAPTURA.mostrarFin(fila); return; }
  CAPTURA.etapaIdx = idx;
  CAPTURA.entrarAsistente();
};

CAPTURA.entrarAsistente = function () {
  CAPTURA.vista = 'ciclo'; CAPTURA.sucio = false; CAPTURA.insistir = false; CAPTURA.cambiados = {};
  CAPTURA._pct = 0; CAPTURA._sugerida = null;
  CAPTURA.pintarCiclo(1);
};

CAPTURA.valorInicial = function (c) {
  var fuente = CAPTURA.fila || CAPTURA.borrador || {};
  var v = fuente[c.clave];
  if (c.tipo === 'hora') return CAPTURA.fila ? CAPTURA.aLocal(v) : (v || '');
  return v === null || v === undefined ? '' : String(v);
};

/** Fundo elegido en pantalla (o el del ciclo). */
CAPTURA.fundoActual = function () {
  var el = DR.$('#etapaCard [data-campo="fundo"]');
  if (el) return el.value;
  return (CAPTURA.fila || CAPTURA.borrador || {}).fundo || '';
};

/** HTML de un campo; «forzado» reemplaza el valor inicial (al cambiar el fundo o sugerir la variedad). */
CAPTURA.campoHtml = function (c, forzado) {
  var v = forzado !== undefined ? forzado : CAPTURA.valorInicial(c), id = 'cp_' + c.clave;
  if (c.tipo === 'hora') {
    return '<div class="hora' + (v ? ' llena' : '') + '" data-hora="' + c.clave + '">' +
      '<div class="hora-info"><label for="' + id + '">' + DR.ICONOS.checkChico + '<span>' + c.label + '</span></label>' +
      '<input id="' + id + '" type="datetime-local" step="1" data-campo="' + c.clave + '" value="' + v + '">' +
      '<div class="hora-seg"><span>Segundos</span>' +
        '<button type="button" data-seg-paso="-1" data-seg-clave="' + c.clave + '" aria-label="Restar un segundo a ' + c.label + '">−</button>' +
        '<input type="number" inputmode="numeric" min="0" max="59" step="1" data-seg="' + c.clave + '" aria-label="Segundos de ' + c.label + '" value="' + (v ? (v.substring(17, 19) || '00') : '') + '"' + (v ? '' : ' disabled') + '>' +
        '<button type="button" data-seg-paso="1" data-seg-clave="' + c.clave + '" aria-label="Sumar un segundo a ' + c.label + '">+</button></div>' +
      '<div class="hora-dur" data-dur="' + c.clave + '"></div></div>' +
      '<button type="button" class="hora-ahora" data-ahora="' + c.clave + '" aria-label="Marcar ' + c.label + ' con la hora actual">' + DR.ICONOS.reloj + '<span>Ahora</span></button>' +
      '<div class="hora-aviso" data-aviso="' + c.clave + '"></div>' +
      (CAPTURA.esInicioTraslado(c.clave) ? '<button type="button" class="btn sec hora-cerrar oculto" data-cerrar="1">' + DR.ICONOS.checkChico + '<span>Guardar y cerrar</span></button>' : '') +
      '</div>';
  }
  var clase = 'campo' + (c.medio ? '' : ' ancho');
  var etiqueta = '<label for="' + id + '">' + c.label + (c.requerido ? '<em>obligatorio</em>' : '') + '</label>';
  if (c.tipo === 'lote') {
    var lotes = LOTES_GEO.lotes(CAPTURA.fundoActual());
    if (!lotes.length) {
      return '<div class="' + clase + '" data-bloque="lote">' + etiqueta + '<input id="' + id + '" data-campo="lote" value="' + DR.esc(v) + '" autocapitalize="characters" style="text-transform:uppercase" autocomplete="off" placeholder="' + (CAPTURA.fundoActual() ? 'Escribe el lote' : 'Elige antes el fundo') + '"></div>';
    }
    if (v && lotes.indexOf(v) < 0) lotes.unshift(v);
    return '<div class="' + clase + '" data-bloque="lote">' + etiqueta + '<select id="' + id + '" data-campo="lote"><option value="">— Elige el lote —</option>' +
      lotes.map(function (o) { return '<option value="' + DR.esc(o) + '"' + (o === v ? ' selected' : '') + '>' + DR.esc(o) + '</option>'; }).join('') + '</select></div>';
  }
  if (c.tipo === 'lista' || c.tipo === 'fundo') {
    var ops = CAPTURA.opciones(c);
    if (v && ops.indexOf(v) < 0) ops.unshift(v);
    if (ops.length > 14) {
      return '<div class="' + clase + '" data-bloque="' + c.clave + '">' + etiqueta + '<select id="' + id + '" data-campo="' + c.clave + '"><option value="">—</option>' +
        ops.map(function (o) { return '<option value="' + DR.esc(o) + '"' + (o === v ? ' selected' : '') + '>' + DR.esc(o) + '</option>'; }).join('') + '</select></div>';
    }
    return '<div class="' + clase + '" data-bloque="' + c.clave + '">' + etiqueta + '<input type="hidden" id="' + id + '" data-campo="' + c.clave + '" value="' + DR.esc(v) + '">' +
      '<div class="opciones" data-opciones="' + c.clave + '">' + (ops.length
        ? ops.map(function (o) { return '<button type="button" class="opcion' + (o === v ? ' activa' : '') + '" data-valor="' + DR.esc(o) + '">' + DR.esc(o) + '</button>'; }).join('')
        : '<span class="nota-vacia">Sin opciones. Un administrador puede agregarlas en Config → Listas.</span>') + '</div></div>';
  }
  if (c.tipo === 'fecha') return '<div class="' + clase + '">' + etiqueta + '<input id="' + id + '" type="date" data-campo="' + c.clave + '" value="' + v + '"></div>';
  if (c.tipo === 'numero') return '<div class="' + clase + '">' + etiqueta + '<input id="' + id + '" type="number" inputmode="decimal" min="0" step="any" data-campo="' + c.clave + '" value="' + DR.esc(v) + '"></div>';
  return '<div class="' + clase + '">' + etiqueta + '<input id="' + id + '" data-campo="' + c.clave + '" value="' + DR.esc(v) + '"' +
    (c.mayusculas ? ' autocapitalize="characters" style="text-transform:uppercase"' : '') + ' autocomplete="off"></div>';
};

CAPTURA.pasosHtml = function () {
  var fila = CAPTURA.fila, prox = CAPTURA.proximaIdx(fila);
  return ETAPAS.map(function (e, i) {
    var hecho = !!(fila && fila[e.campoCierre]), actual = i === CAPTURA.etapaIdx;
    var accesible = actual || (fila && (hecho || i === prox));
    return '<button type="button" class="paso' + (hecho ? ' hecho' : '') + (actual ? ' actual' : '') + (i === N_CAMPO ? ' cp-corte' : '') + '" data-paso="' + i + '" style="--c:' + e.color + '"' +
      (accesible ? '' : ' disabled') + ' title="' + e.titulo + '" aria-label="' + e.titulo + '"><i>' + (hecho && !actual ? DR.ICONOS.checkChico : (i + 1)) + '</i><span>' + e.corto + '</span></button>';
  }).join('');
};

CAPTURA.pintarCiclo = function (direccion) {
  var cont = DR.$('#contenido'), fila = CAPTURA.fila, e = ETAPAS[CAPTURA.etapaIdx];
  var prox = CAPTURA.proximaIdx(fila);
  var pct = !fila ? 0 : (prox < 0 ? 100 : Math.round(prox / (ETAPAS.length - 1) * 100));
  var sub = fila ? [fila.fundo, fila.lote ? 'Lote ' + fila.lote : '', fila.lider].filter(Boolean).map(DR.esc).join(' · ') : 'El código se asigna al guardar';

  var horas = e.campos.filter(function (c) { return c.tipo === 'hora'; });
  var otros = e.campos.filter(function (c) { return c.tipo !== 'hora'; });
  var bloqueHoras = '<div class="horas">' + horas.map(function (c) { return CAPTURA.campoHtml(c); }).join('') + '</div>';
  var bloqueDatos = otros.length ? '<div class="datos">' + otros.map(function (c) { return CAPTURA.campoHtml(c); }).join('') + '</div>' : '';
  var cuerpo = e.id === 'cosecha'
    ? bloqueDatos + '<div class="sep-titulo">Tiempos de cosecha</div>' + bloqueHoras
    : bloqueHoras + (bloqueDatos ? '<div class="sep-titulo">Datos de la etapa</div>' + bloqueDatos : '');
  var completada = fila && fila[e.campoCierre];
  var grupoTxt = e.grupo === 'campo' ? 'Campo' : 'Planta';

  cont.innerHTML =
    '<div class="wiz-cab">' +
      '<button type="button" class="wiz-volver" id="btnVolverLista">' + DR.ICONOS.atras + '<span>Ciclos</span></button>' +
      '<div class="wiz-id"><b id="wizCodigo">' + (fila ? DR.esc(fila.codigo) : 'Nuevo ciclo') + '</b><span>' + sub + '</span></div></div>' +
    '<div class="cp-grupos"><span class="' + (e.grupo === 'campo' ? 'activo' : '') + '">Campo</span><span class="' + (e.grupo === 'planta' ? 'activo' : '') + '">Planta</span></div>' +
    '<div class="pasos doce"><div class="pasos-pista"><div class="pasos-relleno" id="pasosRelleno" style="width:' + CAPTURA._pct + '%"></div></div>' + CAPTURA.pasosHtml() + '</div>' +
    '<section class="etapa" id="etapaCard" style="--c:' + e.color + '">' +
      '<div class="etapa-cab"><span class="etapa-num">' + grupoTxt + ' · etapa ' + (CAPTURA.etapaIdx + 1) + ' de ' + ETAPAS.length + '</span>' +
      '<h2>' + e.titulo + '</h2>' + (completada ? '<span class="pill verde">Completada · puedes corregirla</span>' : '') + '</div>' +
      cuerpo + '<div class="avisos oculto" id="avisosEtapa"></div></section>' +
    (fila && AT.esAdmin() && fila.origen !== 'excel' ? '<div class="zona-peligro"><button type="button" class="btn-peligro" onclick="CAPTURA.confirmarEliminar()">Eliminar este ciclo</button></div>' : '');

  CAPTURA.ponerBarra();
  CAPTURA.enlazarCiclo(cont);
  CAPTURA.revisar();
  if (direccion) cont.scrollTop = 0;

  var relleno = DR.$('#pasosRelleno');
  if (!DR.anima) { relleno.style.width = pct + '%'; CAPTURA._pct = pct; return; }
  anime({ targets: relleno, width: pct + '%', duration: 750, easing: 'easeOutCubic' });
  CAPTURA._pct = pct;
  if (direccion) {
    anime({ targets: '#etapaCard', opacity: [0, 1], translateX: [44 * direccion, 0], duration: 420, easing: 'easeOutCubic' });
    anime({ targets: '#etapaCard .hora, #etapaCard .campo, #etapaCard .sep-titulo', opacity: [0, 1], translateY: [12, 0], duration: 380, delay: anime.stagger(40, { start: 140 }), easing: 'easeOutQuad' });
    anime({ targets: '.paso.actual i', scale: [0.55, 1], duration: 700, easing: 'easeOutElastic(1, .55)' });
  }
};

CAPTURA.enlazarCiclo = function (cont) {
  DR.$('#btnVolverLista').onclick = function () { if (CAPTURA.puedeSalir()) CAPTURA.pintarLista(); };
  DR.$$('.paso', cont).forEach(function (p) {
    p.onclick = function () {
      var i = Number(this.getAttribute('data-paso'));
      if (i === CAPTURA.etapaIdx || !CAPTURA.puedeSalir()) return;
      CAPTURA.irEtapa(i);
    };
  });
  DR.$$('.hora-cerrar', cont).forEach(function (b) { b.onclick = CAPTURA.guardarYCerrar; });
  DR.$$('.hora-ahora', cont).forEach(function (b) {
    b.onclick = function () { DR.desbloquearAudio(); CAPTURA.marcarAhora(this.getAttribute('data-ahora')); };
  });
  DR.$$('[data-seg-paso]', cont).forEach(function (b) {
    b.onclick = function () { CAPTURA.ponerSegundos(this.getAttribute('data-seg-clave'), null, Number(this.getAttribute('data-seg-paso'))); };
  });
  DR.$$('[data-seg]', cont).forEach(function (el) {
    el.addEventListener('change', function () { CAPTURA.ponerSegundos(this.getAttribute('data-seg'), this.value, 0); });
  });
  CAPTURA.enlazarCampos(cont);
};

/** Eventos de los datos (se repiten al reemplazar un bloque: lote al cambiar el fundo, variedad sugerida). */
CAPTURA.enlazarCampos = function (raiz) {
  DR.$$('[data-campo]', raiz).forEach(function (el) {
    if (el._cp) return;
    el._cp = true;
    el.addEventListener('input', CAPTURA.alEditar);
    el.addEventListener('change', CAPTURA.alEditar);
  });
  DR.$$('.opciones', raiz).forEach(function (grupo) {
    grupo.onclick = function (ev) {
      var op = ev.target.closest('.opcion');
      if (!op) return;
      var clave = this.getAttribute('data-opciones'), inp = DR.$('input[data-campo="' + clave + '"]', DR.$('#etapaCard'));
      CAPTURA.cambiados[clave] = true;
      var yaActiva = op.classList.contains('activa');
      DR.$$('.opcion', this).forEach(function (o) { o.classList.remove('activa'); });
      if (!yaActiva) op.classList.add('activa');
      inp.value = yaActiva ? '' : op.getAttribute('data-valor');
      if (DR.anima) anime({ targets: op, scale: [0.9, 1], duration: 320, easing: 'easeOutBack' });
      CAPTURA.alEditar({ target: inp });
    };
  });
};

/** Reemplaza el bloque de un campo de datos con otro valor y vuelve a enlazarlo. */
CAPTURA.reponerCampo = function (clave, valor) {
  var e = ETAPAS[CAPTURA.etapaIdx], c = e.campos.filter(function (x) { return x.clave === clave; })[0];
  var el = DR.$('#etapaCard [data-campo="' + clave + '"]'), bloque = el && el.closest('.campo');
  if (!c || !bloque) return;
  var tmp = document.createElement('div');
  tmp.innerHTML = CAPTURA.campoHtml(c, valor);
  var nuevo = tmp.firstChild;
  bloque.parentNode.replaceChild(nuevo, bloque);
  nuevo.style.opacity = 1;
  CAPTURA.enlazarCampos(nuevo);
  CAPTURA.cambiados[clave] = true;
};

/** Variedad sugerida por el polígono del lote, con el nombre de la lista maestra si coincide (MÁGICA ≈ MAGICA). */
CAPTURA.sugerirVariedad = function (fundo, lote) {
  var geo = LOTES_GEO.variedadDe(fundo, lote), el = DR.$('#etapaCard [data-campo="variedad"]');
  if (!geo || !el) return;
  var norm = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim(); };
  var deLista = (CAPTURA.listas.variedad || []).filter(function (x) { return norm(x) === norm(geo); })[0] || geo;
  if (el.value === deLista) return;
  if (el.value && el.value !== CAPTURA._sugerida) return; // ya tenía una variedad elegida a mano: no se toca
  CAPTURA._sugerida = deLista;
  CAPTURA.reponerCampo('variedad', deLista);
  DR.toast('Variedad sugerida por el lote: ' + deLista + '. Cámbiala si no es.', 'info');
};

CAPTURA.ponerSegundos = function (clave, valor, paso) {
  var inp = DR.$('#cp_' + clave);
  if (!inp || !inp.value || CAPTURA.guardando) return;
  var d = new Date(inp.value.length === 16 ? inp.value + ':00' : inp.value);
  if (isNaN(d.getTime())) return;
  if (paso) d.setSeconds(d.getSeconds() + paso);
  else d.setSeconds(Math.max(0, Math.min(59, parseInt(valor, 10) || 0)));
  inp.value = CAPTURA.localDe(d);
  DR.vibrar(10);
  CAPTURA.alEditar({ target: inp });
};

CAPTURA.alEditar = function (ev) {
  var campo = ev && ev.target && ev.target.getAttribute && ev.target.getAttribute('data-campo');
  if (campo) CAPTURA.cambiados[campo] = true;
  if (campo === 'fundo' && ev.type !== 'input') {
    // Otro fundo: el lote se vuelve a elegir de sus polígonos.
    CAPTURA.reponerCampo('lote', '');
  }
  if (campo === 'lote' && ev.target.value) CAPTURA.sugerirVariedad(CAPTURA.fundoActual(), ev.target.value);
  CAPTURA.sucio = true;
  CAPTURA.insistir = false;
  CAPTURA.revisar();
};

CAPTURA.irEtapa = function (i) {
  var dir = i >= CAPTURA.etapaIdx ? 1 : -1, card = DR.$('#etapaCard');
  CAPTURA.sucio = false; CAPTURA.insistir = false; CAPTURA.cambiados = {};
  if (!DR.anima || !card) { CAPTURA.etapaIdx = i; CAPTURA.pintarCiclo(dir); return; }
  anime.remove(card);
  anime({ targets: card, opacity: [1, 0], translateX: [0, -44 * dir], duration: 190, easing: 'easeInQuad',
    complete: function () { CAPTURA.etapaIdx = i; CAPTURA.pintarCiclo(dir); } });
};

CAPTURA.leer = function () {
  var o = {};
  DR.$$('#etapaCard [data-campo]').forEach(function (el) { o[el.getAttribute('data-campo')] = el.value; });
  return o;
};

/** Avisos de coherencia: horas en el futuro, fuera de orden o faltantes. No bloquean: piden confirmar una vez. */
CAPTURA.validar = function (v) {
  var t = {}, porCampo = {}, lista = [], e = ETAPAS[CAPTURA.etapaIdx];
  CADENA_HORAS.concat(['hora_llegada_moto']).forEach(function (k) {
    t[k] = (k in v) ? v[k] : (CAPTURA.fila ? CAPTURA.aLocal(CAPTURA.fila[k]) : '');
  });
  var limite = Date.now() + 5 * 60000, previo = null;
  CADENA_HORAS.forEach(function (k) {
    if (!t[k]) return;
    var ms = new Date(t[k]).getTime();
    if (ms > limite) porCampo[k] = 'Está en el futuro (' + CAPTURA.horaCorta(t[k]) + '). Revisa la fecha.';
    else if (previo && ms < previo.ms) porCampo[k] = 'Es anterior a «' + ETIQUETA_HORA[previo.k] + '» (' + CAPTURA.horaCorta(t[previo.k]) + ').';
    if (!previo || ms >= previo.ms) previo = { k: k, ms: ms };
  });
  if (t.hora_llegada_moto) {
    var ll = new Date(t.hora_llegada_moto).getTime();
    if (ll > limite) porCampo.hora_llegada_moto = 'Está en el futuro. Revisa la fecha.';
    else if (t.inicio_carga_moto && ll > new Date(t.inicio_carga_moto).getTime()) porCampo.hora_llegada_moto = 'Es posterior al inicio de carga a motocarga.';
  }
  e.campos.forEach(function (c) {
    if (porCampo[c.clave]) lista.push(c.label + ': ' + porCampo[c.clave]);
    else if (c.tipo === 'hora' && !v[c.clave]) lista.push('Falta «' + c.label + '».');
  });
  if (e.id === 'cosecha' && !v.lote) lista.push('Falta el lote.');
  return { porCampo: porCampo, lista: lista };
};

CAPTURA.valorHora = function (v, clave) {
  return (clave in v) ? v[clave] : (CAPTURA.fila ? CAPTURA.aLocal(CAPTURA.fila[clave]) : '');
};

CAPTURA.revisar = function () {
  var e = ETAPAS[CAPTURA.etapaIdx], v = CAPTURA.leer(), val = CAPTURA.validar(v);
  DR.$$('#etapaCard .hora').forEach(function (h) {
    var k = h.getAttribute('data-hora'), msg = val.porCampo[k] || '';
    h.classList.toggle('llena', !!v[k]);
    h.classList.toggle('con-aviso', !!msg);
    DR.$('[data-aviso="' + k + '"]', h).textContent = msg;
    var previa = CAPTURA.horaPrevia(k), dur = DR.$('[data-dur="' + k + '"]', h);
    if (dur) dur.textContent = previa ? CAPTURA.durTxt(k, CAPTURA.valorHora(v, previa), v[k]) : '';
    var seg = DR.$('[data-seg="' + k + '"]', h), hv = (DR.$('#cp_' + k, h) || {}).value || '';
    if (seg) {
      seg.disabled = !hv;
      DR.$$('[data-seg-paso]', h).forEach(function (b) { b.disabled = !hv; });
      if (document.activeElement !== seg) seg.value = hv ? (hv.substring(17, 19) || '00') : '';
    }
  });

  var btn = DR.$('#btnAccion'), sec = DR.$('#btnGuardarSolo');
  if (!btn) return;
  var tr = CAPTURA.TRASLADOS[e.id];
  var salir = !!tr && !!CAPTURA.fila && !!v[tr[0]] && !v[tr[1]];
  DR.$$('#etapaCard .hora-cerrar').forEach(function (b) { b.classList.toggle('oculto', !salir); });
  sec.classList.toggle('oculto', !CAPTURA.sucio && !salir);
  sec.textContent = salir ? 'Guardar y cerrar' : 'Guardar';
  sec.setAttribute('data-salir', salir ? '1' : '');
  var ultima = CAPTURA.etapaIdx === ETAPAS.length - 1;
  var vacia = v[e.campoCierre] ? null : e.campos.filter(function (c) { return c.tipo === 'hora' && !v[c.clave]; })[0];
  var modo, html;
  if (!CAPTURA.fila && !v.fundo) { modo = 'fundo'; html = '<span>Elige el fundo para empezar</span>'; }
  else if (vacia) { modo = 'marcar'; html = DR.ICONOS.reloj + '<span>Marcar <b>' + DR.esc(CAPTURA.minus(vacia.label)) + '</b> ahora</span>'; }
  else if (CAPTURA.insistir && val.lista.length) { modo = 'forzar'; html = '<span>Guardar igual y ' + (ultima ? 'cerrar el ciclo' : 'continuar') + '</span>'; }
  else if (ultima) { modo = 'cerrar'; html = DR.ICONOS.checkChico + '<span>Guardar y cerrar ciclo</span>'; }
  else { modo = 'continuar'; html = '<span>Guardar y continuar</span>' + DR.ICONOS.chevron; }

  btn.setAttribute('data-modo', modo);
  btn.setAttribute('data-campo', vacia ? vacia.clave : '');
  btn.className = 'btn grande accion-' + modo + (CAPTURA.guardando ? ' cargando' : '');
  btn.style.setProperty('--c', e.color);
  btn.innerHTML = html;

  var avisos = DR.$('#avisosEtapa');
  if (CAPTURA.insistir && val.lista.length) {
    avisos.innerHTML = '<b>Revisa antes de continuar</b><ul>' + val.lista.map(function (x) { return '<li>' + DR.esc(x) + '</li>'; }).join('') + '</ul>';
    avisos.classList.remove('oculto');
  } else {
    avisos.classList.add('oculto');
  }
};

CAPTURA.ponerBarra = function () {
  var barra = DR.$('#barraAccion'), nueva = !barra;
  if (nueva) { barra = document.createElement('div'); barra.id = 'barraAccion'; document.body.appendChild(barra); }
  barra.innerHTML = '<button type="button" class="btn sec oculto" id="btnGuardarSolo">Guardar</button>' +
    '<button type="button" class="btn grande" id="btnAccion"></button>';
  DR.$('#contenido').classList.add('con-barra');
  DR.$('#btnGuardarSolo').onclick = function () {
    if (!this.getAttribute('data-salir')) { CAPTURA.guardar({ avanzar: false }); return; }
    CAPTURA.guardarYCerrar();
  };
  DR.$('#btnAccion').onclick = CAPTURA.accionPrincipal;
  if (nueva && DR.anima) anime({ targets: barra, translateY: [70, 0], opacity: [0, 1], duration: 450, easing: 'easeOutCubic' });
};

/** Traslado de campo a PDC: quien marcó el inicio sale con «Guardar y cerrar» y otra persona marca el fin. */
CAPTURA.TRASLADOS = { traslado_pdc: ['inicio_traslado_pdc', 'fin_traslado_pdc'] };
CAPTURA.esInicioTraslado = function (clave) {
  return Object.keys(CAPTURA.TRASLADOS).some(function (k) { return CAPTURA.TRASLADOS[k][0] === clave; });
};
CAPTURA.guardarYCerrar = function () {
  if (CAPTURA.guardando) return;
  if (CAPTURA.sucio) CAPTURA.guardar({ avanzar: false, salir: true });
  else CAPTURA.salirGuardado(CAPTURA.fila);
};
CAPTURA.salirGuardado = function (fila) {
  CAPTURA.sucio = false;
  CAPTURA.pintarLista();
  DR.toast((fila ? fila.codigo + ' guardado' : 'Guardado') + '. Queda en curso para que otra persona marque el fin del traslado.');
};

CAPTURA.quitarBarra = function () {
  var b = DR.$('#barraAccion');
  if (b) b.remove();
  var c = DR.$('#contenido');
  if (c) c.classList.remove('con-barra');
};

CAPTURA.accionPrincipal = function () {
  DR.desbloquearAudio();
  var btn = DR.$('#btnAccion'), modo = btn.getAttribute('data-modo');
  if (CAPTURA.guardando) return;
  if (modo === 'fundo') {
    var grupo = DR.$('[data-opciones="fundo"]') || DR.$('#cp_fundo');
    if (grupo) {
      grupo.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (DR.anima && grupo.children.length) anime({ targets: grupo.children, translateY: [-8, 0], duration: 600, delay: anime.stagger(45), easing: 'easeOutBack' });
    }
    DR.toast('Primero elige el fundo.', 'info');
    return;
  }
  if (modo === 'marcar') {
    var clave = btn.getAttribute('data-campo'), fila = DR.$('[data-hora="' + clave + '"]');
    if (fila) fila.scrollIntoView({ behavior: 'smooth', block: 'center' });
    CAPTURA.marcarAhora(clave);
    return;
  }
  CAPTURA.guardar({ avanzar: true });
};

CAPTURA.marcarAhora = function (clave) {
  var inp = DR.$('#cp_' + clave);
  if (!inp || CAPTURA.guardando) return;
  inp.value = CAPTURA.ahoraLocal();
  CAPTURA.cambiados[clave] = true;
  var fila = inp.closest('.hora');
  DR.vibrar(25);
  if (DR.anima) {
    anime({ targets: fila, scale: [0.96, 1], duration: 420, easing: 'easeOutBack' });
    anime({ targets: DR.$('.hora-ahora svg', fila), rotate: ['0turn', '1turn'], duration: 600, easing: 'easeOutCubic' });
  }
  CAPTURA.sucio = true; CAPTURA.insistir = false;
  CAPTURA.revisar();
  if (CAPTURA.fila || CAPTURA.leer().fundo) {
    var previa = CAPTURA.horaPrevia(clave), dur = previa ? CAPTURA.durTxt(clave, CAPTURA.valorHora(CAPTURA.leer(), previa), inp.value) : '';
    CAPTURA.guardar({ avanzar: false, mensaje: ETIQUETA_HORA[clave] + ' · ' + CAPTURA.horaCorta(inp.value) + ' guardado' + (dur ? ' · ' + dur.toLowerCase() : '') + '.' });
  } else {
    DR.toast('Hora marcada. Elige el fundo para guardar el ciclo.', 'info');
  }
};

CAPTURA.valorEnvio = function (c, x) {
  if (c.tipo === 'hora') return CAPTURA.aIso(x);
  if (x === '' || x === undefined || x === null) return null;
  if (c.tipo === 'numero') return Math.round(Number(String(x).replace(',', '.')) * 100) / 100;
  if (c.clave === 'lote' || c.mayusculas) return String(x).toUpperCase().trim();
  return x;
};

CAPTURA.guardar = function (opc) {
  if (CAPTURA.guardando) return;
  var e = ETAPAS[CAPTURA.etapaIdx], v = CAPTURA.leer();
  if (!CAPTURA.fila && !v.fundo) { DR.toast('Elige el fundo antes de guardar.', 'error'); return; }
  if (!CAPTURA.fila && !CAPTURA.fundoPermitido(v.fundo)) { DR.toast('No tienes asignado el fundo «' + v.fundo + '».', 'error'); return; }

  if (opc.avanzar && !CAPTURA.insistir && CAPTURA.validar(v).lista.length) {
    CAPTURA.insistir = true;
    CAPTURA.revisar();
    var avisos = DR.$('#avisosEtapa');
    avisos.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (DR.anima) anime({ targets: avisos, translateX: [-10, 10, -6, 0], duration: 420, easing: 'easeInOutSine' });
    DR.vibrar([30, 40, 30]);
    return;
  }

  CAPTURA.guardando = true;
  CAPTURA.revisar();
  DR.$('#btnGuardarSolo').disabled = true;

  var promesa;
  if (!CAPTURA.fila) {
    CAPTURA.guardarPrefs(v);
    var p = {};
    ETAPAS[0].campos.forEach(function (c) { p[c.clave] = CAPTURA.valorEnvio(c, v[c.clave]); });
    p.fecha = v.fecha || CAPTURA.hoyLocal();
    promesa = AT.rpc('rpc_iniciar_ciclo_cp', { p: p });
  } else {
    // Solo los campos que tocó esta persona: lo que otra registró en el mismo ciclo no se pisa.
    var datos = {};
    e.campos.forEach(function (c) { if (CAPTURA.cambiados[c.clave]) datos[c.clave] = CAPTURA.valorEnvio(c, v[c.clave]); });
    if (e.id === 'cosecha') CAPTURA.guardarPrefs(v);
    promesa = AT.rpc('rpc_agregar_etapa_cp', { p_codigo: CAPTURA.fila.codigo, p_etapa: e.id, p_datos: datos });
  }

  promesa.then(function (fila) {
    var eraNuevo = !CAPTURA.fila;
    CAPTURA.fila = fila; CAPTURA.borrador = null;
    CAPTURA.recordar(fila);
    CAPTURA.sucio = false; CAPTURA.insistir = false; CAPTURA.guardando = false; CAPTURA.cambiados = {};
    DR.vibrar(40);
    DR.sonar(true);
    if (opc.avanzar) {
      var prox = CAPTURA.proximaIdx(fila);
      if (prox < 0) { CAPTURA.mostrarFin(fila); return; }
      DR.toast(e.titulo + ' guardado' + (eraNuevo ? ' · código ' + fila.codigo : '') + '. Sigue: ' + ETAPAS[prox].titulo + '.');
      CAPTURA.irEtapa(prox);
    } else if (opc.salir) {
      CAPTURA.salirGuardado(fila);
    } else {
      DR.toast((eraNuevo ? 'Ciclo ' + fila.codigo + ' creado. ' : '') + (opc.mensaje || 'Cambios guardados.'));
      CAPTURA.pintarCiclo(0);
      if (eraNuevo && DR.anima) anime({ targets: '#wizCodigo', scale: [1.25, 1], color: ['#B5E07A', getComputedStyle(document.body).color], duration: 900, easing: 'easeOutElastic(1, .6)' });
    }
  }).catch(function (err) {
    CAPTURA.guardando = false;
    var s = DR.$('#btnGuardarSolo');
    if (s) s.disabled = false;
    CAPTURA.revisar();
    DR.vibrar([60, 40, 60]);
    DR.toast('No se guardó: ' + err.message, 'error');
  });
};

/* ============================================================ CIERRE DEL CICLO */
CAPTURA.mostrarFin = function (fila) {
  CAPTURA.vista = 'fin'; CAPTURA.fila = fila; CAPTURA.sucio = false;
  CAPTURA.quitarBarra();
  var cont = DR.$('#contenido');
  cont.scrollTop = 0;

  var total = fila.t_ciclo_total === undefined ? null : fila.t_ciclo_total;
  var tramos = CAMPOS_CP.map(function (c) { return { t: c.titulo, espera: c.espera, v: fila[c.clave] }; })
    .filter(function (x) { return x.v !== null && x.v !== undefined; });
  var sub = [fila.fundo, fila.lote ? 'Lote ' + fila.lote : '', fila.presentacion, fila.diseno_cs].filter(Boolean).map(DR.esc).join(' · ');
  var hayNegativos = tramos.some(function (x) { return Number(x.v) < 0; });
  var pct = CAPTURA.pctTxt(fila.firmeza_pct);

  cont.innerHTML =
    '<div class="fin-ciclo">' +
      '<svg class="fin-check" viewBox="0 0 120 120" aria-hidden="true"><circle class="fin-aro" cx="60" cy="60" r="52"/><path class="fin-trazo" d="M37 62l15 15 32-34"/></svg>' +
      '<div class="ruta">Ciclo cerrado · entró al túnel</div><h1>' + DR.esc(fila.codigo) + '</h1><p>' + sub + '</p></div>' +
    '<div class="kpis">' +
      UI.kpi('T. ciclo', total !== null ? UI.mmss(total) + '<small>min:seg</small>' : '—',
        total !== null ? DR.num(total / 60, 2) + ' horas' : 'Faltan tramos para calcular el total', '#76B729') +
      UI.kpi('% firmeza', pct || '—', pct ? 'Toca el botón para corregirla' : 'Regístrala cuando llegue del laboratorio', '#0097CE') +
    '</div>' +
    UI.panel('Tiempo por tramo', 'Diferencia entre cada marca registrada (min y s)' + (hayNegativos ? ' · en rojo: horas fuera de orden, corrígelas' : ''), UI.barrasTramos(tramos, true) || '<div class="vacio">Sin tramos calculados.</div>') +
    '<div class="acciones-fin">' +
      '<button type="button" class="btn verde grande" id="btnOtroCiclo">' + DR.ICONOS.mas + '<span>Iniciar otro ciclo</span></button>' +
      '<button type="button" class="btn sec" id="btnFinFirmeza">' + (pct ? 'Corregir % firmeza (' + pct + ')' : 'Registrar % firmeza') + '</button>' +
      '<button type="button" class="btn sec" id="btnFinLista">Ver ciclos</button>' +
      '<button type="button" class="btn sec" id="btnFinCorregir">Corregir una etapa</button></div>' +
    (AT.esAdmin() && fila.origen !== 'excel' ? '<div class="zona-peligro"><button type="button" class="btn-peligro" onclick="CAPTURA.confirmarEliminar()">Eliminar este ciclo</button></div>' : '');

  DR.$('#btnOtroCiclo').onclick = CAPTURA.nuevoCiclo;
  DR.$('#btnFinLista').onclick = CAPTURA.pintarLista;
  DR.$('#btnFinFirmeza').onclick = function () { CAPTURA.abrirFirmeza(CAPTURA.fila, function (f) { CAPTURA.mostrarFin(f); }); };
  DR.$('#btnFinCorregir').onclick = function () { CAPTURA.etapaIdx = ETAPAS.length - 1; CAPTURA.entrarAsistente(); };

  DR.vibrar([40, 60, 90]);
  if (!DR.anima) { DR.$$('.barra-valor', cont).forEach(function (b) { b.style.width = b.getAttribute('data-ancho') + '%'; }); return; }
  anime({ targets: '.fin-check', scale: [0.4, 1], opacity: [0, 1], duration: 800, easing: 'easeOutElastic(1, .6)' });
  anime({ targets: DR.$('.fin-trazo'), strokeDashoffset: [anime.setDashoffset, 0], duration: 700, delay: 250, easing: 'easeInOutQuad' });
  anime({ targets: '.fin-ciclo .ruta, .fin-ciclo h1, .fin-ciclo p, .kpi, .panel, .acciones-fin .btn', opacity: [0, 1], translateY: [14, 0], duration: 500, delay: anime.stagger(70, { start: 350 }), easing: 'easeOutQuad' });
  DR.$$('.barra-valor', cont).forEach(function (b, i) {
    anime({ targets: b, width: [0, b.getAttribute('data-ancho') + '%'], duration: 800, delay: 600 + i * 45, easing: 'easeOutCubic' });
  });
};

/* ============================================================ ELIMINAR CICLO (solo admin → papelera) */
CAPTURA.confirmarEliminar = function () {
  var fila = CAPTURA.fila;
  if (!fila || !AT.esAdmin() || fila.origen === 'excel') return;
  var sub = [fila.fundo, fila.lote ? 'Lote ' + fila.lote : '', fila.fecha].filter(Boolean).map(DR.esc).join(' · ');
  UI.abrirHoja('<div class="asa"></div>' +
    '<div class="res-estado" style="color:#FFA3A3">' + DR.ICONOS.alerta + '<span>Eliminar ciclo</span></div>' +
    '<div class="res-nombre">' + DR.esc(fila.codigo) + '</div><div class="res-dni">' + sub + '</div>' +
    '<div class="aviso" style="margin-top:14px">Se mueve a la <b>papelera</b>: deja de contar en el resumen y en Google Sheets.</div>' +
    '<div class="campo" style="margin-top:14px"><label for="inpMotivo">Motivo</label><input id="inpMotivo" value="Dato de prueba" autocomplete="off"></div>' +
    '<div class="acciones"><button type="button" class="btn sec" id="btnCancelarEliminar" style="flex:1">Cancelar</button>' +
    '<button type="button" class="btn btn-rojo" id="btnSiEliminar" style="flex:1">Mover a la papelera</button></div>');
  DR.$('#btnCancelarEliminar').onclick = UI.cerrarHoja;
  DR.$('#btnSiEliminar').onclick = function () {
    var btn = this;
    btn.disabled = true;
    AT.rpc('rpc_eliminar_ciclo_cp', { p_codigo: fila.codigo, p_motivo: DR.$('#inpMotivo').value }).then(function () {
      UI.cerrarHoja();
      CAPTURA.sucio = false;
      CAPTURA.abiertos = CAPTURA.abiertos.filter(function (f) { return f.codigo !== fila.codigo; });
      CAPTURA.cerrados = CAPTURA.cerrados.filter(function (f) { return f.codigo !== fila.codigo; });
      DR.toast('Ciclo ' + fila.codigo + ' movido a la papelera.');
      CAPTURA.pintarLista();
    }).catch(function (e) { btn.disabled = false; DR.toast(e.message, 'error'); });
  };
};
