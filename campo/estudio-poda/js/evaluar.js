/* ============================================================================
 * evaluar.js — LISTA DE EVALUACIONES Y FICHA DEL PODADOR
 * Ficha con 5 secciones: Tiempos · Bimanual · REBA · Encuesta · Datos.
 * Una evaluación (y su encuesta) por podador y día; se puede anular o borrar.
 * Nueva evaluación sin digitar: podador de la lista cargada por Excel, fundo,
 * lote del mapa y 1 o 2 herramientas con botones.
 * Enlaces: #evaluar/<id>, #evaluar/nueva, #evaluar/podadores.
 * Contrato con bimanual.js: EVAL.ev, EVAL.edita, EVAL.d.bimMuestras y EVAL.d.bimTiempos.
 * ==========================================================================*/
var EVAL = { ev: null, d: null, edita: false, tab: 'tiempos', lista: [], filtro: 'todas' };

EVAL.TABS = [
  { k: 'tiempos', t: 'Tiempos', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M10 2.5h4"/></svg>' },
  { k: 'bimanual', t: 'Bimanual', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 21v-6l-2.5-3.5a1.5 1.5 0 0 1 2.4-1.8L8 11V4.5a1.2 1.2 0 0 1 2.4 0V10"/><path d="M17 21v-6l2.5-3.5a1.5 1.5 0 0 0-2.4-1.8L16 11V4.5a1.2 1.2 0 0 0-2.4 0V10"/></svg>' },
  { k: 'reba', t: 'REBA', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4.5" r="2"/><path d="M12 7v6l-3 7M12 13l3 7M7 10l5-1 5 1"/></svg>' },
  { k: 'encuesta', t: 'Encuesta', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg>' },
  { k: 'datos', t: 'Datos', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-4 4-6 7-6s6 2 7 6"/></svg>' }
];
/** Máximo de herramientas por evaluación (el servidor exige 1 o 2). */
EVAL.MAX_HERR = 2;

EVAL.pintar = function (cont) {
  clearInterval(TIEMPOS._t);
  var m = /^#evaluar\/(.+)$/.exec(location.hash);
  TOP.cargarCatalogos().then(function () {
    if (m && m[1] === 'nueva') return EVAL.formulario(cont, null);
    if (m && m[1] === 'podadores') return COS.pintar(cont);
    if (m) return EVAL.abrir(m[1], cont);
    EVAL.ev = null;
    return EVAL.pintarLista(cont);
  }).catch(function (e) { UI.error(cont, e); });
};

/* ------------------------------------------------ lista (agrupada por día) */
EVAL.pintarLista = function (cont) {
  var desde = new Date(Date.now() - 60 * 86400000);
  return Promise.all([
    sb.from('poda_evaluaciones').select('*').gte('fecha', TOP.localDe(desde).substring(0, 10))
      .order('fecha', { ascending: false }).order('creado_en', { ascending: false }).limit(300),
    TOP.cargarPodadores().catch(function () { return []; })
  ]).then(function (r) {
    if (r[0].error) throw new Error(r[0].error.message);
    EVAL.lista = r[0].data;
    var ids = r[0].data.map(function (e) { return e.id; });
    return Promise.all(['poda_tiempos', 'poda_bim_muestras', 'poda_reba', 'poda_encuestas'].map(function (t) {
      if (!ids.length) return Promise.resolve([]);
      return sb.from(t).select(t === 'poda_bim_muestras' ? 'evaluacion_id,descartada' : 'evaluacion_id').in('evaluacion_id', ids.slice(0, 150)).then(function (x) { return x.data || []; });
    }));
  }).then(function (conteos) {
    EVAL.conteos = conteos;
    // Si mientras cargaba se fue a otra pantalla (#evaluar/…), no se pisa.
    if (/^#evaluar\/./.test(location.hash) || DR.vista !== 'evaluar') return;
    EVAL.dibujarLista(cont);
  }).catch(function (e) { UI.error(cont, e); });
};

EVAL.dibujarLista = function (cont) {
  var conteos = EVAL.conteos, cuenta = function (i, id) {
    // Bimanual: solo las muestras no descartadas.
    return conteos[i].filter(function (x) { return x.evaluacion_id === id && !x.descartada; }).length;
  };
  var puede = AT.puedeCapturar() && AT.tieneAcceso('campo.poda.evaluar'), nCos = (TOP.podadores || []).filter(function (c) { return c.activo; }).length;
  var lista = EVAL.lista.filter(function (e) { return EVAL.filtro === 'todas' || e.evaluador_id === AT.perfil.id; });
  var hoy = TOP.hoy(), ayer = TOP.localDe(new Date(Date.now() - 86400000)).substring(0, 10);
  var grupos = [];
  lista.forEach(function (e) {
    var g = e.fecha === hoy ? 'Hoy' : (e.fecha === ayer ? 'Ayer' : TOP.fecha(e.fecha));
    if (!grupos.length || grupos[grupos.length - 1].t !== g) grupos.push({ t: g, l: [] });
    grupos[grupos.length - 1].l.push(e);
  });
  var h = '<div class="vista">' + UI.encabezado('Ingeniería · Campo › Estudio Poda', 'Evaluar podador',
    'Tiempos por actividad, diagrama bimanual, REBA y encuesta de cada podador.') +
    (puede ? '<a class="top-nueva entra" href="#evaluar/nueva"><span class="top-nueva-ico">' + DR.ICONOS.mas + '</span>' +
      '<span><b>Nueva evaluación</b><small>' + (nCos ? 'Elige al podador de la lista (' + nCos + ')' : 'Primero carga la lista de podadores') + '</small></span>' + DR.ICONOS.chevron + '</a>' : '') +
    '<div class="top-lista-barra"><div class="opciones">' + [['todas', 'Todas'], ['mias', 'Mías']].map(function (o) {
      return '<button type="button" class="opcion' + (EVAL.filtro === o[0] ? ' activa' : '') + '" data-filtro="' + o[0] + '">' + o[1] + '</button>';
    }).join('') + '</div><a class="btn sec chico" href="#evaluar/podadores">' + DR.ICONOS.lupa + 'Podadores' + (nCos ? ' (' + nCos + ')' : '') + '</a></div>';
  if (!lista.length) h += '<div class="panel entra"><div class="vacio">No hay evaluaciones en los últimos 60 días.</div></div>';
  grupos.forEach(function (g) {
    h += '<div class="top-dia">' + DR.esc(g.t) + '<span>' + g.l.length + '</span></div><div class="top-evals">' + g.l.map(function (e) {
      var n = [cuenta(0, e.id), cuenta(1, e.id), cuenta(2, e.id), cuenta(3, e.id)], hechas = n.filter(Boolean).length;
      return '<a class="top-eval entra' + (e.anulada ? ' anulada' : '') + '" href="#evaluar/' + e.id + '">' +
        '<span class="top-avatar">' + DR.esc(COS.iniciales(e.podador)) + '</span>' +
        '<div class="top-eval-cuerpo"><div class="top-eval-cab"><b>' + DR.esc(e.podador) + '</b><span>' + DR.esc(e.codigo) + '</span></div>' +
        '<div class="top-eval-sub">' + DR.esc([e.fundo, e.lote].filter(Boolean).join(' · ') || 'sin lote') + ' · ' + DR.esc(TOP.herrLista(e.herramientas)) +
          (e.evaluador_id !== AT.perfil.id ? ' · ' + DR.esc(e.evaluador_txt || 'otro evaluador') : '') + '</div>' +
        '<div class="top-progreso" title="' + hechas + ' de 4 secciones">' + ['Tiempos', 'Bimanual', 'REBA', 'Encuesta'].map(function (t, i) {
          return '<span class="' + (n[i] ? 'ok' : '') + '">' + t + (n[i] && i < 3 ? ' ' + n[i] + (i === 2 ? '/3' : '') : '') + '</span>';
        }).join('') + '</div>' + (e.anulada ? '<span class="pill rojo">Anulada</span>' : '') + '</div></a>';
    }).join('') + '</div>';
  });
  cont.innerHTML = h + '</div>';
  DR.entrarPaneles('#contenido');
  DR.$$('[data-filtro]', cont).forEach(function (b) { b.onclick = function () { EVAL.filtro = b.getAttribute('data-filtro'); EVAL.dibujarLista(cont); }; });
};

/* ------------------------------------------------ ficha */
EVAL.abrir = function (id, cont) {
  return Promise.all([
    sb.from('poda_evaluaciones').select('*').eq('id', id).maybeSingle(),
    sb.from('poda_tiempos').select('*').eq('evaluacion_id', id),
    sb.from('poda_reba').select('*').eq('evaluacion_id', id),
    sb.from('poda_encuestas').select('*').eq('evaluacion_id', id).maybeSingle(),
    sb.from('poda_bim_muestras').select('*').eq('evaluacion_id', id).order('sesion').order('numero'),
    sb.from('poda_bim_tiempos').select('*').eq('evaluacion_id', id).order('id'),
    sb.from('poda_bim_lista').select('*').eq('evaluacion_id', id).order('orden')
  ]).then(function (r) {
    r.forEach(function (x) { if (x.error) throw new Error(x.error.message); });
    if (!r[0].data) throw new Error('No se encontró la evaluación (o no tienes acceso).');
    if (location.hash !== '#evaluar/' + id) return;   // ya se fue a otra pantalla
    EVAL.ev = r[0].data;
    EVAL.edita = TOP.puedeEditar(EVAL.ev);
    EVAL.d = { tiempos: r[1].data, reba: r[2].data, enc: r[3].data, bimMuestras: r[4].data || [], bimTiempos: r[5].data || [], bimLista: r[6].data || [] };
    var m = EVAL.reanudar();
    EVAL.pintarFicha(cont);
    if (m && m.reba && EVAL.tab === 'reba') EVAL.reabrirReba(m.reba);
    TIEMPOS.subirPendientes(false);
    BIM.subirPendientes(true);
  });
};

/* ------------------------------------------------ volver de la cámara
 * En celulares con poca memoria Android cierra Chrome mientras la cámara está abierta
 * («Memoria insuficiente para completar la operación anterior») y la página se recarga.
 * Antes de abrir la cámara se recuerda dónde estaba; al recargar se vuelve ahí. */
EVAL.REANUDAR = 'reanudar';
FOTOS.alAbrir = function () {
  if (!EVAL.ev) return;
  TOP.escribir(EVAL.REANUDAR, { hash: location.hash, tab: EVAL.tab,
    reba: EVAL.tab === 'reba' && REBA.r ? (REBA.r.id || 'nuevo') : null, t: Date.now() });
};
// La foto llegó sin que se cerrara la página: la marca ya no hace falta.
FOTOS.alVolver = function () { TOP.escribir(EVAL.REANUDAR, null); };
/** Si hay una marca reciente para esta evaluación, deja la ficha como estaba (pestaña y REBA abierto). */
EVAL.reanudar = function () {
  var m = TOP.leer(EVAL.REANUDAR, null);
  if (!m) return null;
  TOP.escribir(EVAL.REANUDAR, null);
  if (m.hash !== location.hash || Date.now() - m.t > 15 * 60000 || EVAL.tab !== 'tiempos') return null;
  EVAL.tab = m.tab || 'tiempos';
  DR.toast('Volviste a donde estabas. Si la cámara cierra Integra, toma la foto con la cámara del celular y súbela con «Galería».', 'info');
  return m;
};
EVAL.reabrirReba = function (cual) {
  var s = DR.$('#seccion');
  if (cual === 'nuevo') { REBA.abrir(TOP.leer('reba.' + EVAL.ev.id, null) || TOP.REBA_VACIO(), s); return; }
  var r = EVAL.d.reba.filter(function (x) { return x.id === cual; })[0];
  if (!r) return;
  var copia = JSON.parse(JSON.stringify(r));
  copia.fotos = (r.fotos || []).map(function (f) { return { ruta: f }; });
  REBA.abrir(copia, s);
};

EVAL.recargar = function () {
  if (!EVAL.ev) return;
  EVAL.abrir(EVAL.ev.id, DR.$('#contenido')).catch(function (e) { DR.toast(e.message, 'error'); });
};

/** Tras guardar o borrar una toma: solo se relee poda_tiempos de esta evaluación (las RPC de tiempos
 *  no tocan las otras tablas). */
EVAL.recargarTiempos = function () {
  if (!EVAL.ev || !EVAL.d) return Promise.resolve();
  var id = EVAL.ev.id;
  return sb.from('poda_tiempos').select('*').eq('evaluacion_id', id).then(function (r) {
    if (r.error) throw new Error(r.error.message);
    if (!EVAL.ev || EVAL.ev.id !== id || location.hash !== '#evaluar/' + id) return;
    EVAL.d.tiempos = r.data || [];
    EVAL.pintarFicha(DR.$('#contenido'));
  }).catch(function (e) { DR.toast(e.message, 'error'); });
};

/** Muestras bimanuales que cuentan (las descartadas no). */
EVAL.nMuestras = function () {
  return ((EVAL.d && EVAL.d.bimMuestras) || []).filter(function (m) { return !m.descartada; }).length;
};

EVAL.pintarFicha = function (cont) {
  var e = EVAL.ev, edita = EVAL.edita = TOP.puedeEditar(e), scroll = DR.$('#contenido').scrollTop;
  // REBA: hasta 6 por día; encuesta: 1; bimanual: muestras no descartadas.
  var avance = {
    tiempos: EVAL.d.tiempos.length, bimanual: EVAL.nMuestras(),
    reba: EVAL.d.reba.length ? EVAL.d.reba.length + '/3' : 0, encuesta: EVAL.d.enc ? '✓' : 0
  };
  cont.innerHTML = '<div class="vista">' +
    '<div class="migas"><button type="button" id="btnVolverLista">Evaluaciones</button><span class="sep">›</span><button type="button" disabled>' + DR.esc(e.codigo) + '</button></div>' +
    '<section class="top-ficha entra"><span class="top-avatar grande">' + DR.esc(COS.iniciales(e.podador)) + '</span><div class="top-ficha-cuerpo">' +
      '<b>' + DR.esc(e.podador) + '</b>' +
      '<div class="top-ficha-sub">' + TOP.fecha(e.fecha) + (e.supervisor ? ' · Supervisor ' + DR.esc(e.supervisor) : '') + '</div>' +
      '<div class="top-ficha-chips"><span class="top-chip">' + DR.esc([e.fundo, e.lote].filter(Boolean).join(' · ') || 'sin lote') + '</span>' +
      (e.herramientas || []).map(function (k) { return '<span class="top-chip mat">' + TOP.icoHerr(k) + DR.esc(TOP.herrTxt(k)) + '</span>'; }).join('') +
      (e.campana !== null && e.campana !== undefined ? '<span class="top-chip">' + e.campana + (e.campana === 1 ? ' campaña' : ' campañas') + '</span>' : '') +
      (e.rendimiento ? '<span class="top-chip">' + DR.esc(e.rendimiento) + '</span>' : '') +
      (e.variedad ? '<span class="top-chip">' + DR.esc(e.variedad) + '</span>' : '') +
      (e.anulada ? '<span class="pill rojo">Anulada</span>' : (!edita ? '<span class="pill gris">Solo lectura</span>' : '')) + '</div></div></section>' +
    '<div class="segmentos top-tabs">' + EVAL.TABS.map(function (t) {
      var n = avance[t.k];
      return '<button type="button" class="segmento' + (EVAL.tab === t.k ? ' activo' : '') + '" data-tab="' + t.k + '">' + t.ico + '<span>' + t.t +
        (n ? ' <i class="top-tab-n">' + n + '</i>' : '') + '</span></button>';
    }).join('') + '</div><div id="seccion"></div></div>';
  DR.$('#btnVolverLista').onclick = function () { location.hash = '#evaluar'; };
  DR.$$('[data-tab]', cont).forEach(function (b) {
    b.onclick = function () {
      var nueva = this.getAttribute('data-tab');
      if (nueva === EVAL.tab || !EVAL.puedeCambiar()) return;
      EVAL.tab = nueva;
      DR.$$('[data-tab]', cont).forEach(function (o) { o.classList.toggle('activo', o === b); });
      EVAL.pintarSeccion();
      DR.$('#contenido').scrollTop = 0;
    };
  });
  EVAL.pintarSeccion();
  DR.$('#contenido').scrollTop = scroll;
};

/** Al salir de Bimanual o Encuesta con cambios: el borrador queda en el celular, solo se avisa.
 *  Con una muestra bimanual cronometrándose solo se avisa: queda guardada en el celular. */
EVAL.puedeCambiar = function () {
  if (EVAL.tab === 'bimanual' && BIM.ocupado()) {
    DR.toast('La muestra bimanual en curso queda guardada en este celular: síguela al volver a Bimanual.', 'info');
    return true;
  }
  if ((EVAL.tab === 'bimanual' && BIM.sucio) || (EVAL.tab === 'encuesta' && ENC.sucio)) {
    DR.toast('Tus cambios quedan como borrador en este celular. Recuerda «Guardar».', 'info');
  }
  return true;
};

EVAL.pintarSeccion = function () {
  clearInterval(TIEMPOS._t);
  BIM.parar();
  var s = DR.$('#seccion');
  if (EVAL.tab === 'tiempos') TIEMPOS.pintar(s);
  else if (EVAL.tab === 'bimanual') BIM.pintar(s);
  else if (EVAL.tab === 'reba') REBA.pintar(s);
  else if (EVAL.tab === 'encuesta') ENC.pintar(s);
  else EVAL.formulario(s, EVAL.ev);
};

/* ------------------------------------------------ datos de la evaluación (nueva o editar)
 * Todo con toques: podador (buscador sobre la lista), fundo, lote (lotes del mapa) y herramientas. */
EVAL.formulario = function (cont, e) {
  var nueva = !e;
  var edita = nueva ? (AT.puedeCapturar() && AT.tieneAcceso('campo.poda.evaluar')) : TOP.puedeEditar(e);
  cont.innerHTML = '<div class="vacio">Cargando lotes y podadores…</div>';
  return Promise.all([TOP.cargarLotes(), TOP.cargarPodadores().catch(function () { return []; }),
    sb.from('poda_evaluaciones').select('id,codigo,podador_id,fecha').eq('anulada', false).gte('fecha', TOP.localDe(new Date(Date.now() - 7 * 86400000)).substring(0, 10))
  ]).then(function (rr) {
    EVAL.recientes = (rr[2] && rr[2].data) || [];
    var ult = TOP.leer('ultimos', {});
    var st = EVAL.f = nueva ? {
      fecha: TOP.hoy(), fundo: ult.fundo || (TOP.misFundos().length === 1 ? TOP.misFundos()[0] : ''), lote: '', variedad: '',
      herramientas: (ult.herramientas || []).slice(0, EVAL.MAX_HERR), podador_id: null, podador: '', supervisor: '',
      campana: '', rendimiento: '', observaciones: '', labor: 'Poda de arándano'
    } : {
      id: e.id, fecha: e.fecha, fundo: e.fundo || '', lote: e.lote || '', variedad: e.variedad || '',
      herramientas: (e.herramientas || []).slice(), podador_id: e.podador_id, podador: e.podador, dni: e.dni, supervisor: e.supervisor || '',
      campana: e.campana === null || e.campana === undefined ? '' : String(e.campana), rendimiento: e.rendimiento || '',
      observaciones: e.observaciones || '', labor: e.labor, operacion: e.operacion, metodo: e.metodo
    };
    st.edita = edita;
    var dis = edita ? '' : ' disabled';
    var h = (nueva ? '<div class="vista angosta">' + UI.encabezado('Estudio Poda › Evaluar', 'Nueva evaluación', 'Toca para elegir: no hace falta escribir.') : '') +
      '<section class="panel entra top-paso" id="pasoCos"></section>' +
      '<section class="panel entra top-paso" id="pasoLugar"></section>' +
      '<section class="panel entra top-paso" id="pasoHerr"></section>' +
      '<details class="panel entra top-mas"' + (!nueva || st.campana || st.rendimiento ? ' open' : '') + '><summary>Más datos <small>fecha, supervisor, campañas, rendimiento y observaciones</small></summary>' +
        '<div class="form" id="frmMas" style="margin-top:12px">' +
        '<div class="campo"><label>Fecha</label><input type="date" data-campo="fecha" value="' + DR.esc(st.fecha) + '"' + dis + '></div>' +
        '<div class="campo"><label>SUPERVISOR</label><input data-campo="supervisor" id="inpSupervisor" maxlength="120" value="' + DR.esc(st.supervisor) + '"' + dis + '></div>' +
        '<div class="campo"><label># de campaña <em>campañas del podador</em></label><input type="number" inputmode="numeric" min="0" max="60" step="1" data-campo="campana" value="' + DR.esc(st.campana) + '" placeholder="Ej. 3"' + dis + '></div>' +
        '<div class="campo"><label>Rendimiento</label><div class="opciones" id="rendOps"></div></div>' +
        '<div class="campo ancho"><label>Observaciones</label><textarea data-campo="observaciones" rows="2"' + dis + '>' + DR.esc(st.observaciones) + '</textarea></div>' +
        '</div></details>' +
      (edita ? '<div class="top-guardar"><span id="resumenSel"></span><button type="button" class="btn verde" id="btnGuardarEval">' + (nueva ? 'Empezar evaluación' : 'Guardar datos') + '</button></div>' : '') +
      (!nueva ? '<div class="ayuda-campo" style="margin:12px 2px">Registrada por ' + DR.esc(e.evaluador_txt || '—') + ' · ' + DR.fechaHora(e.creado_en) + '</div>' : '') +
      (!nueva && (AT.esAdmin() || e.evaluador_id === AT.perfil.id) && AT.puedeCapturar() ? '<section class="panel entra zona-peligro"><h2>' + (e.anulada ? 'Restaurar evaluación' : 'Anular evaluación') + '</h2>' +
        '<div class="sub">' + (e.anulada ? 'Vuelve a contar en el Resumen.' : 'Deja de contar en el Resumen (no se borra).') + '</div>' +
        '<div class="acciones" style="margin-top:8px"><button type="button" class="btn sec chico" id="btnAnular">' + (e.anulada ? 'Restaurar' : 'Anular') + '</button>' +
        '<button type="button" class="btn sec chico btn-peligro" id="btnBorrarEval">Borrar definitivamente</button></div>' +
        '<div class="ayuda-campo" style="margin-top:8px">Borrar elimina la evaluación con sus tiempos, muestras del bimanual, REBA, fotos y encuesta. No se puede deshacer.</div></section>' : '') +
      (nueva ? '</div>' : '');
    cont.innerHTML = h;
    DR.entrarPaneles('#' + cont.id);
    EVAL.pasoPodador(); EVAL.pasoLugar(); EVAL.pasoHerramientas(); EVAL.pasoRendimiento(); EVAL.resumenSel();

    if (DR.$('#btnGuardarEval')) DR.$('#btnGuardarEval').onclick = function () { EVAL.guardar(this, nueva); };
    if (DR.$('#btnBorrarEval')) DR.$('#btnBorrarEval').onclick = function () { EVAL.borrar(e, this); };
    if (DR.$('#btnAnular')) DR.$('#btnAnular').onclick = function () {
      if (!window.confirm(e.anulada ? '¿Restaurar esta evaluación?' : '¿Anular esta evaluación? Dejará de contar en el Resumen.')) return;
      AT.rpc('rpc_poda_anular_evaluacion', { p_id: e.id, p_anular: !e.anulada }).then(function () {
        DR.toast(e.anulada ? 'Evaluación restaurada.' : 'Evaluación anulada.');
        EVAL.recargar();
      }).catch(function (er) { DR.toast(er.message, 'error'); });
    };
  }).catch(function (er) { UI.error(cont, er); });
};

EVAL.cabPaso = function (n, titulo, valor, ok) {
  return '<div class="top-paso-cab"><span class="top-paso-n' + (ok ? ' ok' : '') + '">' + (ok ? DR.ICONOS.checkChico : n) + '</span><h2>' + titulo + '</h2>' +
    (valor ? '<span class="top-paso-val">' + valor + '</span>' : '') + '</div>';
};

/** Paso 1: podador. Buscador sobre la lista cargada por Excel; si no hay lista, nombre libre. */
EVAL.pasoPodador = function (buscar) {
  var st = EVAL.f, cont = DR.$('#pasoCos'), lista = (TOP.podadores || []).filter(function (c) { return c.activo || c.id === st.podador_id; });
  var sel = st.podador_id ? lista.filter(function (c) { return c.id === st.podador_id; })[0] : null;
  var h = EVAL.cabPaso(1, '¿A quién evalúas?', '', !!st.podador);
  if (st.podador && buscar === undefined) {
    h += '<div class="top-cos sel"><span class="top-avatar">' + DR.esc(COS.iniciales(st.podador)) + '</span><div><b>' + DR.esc(st.podador) + '</b><small>' +
      DR.esc([sel ? 'DNI ' + sel.dni : (st.dni ? 'DNI ' + st.dni : ''), sel && sel.fundo, st.supervisor ? 'Sup. ' + st.supervisor : ''].filter(Boolean).join(' · ')) + '</small></div>' +
      (st.edita ? '<button type="button" class="btn mini sec" id="btnCambiarCos">Cambiar</button>' : '') + '</div>';
    cont.innerHTML = h;
    if (DR.$('#btnCambiarCos')) DR.$('#btnCambiarCos').onclick = function () { EVAL.pasoPodador(''); var i = DR.$('#buscarCos'); if (i) i.focus(); };
    return;
  }
  if (!lista.length) {
    h += '<div class="aviso alerta">Aún no hay lista de podadores. <a href="#evaluar/podadores">Cárgala desde Excel</a> o escribe el nombre:</div>' +
      '<input id="nombreLibre" maxlength="120" placeholder="Nombre del podador" style="margin-top:10px" value="' + DR.esc(st.podador) + '">';
    cont.innerHTML = h;
    DR.$('#nombreLibre').oninput = function () { st.podador = this.value.trim().toUpperCase(); st.podador_id = null; EVAL.resumenSel(); };
    return;
  }
  var t = TOP.norm(buscar || '');
  // Sin búsqueda: primero los del fundo elegido y los ya evaluados por este usuario.
  var evaluados = {};
  (EVAL.lista || []).forEach(function (e) { if (e.podador_id) evaluados[e.podador_id] = (evaluados[e.podador_id] || 0) + 1; });
  var res = lista.filter(function (c) { return !t || TOP.norm(c.nombre + ' ' + c.dni + ' ' + (c.supervisor || '')).indexOf(t) > -1; })
    .sort(function (a, b) {
      var fa = st.fundo && a.fundo === st.fundo ? 0 : 1, fb = st.fundo && b.fundo === st.fundo ? 0 : 1;
      return fa - fb || (evaluados[b.id] || 0) - (evaluados[a.id] || 0) || a.nombre.localeCompare(b.nombre);
    }).slice(0, 30);
  h += '<input type="search" id="buscarCos" placeholder="Busca por nombre, DNI o supervisor" autocomplete="off" value="' + DR.esc(buscar || '') + '">' +
    '<div class="top-cos-lista elegir">' + (res.length ? res.map(function (c) {
      return '<button type="button" class="top-cos" data-cos="' + c.id + '"><span class="top-avatar">' + DR.esc(COS.iniciales(c.nombre)) + '</span>' +
        '<div><b>' + DR.esc(c.nombre) + '</b><small>DNI ' + DR.esc(c.dni) + (c.fundo ? ' · ' + DR.esc(c.fundo) : '') + (c.supervisor ? ' · Sup. ' + DR.esc(c.supervisor) : '') + '</small></div>' +
        (EVAL.deHoy(c.id, st.fecha) ? '<span class="pill verde">Hoy ✓</span>' : (evaluados[c.id] ? '<span class="pill gris">' + evaluados[c.id] + ' eval.</span>' : '')) + '</button>';
    }).join('') : '<div class="vacio">Nadie coincide. ¿Falta en la lista? <a href="#evaluar/podadores">Cárgalo</a>.</div>') + '</div>';
  cont.innerHTML = h;
  var inp = DR.$('#buscarCos');
  inp.oninput = function () {
    var v = this.value, pos = this.selectionStart;
    EVAL.pasoPodador(v);
    var n = DR.$('#buscarCos'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) { /* sin selección */ }
  };
  DR.$$('[data-cos]', cont).forEach(function (b) {
    b.onclick = function () {
      var c = lista.filter(function (x) { return x.id === Number(b.getAttribute('data-cos')); })[0];
      // Una evaluación (y una encuesta) por podador y día: si ya existe, se abre esa.
      var hoy = !st.id && EVAL.deHoy(c.id, st.fecha);
      if (hoy) {
        if (window.confirm(c.nombre + ' ya tiene la evaluación ' + hoy.codigo + ' de este día. ¿Abrirla?')) location.hash = '#evaluar/' + hoy.id;
        return;
      }
      st.podador_id = c.id; st.podador = c.nombre; st.dni = c.dni;
      if (c.supervisor) { st.supervisor = c.supervisor; var l = DR.$('#inpSupervisor'); if (l) l.value = c.supervisor; }
      if (c.fundo && !st.fundo && TOP.misFundos().indexOf(c.fundo) > -1) { st.fundo = c.fundo; EVAL.pasoLugar(); }
      DR.vibrar(15);
      EVAL.pasoPodador(); EVAL.resumenSel();
    };
  });
};

/** Paso 2: fundo y lote (lotes del mapa de Tiempos de ciclo). */
EVAL.pasoLugar = function () {
  var st = EVAL.f, cont = DR.$('#pasoLugar'), dis = st.edita ? '' : ' disabled';
  var fundos = TOP.misFundos();
  var lotes = (TOP.lotes || {})[st.fundo] || [];
  cont.innerHTML = EVAL.cabPaso(2, '¿Dónde?', st.lote ? DR.esc(st.fundo + ' · ' + st.lote) : '', !!(st.fundo && st.lote)) +
    '<div class="top-fundos">' + fundos.map(function (f) {
      return '<button type="button" class="opcion' + (st.fundo === f ? ' activa' : '') + '" data-fundo="' + DR.esc(f) + '"' + dis + '>' + DR.esc(f) + '</button>';
    }).join('') + '</div>' +
    (!st.fundo ? '<div class="ayuda-campo" style="margin-top:10px">Elige el fundo para ver sus lotes.</div>' :
      (lotes.length ? '<div class="top-sub-tit">Lotes del fundo</div><div class="top-lotes">' + lotes.map(function (l) {
        return '<button type="button" class="top-lote' + (st.lote === l.lote ? ' activo' : '') + '" data-lote="' + DR.esc(l.lote) + '"' + dis + '>' +
          '<b>' + DR.esc(l.lote) + '</b>' + (l.ha ? '<small>' + DR.num(l.ha, 1) + ' ha</small>' : '') + '</button>';
      }).join('') + '</div>' : '<div class="ayuda-campo" style="margin-top:10px">Este fundo no tiene lotes en el mapa.</div>')) +
    '<div class="campo" style="margin-top:10px"><label>Lote <em>opcional · escríbelo si no está en la lista</em></label>' +
      '<input id="loteManual" type="text" maxlength="30" value="' + DR.esc(st.lote || '') + '"' + dis + '></div>';
  if (DR.$('#loteManual')) DR.$('#loteManual').oninput = function () { st.lote = this.value.trim().toUpperCase(); EVAL.resumenSel(); };
  DR.$$('[data-fundo]', cont).forEach(function (b) {
    b.onclick = function () { st.fundo = b.getAttribute('data-fundo'); st.lote = ''; EVAL.pasoLugar(); EVAL.resumenSel(); };
  });
  DR.$$('[data-lote]', cont).forEach(function (b) {
    b.onclick = function () {
      st.lote = b.getAttribute('data-lote');
      // La variedad sale del mapa cuando el lote tiene una sola.
      var l = lotes.filter(function (x) { return x.lote === st.lote; })[0];
      if (l && l.variedades && String(l.variedades).indexOf(',') < 0) st.variedad = String(l.variedades).trim();
      DR.vibrar(15);
      EVAL.pasoLugar(); EVAL.resumenSel();
    };
  });
};

/** Paso 3: herramientas (1 o 2). */
EVAL.pasoHerramientas = function () {
  var st = EVAL.f, cont = DR.$('#pasoHerr'), dis = st.edita ? '' : ' disabled';
  cont.innerHTML = EVAL.cabPaso(3, '¿Con qué herramienta poda?', st.herramientas.length ? DR.esc(TOP.herrLista(st.herramientas)) : '', !!st.herramientas.length) +
    '<div class="ayuda-campo" style="margin-bottom:10px">Elige 1 o 2. Si en el día cambia de tijerón, se cambia en Tiempos › «Cambiar tijerón».</div>' +
    '<div class="top-mats">' + TOP.HERRAMIENTAS.map(function (x) {
      return '<button type="button" class="top-mat' + (st.herramientas.indexOf(x.k) > -1 ? ' activo' : '') + '" data-herr="' + x.k + '"' + dis + '>' + TOP.icoHerr(x.k) +
        '<b>' + DR.esc(x.t) + '</b><small>' + x.n + ' · ' + (x.fam === 'TIJERA' ? 'Tijera' : 'Tijerón') + '</small></button>';
    }).join('') + '</div>';
  DR.$$('[data-herr]', cont).forEach(function (b) {
    b.onclick = function () {
      var k = b.getAttribute('data-herr'), i = st.herramientas.indexOf(k);
      if (i > -1) st.herramientas.splice(i, 1);
      else if (st.herramientas.length >= EVAL.MAX_HERR) { DR.toast('Ya hay 2: toca una para quitarla.', 'info'); return; }
      else st.herramientas.push(k);
      // Mismo orden que la lista (1 Tijera … 4 Barnel L).
      st.herramientas.sort(function (a, c) { return TOP.herr(a).n - TOP.herr(c).n; });
      DR.vibrar(15); EVAL.pasoHerramientas(); EVAL.resumenSel();
    };
  });
};

/** Rendimiento AR / MR / BR (en Más datos; opcional, se quita tocándolo otra vez). */
EVAL.pasoRendimiento = function () {
  var st = EVAL.f, cont = DR.$('#rendOps'), dis = st.edita ? '' : ' disabled';
  if (!cont) return;
  cont.innerHTML = TOP.RENDIMIENTO.map(function (r) {
    return '<button type="button" class="opcion' + (st.rendimiento === r[0] ? ' activa' : '') + '" data-rend="' + r[0] + '" title="' + DR.esc(r[2]) + '" style="--c:' + r[3] + '"' + dis + '>' + DR.esc(r[1]) + '</button>';
  }).join('');
  DR.$$('[data-rend]', cont).forEach(function (b) {
    b.onclick = function () { var k = b.getAttribute('data-rend'); st.rendimiento = st.rendimiento === k ? '' : k; DR.vibrar(12); EVAL.pasoRendimiento(); };
  });
};

EVAL.resumenSel = function () {
  var st = EVAL.f, el = DR.$('#resumenSel');
  if (!el) return;
  var falta = [!st.podador && 'podador', !st.herramientas.length && 'herramienta'].filter(Boolean);
  el.innerHTML = falta.length ? 'Falta: <b>' + falta.join(', ') + '</b>' : DR.esc(st.podador.split(' ').slice(0, 2).join(' ')) + ' · ' + DR.esc(st.lote || 'sin lote') + ' · ' + DR.esc(TOP.herrLista(st.herramientas));
  var b = DR.$('#btnGuardarEval');
  if (b) b.disabled = !!falta.length;
};

EVAL.guardar = function (btn, nueva) {
  var st = EVAL.f, mas = UI.leerForm('frmMas');
  var camp = String(mas.campana || '').trim();
  if (camp !== '' && (!/^\d+$/.test(camp) || Number(camp) > 60)) { DR.toast('El # de campaña debe ser un número entero entre 0 y 60.', 'error'); return; }
  // Claves que lee rpc_poda_guardar_evaluacion (0081).
  var p = { id: st.id || null, fecha: mas.fecha || st.fecha, fundo: st.fundo, lote: st.lote, variedad: st.variedad,
    podador_id: st.podador_id, podador: st.podador, dni: st.podador_id ? '' : (st.dni || ''), supervisor: mas.supervisor,
    labor: st.labor, herramientas: st.herramientas.slice(), campana: camp, rendimiento: st.rendimiento,
    operacion: st.operacion || '', metodo: st.metodo || '', observaciones: mas.observaciones };
  btn.classList.add('cargando');
  AT.rpc('rpc_poda_guardar_evaluacion', { p: p }).then(function (fila) {
    TOP.escribir('ultimos', { fundo: st.fundo, herramientas: st.herramientas });
    DR.toast(nueva ? 'Evaluación ' + fila.codigo + ' creada.' : 'Datos guardados.');
    if (nueva) { EVAL.tab = 'tiempos'; location.hash = '#evaluar/' + fila.id; }
    else EVAL.recargar();
  }).catch(function (er) {
    btn.classList.remove('cargando');
    DR.toast(/podador_dia|duplicate/i.test(er.message) ? 'Este podador ya tiene una evaluación ese día: ábrela desde la lista.' : er.message, 'error');
  });
};

EVAL.deHoy = function (podadorId, fecha) {
  return (EVAL.recientes || []).filter(function (x) { return x.podador_id === podadorId && x.fecha === (fecha || TOP.hoy()); })[0] || null;
};

/** Borrado definitivo (además de anular): pide escribir el código para evitar toques accidentales. */
EVAL.borrar = function (e, btn) {
  var t = window.prompt('Se borrará ' + e.codigo + ' (' + e.podador + ', ' + TOP.fecha(e.fecha) + ') con todo su detalle y fotos. ' +
    'No se puede deshacer.\n\nEscribe el código ' + e.codigo + ' para confirmar:');
  if (t === null) return;
  if (t.trim().toUpperCase() !== e.codigo) { DR.toast('El código no coincide: no se borró nada.', 'error'); return; }
  btn.classList.add('cargando');
  AT.rpc('rpc_poda_borrar_evaluacion', { p_id: e.id }).then(function (fotos) {
    // Borradores locales: encuesta, REBA, relojes y cola de Tiempos, jornada y bimanual (en curso y en cola).
    ['enc.', 'reba.', 'reloj.', 'pend.', 'jornada.', 'bim.', 'pend.bim.', 'bimlista.'].forEach(function (k) { TOP.escribir(k + e.id, null); });
    if (fotos && fotos.length) sb.storage.from(FOTOS.BUCKET).remove(fotos).catch(function () { /* quedan huérfanas, sin efecto */ });
    DR.toast('Evaluación ' + e.codigo + ' borrada.');
    EVAL.ev = null;
    location.hash = '#evaluar';
  }).catch(function (er) { btn.classList.remove('cargando'); DR.toast(er.message, 'error'); });
};
