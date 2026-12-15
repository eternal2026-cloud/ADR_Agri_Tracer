/* ============================================================================
 * registro.js — PANTALLA REGISTRAR (objeto REG)
 * Rutas: #registrar (lista) · #registro/nuevo · #registro/nuevo/<idBase> (mismos datos)
 *        #registro/<id> (detalle con sus recorridos) · #registro/<id>/editar
 * Lista: En curso · Pendientes de metros (con insignia) · Completos de hoy (y anteriores).
 * Un registro = una fila del Excel: fecha, auxiliar, fundo, lote, portabin, tractor, suelo,
 * consideración, observaciones y sus recorridos (cada uno con ingreso, carga y salida).
 * Todo se ve desde el celular aunque no haya señal (copia local de datos.js).
 * ==========================================================================*/
var REG = { filtro: 'mias' };

REG.ICO_PORTABIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="8" width="13" height="8" rx="1.5"/><path d="M15.5 12h3l3 3v1h-6"/><circle cx="6.5" cy="18" r="2"/><circle cx="12" cy="18" r="2"/><path d="M5 8V5h8v3"/></svg>';
REG.ICO_REGLA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/></svg>';
REG.ICO_BORRAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';

REG.pintar = function (cont, partes) {
  var id = partes[1], extra = partes[2];
  if (!id) return REG.pintarLista(cont);
  if (id === 'nuevo') return REG.formulario(cont, null, extra ? PB.registro(extra) : null);
  if (extra === 'editar') return REG.formulario(cont, PB.registro(id), null);
  return REG.detalle(cont, id);
};

/** Tramos sin metros de un recorrido. */
REG.faltan = function (rec) { return PB.tramos().filter(function (t) { return window.PBC ? PBC.faltaMedir(rec, t) : !(Number(rec['m_' + t]) > 0); }); };
/** Tramo sin tiempo y sin metros (el cronómetro empezó después): no es pendiente. */
REG.sinTiempo = function (rec, t) { return window.PBC && PBC.n(rec['m_' + t]) === null && !PBC.faltaMedir(rec, t); };
REG.estadoPill = function (e) {
  return { SIN_RECORRIDOS: '<span class="pill azul">Sin recorridos</span>', PENDIENTE: '<span class="pill naranja">Falta medir</span>',
    COMPLETO: '<span class="pill verde">Completo</span>' }[e] || '';
};

/* ------------------------------------------------ aviso de lo que no sube */
REG.avisoCola = function () {
  var l = PB.cola();
  if (!l.length) return '';
  var err = l.filter(function (x) { return x._error; }).map(function (x) { return x._error; })[0];
  if (err && /fetch|network|red|timeout|conex/i.test(err)) err = '';   // sin señal: no es un error de datos
  return '<div class="aviso alerta pb-aviso-cola"><b>' + l.length + ' cambio(s) guardados solo en este celular.</b> ' +
    (err ? 'No subió: ' + DR.esc(err) : 'Subirán solos cuando haya señal.') +
    ' <button type="button" class="btn mini sec" data-reintentar="1">Reintentar ahora</button></div>';
};
REG.pintarAviso = function () {
  DR.$$('.pb-cola-slot').forEach(function (s) { s.innerHTML = REG.avisoCola(); });
  DR.$$('[data-reintentar]').forEach(function (b) {
    b.onclick = function () { b.classList.add('cargando'); PB.subirPendientes(false); };
  });
};
PB.alCambiarCola = function () {
  REG.pintarAviso();
  // La lista muestra códigos y estados: tras subir se refresca si está a la vista.
  if (DR.vista === 'registrar' && location.hash.replace('#', '').split('/')[0] === 'registrar' && REG._cont) REG.dibujarLista(REG._cont);
  // El detalle de un registro también: así se quita el «sin subir» cuando termina la subida.
  var m = /^#registro\/([0-9a-f-]{36})$/.exec(location.hash);
  if (m && REG._contDetalle && document.body.contains(REG._contDetalle) && PB.registro(m[1])) REG.dibujarDetalle(REG._contDetalle, PB.registro(m[1]));
};

/* ------------------------------------------------ lista */
REG.pintarLista = function (cont) {
  REG._cont = cont;
  REG.dibujarLista(cont);
  PB.cargarRecientes().then(function () {
    if (location.hash.replace('#', '').split('/')[0] !== 'registrar' && location.hash !== '') return;
    REG.dibujarLista(cont);
  });
};

REG.tarjeta = function (g) {
  var recs = PB.recorridosDe(g.id), est = PB.estado(recs), faltan = 0, cola = PB.enCola();
  recs.forEach(function (r) { faltan += REG.faltan(r).length; });
  var sinSubir = cola[g.id] || recs.some(function (r) { return cola[r.id]; });
  return '<a class="pb-reg entra" href="#registro/' + DR.esc(g.id) + '">' +
    '<span class="pb-reg-ico">' + REG.ICO_PORTABIN + '</span>' +
    '<div class="pb-reg-cuerpo"><div class="pb-reg-cab"><b>' + DR.esc([g.fundo, g.lote].filter(Boolean).join(' · ') || 'Sin lote') + '</b>' +
      '<span>' + DR.esc(g.codigo || 'nuevo') + '</span></div>' +
      '<div class="pb-reg-sub">Portabin ' + DR.esc(g.portabin || '—') + (g.tractor ? ' · Tractor ' + DR.esc(g.tractor) : '') +
        (g.fecha !== PB.hoy() ? ' · ' + PB.fecha(g.fecha) : '') + (!PB.esMio(g) && g.auxiliar ? ' · ' + DR.esc(g.auxiliar) : '') + '</div>' +
      '<div class="pb-reg-pie">' + REG.estadoPill(est) + '<span>' + recs.length + ' recorrido' + (recs.length === 1 ? '' : 's') + '</span>' +
        (faltan ? '<span class="pb-falta">' + faltan + ' tramo' + (faltan === 1 ? '' : 's') + ' por medir</span>' : '') +
        (sinSubir ? '<span class="pb-sin-subir">sin subir</span>' : '') + '</div></div>' + DR.ICONOS.chevron + '</a>';
};

REG.dibujarLista = function (cont) {
  if (!cont || !cont.isConnected) return;
  var puede = PB.puedeEditar(null), hoy = PB.hoy(), cr = CRONO.estado();
  var todos = PB.registros().filter(function (g) { return REG.filtro === 'todos' || PB.esMio(g); });
  var curso = [], pend = [], compHoy = [], compAnt = [];
  todos.forEach(function (g) {
    var e = PB.estadoDe(g.id);
    if (e === 'SIN_RECORRIDOS' || (cr && cr.regId === g.id && cr.marcas && cr.marcas.length)) curso.push(g);
    else if (e === 'PENDIENTE') pend.push(g);
    else if (g.fecha === hoy) compHoy.push(g);
    else compAnt.push(g);
  });
  var seccion = function (t, l, vacio, insignia) {
    return '<div class="top-dia">' + DR.esc(t) + (insignia ? '<span class="pb-insignia">' + l.length + '</span>' : '<span>' + l.length + '</span>') + '</div>' +
      (l.length ? '<div class="pb-regs">' + l.map(REG.tarjeta).join('') + '</div>' : '<div class="pb-vacio-chico">' + DR.esc(vacio) + '</div>');
  };
  var crReg = cr && cr.marcas && cr.marcas.length ? PB.registro(cr.regId) : null;
  var h = '<div class="vista angosta">' + UI.encabezado('Ingeniería · Campo › Estudio Portabin', 'Registrar portabin',
    'Toma el tiempo del ingreso, la carga y la salida. Los metros los mides después.') +
    '<div class="pb-cola-slot"></div>' +
    (PB.sinSenal ? '<div class="aviso pb-aviso-senal">Sin señal: ves lo guardado en este celular.</div>' : '') +
    (crReg ? '<a class="pb-en-curso entra" href="#recorrido/' + DR.esc(cr.recId) + '"><span class="pb-latido"></span><div><b>Recorrido ' + cr.numero + ' en curso</b><small>' +
      DR.esc([crReg.lote, crReg.portabin ? 'Portabin ' + crReg.portabin : ''].filter(Boolean).join(' · ')) + ' · toca para volver al cronómetro</small></div>' + DR.ICONOS.chevron + '</a>' : '') +
    (puede ? '<a class="top-nueva entra" href="#registro/nuevo"><span class="top-nueva-ico">' + DR.ICONOS.mas + '</span>' +
      '<span><b>Nuevo registro</b><small>Fundo, lote, portabin y tractor</small></span>' + DR.ICONOS.chevron + '</a>' : '') +
    '<div class="top-lista-barra"><div class="opciones">' + [['mias', 'Míos'], ['todos', 'De todos']].map(function (o) {
      return '<button type="button" class="opcion chica' + (REG.filtro === o[0] ? ' activa' : '') + '" data-filtro="' + o[0] + '">' + o[1] + '</button>';
    }).join('') + '</div></div>' +
    seccion('En curso', curso, 'Nada en curso.') +
    seccion('Pendientes de metros', pend, 'No hay tramos por medir.', pend.length > 0) +
    seccion('Completos de hoy', compHoy, 'Aún no hay registros completos hoy.') +
    (compAnt.length ? '<details class="pb-anteriores"><summary>Completos de días anteriores (' + compAnt.length + ')</summary><div class="pb-regs">' +
      compAnt.map(REG.tarjeta).join('') + '</div></details>' : '') +
    '</div>';
  // Se repinta al cargar del servidor y tras cada subida: si nada cambió no se toca; si cambió, sin animación.
  if (cont._pbLista === h && cont.querySelector('.pb-regs, .pb-vacio-chico')) { REG.pintarAviso(); return; }
  var repinte = !!cont._pbLista && !!cont.querySelector('.pb-regs, .pb-vacio-chico');
  cont._pbLista = h;
  cont.innerHTML = h;
  REG.pintarAviso();
  if (repinte) DR.$$('.entra', cont).forEach(function (n) { n.style.opacity = 1; n.style.transform = 'none'; });
  else DR.entrarPaneles('#' + cont.id);
  DR.$$('[data-filtro]', cont).forEach(function (b) { b.onclick = function () { REG.filtro = b.getAttribute('data-filtro'); REG.dibujarLista(cont); }; });
};

/* ------------------------------------------------ formulario */
REG.formulario = function (cont, g, base) {
  var nuevo = !g, edita = PB.puedeEditar(g);
  if (!nuevo && !g) { cont.innerHTML = '<div class="vacio">No se encontró el registro.</div>'; return; }
  if (!edita) { cont.innerHTML = '<div class="vista angosta"><div class="panel"><div class="aviso alerta">No tienes permiso para registrar.</div></div></div>'; return; }
  cont.innerHTML = '<div class="vacio">Cargando lotes…</div>';
  Promise.all([PB.cargarGeo().catch(function () { return null; }), PB.cargarOpciones()]).then(function () {
    var ult = PB.leer('ultimos', {}) || {};
    var src = g || base || {};
    var st = REG.f = {
      id: g ? g.id : PB.uuid(),
      fecha: g ? g.fecha : PB.hoy(),
      auxiliar: src.auxiliar || ult.auxiliar || (AT.perfil && AT.perfil.nombre) || '',
      fundo: src.fundo || ult.fundo || (PB.fundos().length === 1 ? PB.fundos()[0] : ''),
      lote: src.lote || '', portabin: src.portabin || '', tractor: src.tractor || '',
      tipo_suelo: src.tipo_suelo || '', condicion_suelo: src.condicion_suelo || '',
      consideracion: src.consideracion || '', observaciones: g ? (g.observaciones || '') : ''
    };
    var titulo = nuevo ? (base ? 'Nuevo registro (mismos datos)' : 'Nuevo registro') : 'Editar datos';
    var sug = function (k) {
      var l = PB.sugerencias(k);
      return '<datalist id="dl_' + k + '">' + l.map(function (v) { return '<option value="' + DR.esc(v) + '">'; }).join('') + '</datalist>' +
        (l.length ? '<div class="pb-sugs" data-sug="' + k + '">' + l.slice(0, 5).map(function (v) {
          return '<button type="button" class="opcion chica" data-v="' + DR.esc(v) + '">' + DR.esc(v) + '</button>';
        }).join('') + '</div>' : '');
    };
    cont.innerHTML = '<div class="vista angosta">' +
      '<a class="pb-volver" href="' + (g ? '#registro/' + DR.esc(g.id) : (base ? '#registro/' + DR.esc(base.id) : '#registrar')) + '">' + DR.ICONOS.atras + 'Volver</a>' +
      UI.encabezado('Estudio Portabin › Registrar', titulo, base ? 'Revisa y cambia solo lo que sea distinto.' : 'Completa los datos del portabin que vas a seguir.') +
      '<section class="panel entra"><h2>¿Dónde?</h2><div class="form pb-form-2" id="frmReg">' +
        '<div class="campo"><label>Fundo</label><select id="fFundo"></select></div>' +
        '<div class="campo"><label>Lote</label><select id="fLote"></select></div>' +
      '</div></section>' +
      '<section class="panel entra"><h2>¿Qué equipo?</h2><div class="form pb-form-2">' +
        '<div class="campo"><label>Código portabin</label><input id="fPortabin" maxlength="40" list="dl_portabin" autocomplete="off" value="' + DR.esc(st.portabin) + '" placeholder="Ej. PB-12">' + sug('portabin') + '</div>' +
        '<div class="campo"><label>Código tractor</label><input id="fTractor" maxlength="40" list="dl_tractor" autocomplete="off" value="' + DR.esc(st.tractor) + '" placeholder="Ej. TR-05">' + sug('tractor') + '</div>' +
      '</div></section>' +
      '<section class="panel entra"><h2>Suelo</h2>' +
        '<div class="campo"><label>Tipo de suelo</label><div id="fTipo"></div></div>' +
        '<div class="campo" style="margin-top:12px"><label>Condición del suelo</label><div id="fCond"></div></div>' +
      '</section>' +
      '<details class="panel entra top-mas"' + (!nuevo || st.consideracion || base ? ' open' : '') + '><summary>Más datos <small>fecha, auxiliar, consideración y observaciones</small></summary>' +
        '<div class="form pb-form-2" style="margin-top:12px">' +
        '<div class="campo"><label>Fecha</label><input type="date" id="fFecha" value="' + DR.esc(st.fecha) + '" max="' + PB.hoy() + '"></div>' +
        '<div class="campo"><label>Auxiliar</label><input id="fAuxiliar" maxlength="120" value="' + DR.esc(st.auxiliar) + '"></div>' +
        '<div class="campo ancho"><label>Consideración</label><input id="fConsideracion" maxlength="300" value="' + DR.esc(st.consideracion) + '" placeholder="Ej. lote con pendiente, cama mojada"></div>' +
        '<div class="campo ancho"><label>Observaciones</label><textarea id="fObs" rows="2" maxlength="1000">' + DR.esc(st.observaciones) + '</textarea></div>' +
        '</div></details>' +
      '<div class="pb-form-fin">' + (nuevo
        ? '<button type="button" class="btn sec" id="fSoloGuardar">Solo guardar</button><button type="button" class="btn verde grande" id="fGuardarCrono">Guardar y tomar tiempo</button>'
        : '<a class="btn sec" href="#registro/' + DR.esc(g.id) + '">Cancelar</a><button type="button" class="btn verde grande" id="fSoloGuardar">Guardar cambios</button>') +
      '</div></div>';
    DR.entrarPaneles('#' + cont.id);
    REG.pintarFundos(); REG.pintarLotes();
    REG.pintarOpciones('fTipo', 'TIPO_SUELO', 'tipo_suelo');
    REG.pintarOpciones('fCond', 'CONDICION_SUELO', 'condicion_suelo');
    DR.$('#fFundo').onchange = function () { st.fundo = this.value; st.lote = ''; REG.pintarLotes(); };
    DR.$('#fLote').onchange = function () { st.lote = this.value; };
    DR.$$('[data-sug]').forEach(function (c) {
      var inp = DR.$(c.getAttribute('data-sug') === 'portabin' ? '#fPortabin' : '#fTractor');
      DR.$$('[data-v]', c).forEach(function (b) { b.onclick = function () { inp.value = b.getAttribute('data-v'); }; });
    });
    DR.$('#fSoloGuardar').onclick = function () { REG.guardar(nuevo, false); };
    if (DR.$('#fGuardarCrono')) DR.$('#fGuardarCrono').onclick = function () { REG.guardar(nuevo, true); };
  }).catch(function (e) { UI.error(cont, e); });
};

REG.pintarFundos = function () {
  var st = REG.f, l = PB.fundos().slice();
  if (st.fundo && l.indexOf(st.fundo) < 0) l.unshift(st.fundo);
  DR.$('#fFundo').innerHTML = '<option value="">Elige el fundo</option>' + l.map(function (f) {
    return '<option' + (f === st.fundo ? ' selected' : '') + '>' + DR.esc(f) + '</option>';
  }).join('');
};
REG.pintarLotes = function () {
  var st = REG.f, l = PB.lotesDe(st.fundo).map(function (x) { return x.lote; });
  if (st.lote && l.indexOf(st.lote) < 0) l.unshift(st.lote);
  var sel = DR.$('#fLote');
  sel.disabled = !st.fundo;
  sel.innerHTML = '<option value="">' + (st.fundo ? 'Elige el lote' : 'Primero el fundo') + '</option>' + l.map(function (x) {
    var info = PB.lotesDe(st.fundo).filter(function (y) { return y.lote === x; })[0];
    return '<option value="' + DR.esc(x) + '"' + (x === st.lote ? ' selected' : '') + '>' + DR.esc(x) + (info && info.ha ? ' · ' + DR.num(info.ha, 1) + ' ha' : '') + '</option>';
  }).join('');
};
/** Un solo valor por lista (botones grandes); sin opciones cargadas, casilla de texto. */
REG.pintarOpciones = function (idCont, lista, campo) {
  var st = REG.f, c = DR.$('#' + idCont), ops = PB.opcionesDe(lista).slice();
  if (st[campo] && ops.indexOf(st[campo]) < 0) ops.push(st[campo]);
  if (!ops.length) {
    c.innerHTML = '<input maxlength="80" value="' + DR.esc(st[campo]) + '" placeholder="Escribe">';
    c.querySelector('input').oninput = function () { st[campo] = this.value.trim(); };
    return;
  }
  c.innerHTML = '<div class="opciones">' + ops.map(function (v) {
    return '<button type="button" class="opcion' + (v === st[campo] ? ' activa' : '') + '" data-op="' + DR.esc(v) + '">' + DR.esc(v) + '</button>';
  }).join('') + '</div>';
  DR.$$('[data-op]', c).forEach(function (b) {
    b.onclick = function () {
      var v = b.getAttribute('data-op');
      st[campo] = st[campo] === v ? '' : v;
      DR.$$('[data-op]', c).forEach(function (x) { x.classList.toggle('activa', x.getAttribute('data-op') === st[campo]); });
    };
  });
};

REG.guardar = function (nuevo, crono) {
  var st = REG.f, val = function (id) { var el = DR.$('#' + id); return el ? el.value.trim() : ''; };
  var p = {
    id: st.id, fecha: val('fFecha') || st.fecha, auxiliar: val('fAuxiliar'), fundo: st.fundo, lote: st.lote,
    portabin: val('fPortabin').toUpperCase(), tractor: val('fTractor').toUpperCase(),
    tipo_suelo: st.tipo_suelo || null, condicion_suelo: st.condicion_suelo || null,
    consideracion: val('fConsideracion') || null, observaciones: val('fObs') || null
  };
  var falta = !p.fundo ? 'el fundo' : (!p.lote ? 'el lote' : (!p.portabin ? 'el código del portabin' : (!p.fecha ? 'la fecha' : (!p.auxiliar ? 'el auxiliar' : ''))));
  if (falta) { DR.toast('Falta ' + falta + '.', 'error'); return; }
  if (p.fecha > PB.hoy()) { DR.toast('La fecha no puede ser futura.', 'error'); return; }
  var g = PB.guardarRegistro(p);
  PB.recordarUltimos(p);
  DR.toast(nuevo ? 'Registro guardado.' : 'Datos guardados.');
  if (crono) CRONO.empezar(g.id);
  else location.hash = '#registro/' + g.id;
};

/* ------------------------------------------------ detalle */
/** Si el registro no está en el celular (enlace directo), lo trae del servidor. */
REG.traer = function (id) {
  return Promise.all([
    sb.from('pb_registros').select('*').eq('id', id).maybeSingle(),
    sb.from('pb_recorridos').select('*').eq('registro_id', id).order('numero')
  ]).then(function (r) {
    r.forEach(function (x) { if (x.error) throw new Error(x.error.message); });
    if (!r[0].data) return null;
    var d = PB.local();
    PB.mezclar(d, [r[0].data], r[1].data || [], null);
    PB.ponerLocal(d);
    return d.reg[id];
  });
};

REG.detalle = function (cont, id) {
  REG._contDetalle = cont;
  var g = PB.registro(id);
  if (!g) {
    cont.innerHTML = '<div class="vacio">Buscando el registro…</div>';
    REG.traer(id).then(function (x) {
      if (location.hash !== '#registro/' + id) return;
      if (!x) { cont.innerHTML = '<div class="vista angosta"><div class="panel"><div class="vacio">No se encontró el registro (o se borró).</div><div class="acciones"><a class="btn sec" href="#registrar">Volver a la lista</a></div></div></div>'; return; }
      REG.dibujarDetalle(cont, x);
    }).catch(function (e) { UI.error(cont, e); });
    return;
  }
  REG.dibujarDetalle(cont, g);
};

REG.dibujarDetalle = function (cont, g) {
  var recs = PB.recorridosDe(g.id), est = PB.estado(recs), edita = PB.puedeEditar(g), cr = CRONO.estado(), cola = PB.enCola();
  var dato = function (t, v) { return v ? '<div><small>' + t + '</small><b>' + DR.esc(v) + '</b></div>' : ''; };
  var h = '<div class="vista angosta">' +
    '<a class="pb-volver" href="#registrar">' + DR.ICONOS.atras + 'Lista de registros</a>' +
    '<div class="pb-det-cab entra"><div><small>' + DR.esc(g.codigo || 'Código al subir') + ' · ' + PB.fecha(g.fecha) + '</small>' +
      '<h1>' + DR.esc([g.fundo, g.lote].filter(Boolean).join(' · ')) + '</h1></div>' + REG.estadoPill(est) + '</div>' +
    '<div class="pb-cola-slot"></div>' +
    '<section class="panel entra pb-datos"><div class="pb-datos-grid">' +
      dato('Portabin', g.portabin) + dato('Tractor', g.tractor) + dato('Tipo de suelo', g.tipo_suelo) + dato('Condición', g.condicion_suelo) +
      dato('Auxiliar', g.auxiliar) + dato('Consideración', g.consideracion) + dato('Observaciones', g.observaciones) +
    '</div>' + (edita ? '<div class="acciones"><a class="btn mini sec" href="#registro/' + DR.esc(g.id) + '/editar">Editar datos</a></div>' : '') + '</section>';

  var enCurso = cr && cr.regId === g.id && ((cr.marcas && cr.marcas.length) || PB.recorrido(cr.recId)) ? cr.recId : null;
  if (enCurso) {
    h += '<a class="pb-en-curso entra" href="#recorrido/' + DR.esc(cr.recId) + '"><span class="pb-latido"></span><div><b>Recorrido ' + cr.numero +
      ' en curso</b><small>Toca para volver al cronómetro y a la medición</small></div>' + DR.ICONOS.chevron + '</a>';
  }
  if (!recs.length) h += '<div class="panel entra"><div class="vacio">Aún no hay recorridos. Toca «Tomar tiempo de un recorrido» cuando el portabin vaya a entrar.</div></div>';
  recs.forEach(function (r) { if (r.id !== enCurso) h += REG.tarjetaRecorrido(r, edita, cola[r.id]); });

  if (edita) {
    h += '<button type="button" class="pb-main pb-b-verde" id="dNuevoRec"><b>+ Tomar tiempo de un recorrido</b><small>Recorrido ' + PB.siguienteNumero(g.id) + ' de este registro</small></button>' +
      '<a class="btn sec grande pb-mismos" href="#registro/nuevo/' + DR.esc(g.id) + '">Nuevo registro con los mismos datos</a>' +
      '<section class="panel entra zona-peligro"><h2>Borrar registro</h2><div class="sub">Se borra con sus ' + recs.length + ' recorrido(s). No se puede deshacer.</div>' +
      '<div class="acciones"><button type="button" class="btn sec chico btn-peligro" id="dBorrarReg">Borrar registro</button></div></section>';
  }
  h += '<div class="ayuda-campo pb-ayuda">' + (g.origen === 'EXCEL' ? 'Cargado desde Excel.' : 'Registrado en la app') +
    (g.creado_en ? ' · ' + DR.fechaHora(g.creado_en) : '') + '</div></div>';
  cont.innerHTML = h;
  REG.pintarAviso();
  DR.entrarPaneles('#' + cont.id);

  if (!edita) return;
  DR.$('#dNuevoRec').onclick = function () { CRONO.empezar(g.id); };
  DR.$('#dBorrarReg').onclick = function () {
    PB.confirmar('¿Borrar este registro?', 'Se borran ' + [g.fundo, g.lote].filter(Boolean).join(' · ') + ' y sus ' + recs.length + ' recorrido(s). No se puede deshacer.', 'Sí, borrar', true).then(function (si) {
      if (!si) return;
      if (cr && cr.regId === g.id) CRONO.poner(null);
      PB.borrarRegistro(g.id);
      DR.toast('Registro borrado.');
      location.hash = '#registrar';
    });
  };
  DR.$$('[data-borrar-rec]', cont).forEach(function (b) {
    b.onclick = function () {
      var rid = b.getAttribute('data-borrar-rec'), r = PB.recorrido(rid);
      PB.confirmar('¿Borrar el recorrido ' + (r ? r.numero : '') + '?', 'Se borran sus horas y sus metros. No se puede deshacer.', 'Sí, borrar', true).then(function (si) {
        if (!si) return;
        PB.borrarRecorrido(rid);
        DR.toast('Recorrido borrado.');
        REG.dibujarDetalle(cont, PB.registro(g.id) || g);
      });
    };
  });
};

REG.tarjetaRecorrido = function (r, edita, sinSubir) {
  var faltan = REG.faltan(r), total = null;
  if (r.ingreso_ini && r.fin) total = (new Date(r.fin).getTime() - new Date(r.ingreso_ini).getTime()) / 1000;
  var filas = PB.tramos().map(function (t) {
    var x = window.PBC && PBC.tramo ? PBC.tramo(r, t) : { s: r['s_' + t], m: r['m_' + t], kmh: null };
    x = x || {};
    var m = window.PBC ? PBC.n(r['m_' + t]) : (REG.faltan(r).indexOf(t) < 0 ? Number(r['m_' + t]) : null), met = r.metodo && r.metodo[t];
    var omitido = REG.sinTiempo(r, t);
    var kmh = x.kmh !== undefined && x.kmh !== null ? x.kmh : (m && x.s > 0 ? m / x.s * 3.6 : null);
    var celdaM = m
      ? (edita ? '<a class="pb-m ok" href="#medir/' + DR.esc(r.id) + '/' + t + '">' : '<span class="pb-m ok">') + DR.num(m, m < 100 ? 1 : 0) + ' m' +
        (met ? '<small>' + DR.esc(PB.metodoTxt(met)) + '</small>' : '') + (edita ? '</a>' : '</span>')
      : omitido ? (edita ? '<a class="pb-m sin" href="#medir/' + DR.esc(r.id) + '/' + t + '">Sin tiempo<small>medir es opcional</small></a>' : '<span class="pb-m sin">Sin tiempo</span>')
      : (edita ? '<a class="pb-m falta" href="#medir/' + DR.esc(r.id) + '/' + t + '">' + REG.ICO_REGLA + 'Falta medir</a>' : '<span class="pb-m falta">Falta medir</span>');
    return '<div class="pb-tramo"><div class="pb-tramo-n"><b>' + DR.esc(PB.tramoTxt(t)) + '</b>' + (t === 'carga' ? '<small>' + (r.pallets === null || r.pallets === undefined ? 'pallets: falta' : r.pallets + ' pallet' + (r.pallets === 1 ? '' : 's')) + '</small>' : '') + '</div>' +
      '<div class="pb-tramo-s">' + PB.mmss(x.s) + '</div>' + celdaM +
      '<div class="pb-tramo-v">' + (kmh === null || !isFinite(kmh) ? '—' : '<b>' + DR.num(kmh, 1) + '</b><small>km/h</small>') + '</div></div>';
  }).join('');
  return '<section class="panel entra pb-rec' + (faltan.length ? ' pendiente' : '') + '">' +
    '<div class="pb-rec-cab"><div><b>Recorrido ' + r.numero + '</b><small>' + PB.horaCorta(r.ingreso_ini) + ' → ' + PB.horaCorta(r.fin) +
      (total !== null ? ' · total ' + PB.mmss(total) : '') + (sinSubir ? ' · <span class="pb-sin-subir">sin subir</span>' : '') + '</small></div>' +
      (faltan.length ? '<span class="pill naranja">' + faltan.length + ' por medir</span>' : '<span class="pill verde">Listo</span>') + '</div>' +
    '<div class="pb-tramos"><div class="pb-tramo pb-tramo-tit"><span>Tramo</span><span>Tiempo</span><span>Metros</span><span>Velocidad</span></div>' + filas + '</div>' +
    (r.nota ? '<div class="ayuda-campo" style="margin-top:8px">' + DR.esc(r.nota) + '</div>' : '') +
    (edita ? '<div class="acciones pb-rec-acc"><a class="btn mini sec" href="#recorrido/' + DR.esc(r.id) + '">' + DR.ICONOS.reloj + 'Corregir horas o pallets</a>' +
      '<button type="button" class="btn mini sec btn-peligro" data-borrar-rec="' + DR.esc(r.id) + '">' + REG.ICO_BORRAR + 'Borrar</button></div>' : '') +
    '</section>';
};
