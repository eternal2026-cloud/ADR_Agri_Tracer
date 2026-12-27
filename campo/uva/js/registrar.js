/* ============================================================================
 * registrar.js — CAPTURA SECUENCIAL POR ETAPAS (mismo diseño que Integra Operaciones ·
 * ciclos/captura.js): lista de pallets → asistente por etapas → pantalla de cierre.
 *  · Las etapas dependen del fundo (TC.FLUJOS): 8 en el flujo general, 10 en Casa Chica.
 *  · Se ve UNA etapa a la vez, con el selector de pasos arriba (8 círculos y barra de avance).
 *  · Cada hora tiene su botón «Ahora»; el botón grande inferior siempre dice qué toca marcar.
 *  · Al marcar el fin de una etapa el asistente se queda en ella: el supervisor decide a
 *    cuál pasar (botón «Siguiente» o los pasos de arriba).
 *  · Cosecha, traslado de jaba y armado se toman en paralelo (cualquiera en cualquier orden).
 *    Desde el lecturado, cada etapa se habilita cuando termina aquella de la que depende.
 *  · Datos iniciales (fundo, lote, grupo…): libres en las etapas 1 a 3; hacen falta para pasar
 *    del Lecturado en adelante. El código de pallet se escribe en el Lecturado (etapa 4) y hace
 *    falta para las etapas 5 a 8.
 *  · Los datos de cada etapa se escriben LUEGO de marcar su fin: N° de jabas (armado), N° de
 *    zunchos (enzunchado), pallets totales/cargados (portabin), pallets cargados/total y placa
 *    (carga). Se exigen al cerrar. Solo la planta destino se pide antes del fin del traslado.
 *  · «Unirse por N° de pallet»: el auxiliar que sigue el ciclo desde la carga abre el pallet de
 *    otro equipo o, sin señal, lo crea solo con el N°; Integra junta ambos por N° de pallet + fecha.
 *  · Casa Chica (casi sin señal): cada persona toma sus etapas por separado e Integra los junta sola
 *    si coinciden fundo, grupo, N° de pallet y fecha (0088).
 *  · Desde la lista, cada pallet en curso tiene «Marcar … ahora» para registrar sin entrar.
 * Todo se guarda en el equipo en cada cambio (borrador) y sube solo a Integra (la misma base de la APK).
 * ==========================================================================*/

var REG = { vista: 'lista', id: null, idx: 0, filtro: '', _pct: 0 };

/** Campos propios de la etapa (columnas de la BD), según el flujo del fundo: ver TC.FLUJOS. */
REG.extras = function (r, e) { return TC.flujo(r).extras[e.id] || []; };
/** Dato que hace falta ANTES de marcar el fin (solo la planta destino) o null. */
REG.faltaParaFin = function (r, e) {
  return REG.extras(r, e).filter(function (f) { return f[4] && f[5] && TC.vacio(r, f); })[0] || null;
};
/** Primer dato de la etapa que falta luego de su fin (se escribe después de marcar el fin) o null. */
REG.faltaDato = function (r, e) {
  return REG.extras(r, e).filter(function (f) { return f[4] && TC.vacio(r, f); })[0] || null;
};
REG.MAYUS = { placa: true, pallet: true };
/** Toma lo escrito en los campos de la etapa aunque aún no hayan perdido el foco. */
REG.leerExtras = function (r) {
  DR.$$('[data-x]').forEach(function (inp) { var k = inp.getAttribute('data-x'); r[k] = REG.MAYUS[k] ? inp.value.replace(/\s+/g, '').toUpperCase() : inp.value; });
};

/* ------------------------------------------------ horas */
/** HH:MM escrito a mano → ISO. Referencia: el inicio de la etapa (para el fin) o el fin
 *  de la etapa previa (para el inicio). Si queda más de 6 h antes, es del día siguiente;
 *  si queda poco antes se respeta para que la validación lo marque. */
REG.horaAISO = function (r, etapa, campo, hhmm) {
  if (!hhmm) return '';
  var e = TC.e(r, etapa), x = r.etapas[etapa], ref = null;
  if (campo === 'fin' && x.ini) ref = new Date(x.ini);
  else {
    var d0 = TC.previa(r, e);
    while (d0 && !ref) { var y = r.etapas[d0]; ref = y.fin ? new Date(y.fin) : (y.ini ? new Date(y.ini) : null); d0 = TC.previa(r, TC.e(r, d0)); }
  }
  var p = hhmm.split(':'), d;
  if (ref) {
    d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), +p[0], +p[1], 0);
    if (ref - d > 6 * 3600000) d.setDate(d.getDate() + 1);
  } else {
    var f = r.fecha.split('-');
    d = new Date(+f[0], +f[1] - 1, +f[2], +p[0], +p[1], 0);
  }
  return d.toISOString();
};

/** Etapa que toca ahora: la primera en curso o, si no hay, la primera habilitada que no terminó
 *  (-1 si el ciclo está completo). */
REG.proxima = function (r) {
  var libre = -1, l = TC.etapas(r), desde = -1;
  // Casa Chica, seguido por separado: las etapas anteriores las tiene otra persona; se avanza desde la última hecha aquí.
  if (r.union && TC.flujo(r).id === 'cch') l.forEach(function (e, i) { if (r.etapas[e.id].fin) desde = i; });
  if (desde === l.length - 1) desde = -1;
  for (var i = 0; i < l.length; i++) {
    var e = l[i], x = r.etapas[e.id];
    if (TC.omitida(r, e.id)) continue;
    if (x.ini && !x.fin) return i;
    if (i < desde) continue;
    if (libre < 0 && !x.fin && !TC.bloqueada(r, e)) libre = i;
  }
  return libre;
};
/** Siguiente hora vacía (la que marcaría «Ahora» desde la lista). */
REG.siguienteHora = function (r) {
  if (r.estado === 'cerrado') return null;
  var i = REG.proxima(r);
  if (i < 0) return null;
  var e = TC.etapas(r)[i];
  return { e: e, campo: r.etapas[e.id].ini ? 'fin' : 'ini' };
};
REG.rotHora = function (e, campo) { return (campo === 'ini' ? 'Inicio' : 'Fin') + ' ' + e.minus; };
REG.subtitulo = function (r) { return [r.fundo, r.variedad, r.grupo].filter(Boolean).map(DR.esc).join(' · '); };
REG.datosOrigen = function (r) { return !!(r.fundo && r.lote); };
/** Unido por N° de pallet (auxiliar de carga): los datos iniciales llegan del ciclo de la otra persona. */
REG.listo = function (r) { return REG.datosOrigen(r) || !!r.union; };
/**
 * Qué falta para trabajar en la etapa i (o null): las etapas 1 a 3 no piden nada; desde la 4.ª hacen
 * falta fundo y lote y, en el flujo general, después del Lecturado también el código de pallet.
 * {txt, boton, idx (etapa donde se completa), campo}
 */
REG.requisito = function (r, i) {
  if (i < 3) return null;
  var l = TC.etapas(r), desde = TC.flujo(r).palletDesde, p = desde ? TC.e(r, desde) : null;
  if (!REG.listo(r)) return { txt: 'Completa los datos iniciales (fundo y lote) en la etapa 1 para pasar a ' + l[3].nombre + '.', boton: 'Completar datos iniciales', idx: 0, campo: r.fundo ? '#inLote' : '#inFundo' };
  if (p && i > p.i && !String(r.pallet || '').trim()) return { txt: 'Escribe el código de pallet en la etapa ' + p.pos + ' · ' + p.nombre + '.', boton: 'Escribir código de pallet', idx: p.i, campo: '[data-x="pallet"]' };
  return null;
};

/* ------------------------------------------------ navegación */
VISTAS.registrar = function (cont) {
  var r = REG.id ? (TC.obtener(REG.id) || (REG.nuevoReg && REG.nuevoReg.id === REG.id ? REG.nuevoReg : null)) : null;
  if (REG.vista === 'wiz' && r) return REG.pintarWiz(cont, r, 0);
  if (REG.vista === 'fin' && r) return REG.pintarFin(cont, r);
  REG.pintarLista(cont);
};
/** Abre un pallet (o uno nuevo con id null) en la etapa que toca (o en la etapa idx). */
REG.abrir = function (id, idx) {
  var r = id ? TC.obtener(id) : null;
  if (!r) { r = TC.nuevo(); REG.nuevoReg = r; }
  REG.id = r.id;
  if (r.estado === 'cerrado') REG.vista = 'fin';
  else {
    REG.vista = 'wiz'; var p = REG.proxima(r);
    REG.idx = idx !== undefined ? idx : p < 0 ? TC.etapas(r).length - 1 : p;
    var q = REG.requisito(r, REG.idx);
    if (q && idx === undefined) REG.idx = q.idx;
    REG.et = TC.etapas(r)[REG.idx].id;
  }
  REG._pct = 0;
  APP.ir('registrar');
};
REG.aLista = function () { REG.vista = 'lista'; REG.id = null; APP.ir('registrar'); };

REG.guardar = function (r) {
  TC.guardarRegistro(r);
  if (REG.nuevoReg && REG.nuevoReg.id === r.id) REG.nuevoReg = null;
  APP.estado(); SHEETS.pronto();
};

/* ================================================ LISTA DE PALLETS */
/** soloVer === true: pallet de otro equipo (sin «Marcar … ahora»; se abre en solo lectura). */
/** Línea con el motivo, solo si este pallet del equipo no se pudo subir (rechazo, sesión, conexión). */
REG.motivoTarjeta = function (r, soloVer) {
  if (soloVer === true || !TC.pendiente(r) || !r.error) return '';
  var txt = r.rechazo ? 'No aceptado por Integra: ' + r.rechazo.motivo + ' Sigue guardado en este equipo.' : 'No se pudo subir: ' + r.error;
  return '<div class="cc-sub" style="color:var(--alerta);white-space:normal;text-align:left">' + DR.esc(txt) + '</div>';
};
REG.tarjetaHtml = function (r, i, l, soloVer) {
  var etapas = TC.etapas(r), idx = REG.proxima(r), et = idx > -1 ? etapas[idx] : null, cerrado = r.estado === 'cerrado';
  var seg = etapas.map(function (e, i) {
    var x = r.etapas[e.id];
    return '<i class="' + (TC.omitida(r, e.id) ? 'omitido' : x.fin ? 'hecho' : (i === idx || (x.ini && !x.fin) ? 'actual' : '')) + '" style="--c:' + e.color + '"></i>';
  }).join('');
  var sig = soloVer === true ? null : REG.siguienteHora(r), c = TC.calcular(r), color = et ? et.color : 'var(--dr-verde)';
  var vivo = et && r.etapas[et.id].ini && !r.etapas[et.id].fin;
  var pie = cerrado ? '<span><b>Cerrado</b> · ' + (c.total !== null ? DR.num(c.total, 0) + ' min de ciclo' : 'ver detalle') + '</span>'
    : et ? '<span>Etapa ' + (idx + 1) + ' de ' + etapas.length + ' · ' + (vivo ? 'En curso: ' : 'Siguiente: ') + '<b>' + et.nombre + '</b></span>'
    : '<span><b>Etapas completas</b> · falta cerrar</span>';
  return '<div class="ciclo-item' + (sig ? ' con-rapido' : '') + '" style="--c:' + color + '">' +
    '<button type="button" class="ciclo-card" data-id="' + r.id + '">' +
      '<div class="cc-top"><span class="cc-id">' + (r.pallet ? '<span class="cc-placa cc-pallet">N° ' + DR.esc(r.pallet) + '</span>' : '') + (r.placa ? '<span class="cc-placa">' + DR.esc(r.placa) + '</span>' : '') +
        '<span class="cc-codigo">' + DR.esc(TC.titulo(r)) + '</span></span><span class="cc-hace">' +
        (vivo ? '<span class="vivo" data-ini="' + r.etapas[et.id].ini + '">' + DR.crono(r.etapas[et.id].ini) + '</span>' : DR.hace(r.actualizado)) + '</span></div>' +
      '<div class="cc-sub">' + (REG.subtitulo(r) || 'Sin fundo') + (soloVer === true ? ' · ' + DR.esc(r.registrador || '—') + ' · equipo ' + DR.esc(r.dispositivo || (NUBE.ORIGEN[r.origen] || '')) : '') + '</div>' +
      '<div class="cc-pasos" style="--np:' + etapas.length + '">' + seg + '</div>' +
      '<div class="cc-sig">' + pie + DR.ICO.adelante + '</div>' + REG.motivoTarjeta(r, soloVer) + '</button>' +
    (sig ? '<button type="button" class="cc-rapido" data-rapido="' + r.id + '">' + DR.ICO.reloj +
      '<span>Marcar <b>' + DR.esc(REG.rotHora(sig.e, sig.campo).toLowerCase()) + '</b> ahora</span></button>' : '') +
  '</div>';
};
/** Enlaza tarjetas y «Marcar … ahora» dentro de un contenedor. */
REG.enlazarTarjetas = function (raiz, repintar) {
  DR.$$('.ciclo-card', raiz).forEach(function (b) { b.onclick = function () { REG.abrir(b.getAttribute('data-id')); }; });
  DR.$$('.cc-rapido', raiz).forEach(function (b) {
    b.onclick = function () {
      var r = TC.obtener(b.getAttribute('data-rapido')), sig = r && REG.siguienteHora(r);
      if (!sig) return;
      var q = REG.requisito(r, sig.e.i);
      if (q) { DR.toast(q.txt, 'info'); REG.abrir(r.id, q.idx); return; }
      var falta = sig.campo === 'fin' && REG.faltaParaFin(r, sig.e);
      if (falta) { DR.toast('Antes de terminar ' + sig.e.minus + ' indica: ' + falta[1] + '.', 'info'); REG.abrir(r.id, sig.e.i); return; }
      var antes = r.etapas[sig.e.id][sig.campo];
      r.etapas[sig.e.id][sig.campo] = new Date().toISOString();
      var imposible = TC.horaImposible(r);
      if (imposible) { r.etapas[sig.e.id][sig.campo] = antes; DR.toast(imposible + ' Corrige primero esa hora.', 'error'); REG.abrir(r.id); return; }
      DR.vibrar(25); REG.guardar(r); ALERTAS.sync(r);
      DR.toast(REG.rotHora(sig.e, sig.campo) + ' · ' + DR.hhmm(r.etapas[sig.e.id][sig.campo]) + ' guardado.', 'ok');
      if (DR.anima) anime({ targets: b, scale: [0.94, 1], duration: 380, easing: 'easeOutBack' });
      setTimeout(repintar, DR.anima ? 260 : 0);
    };
  });
};

/**
 * Lista de Registrar (también hace lo que era Inicio): saludo, iniciar pallet, cifras de hoy,
 * pallets en curso de ESTE equipo (se marcan aquí) y los en curso de los DEMÁS equipos y la APK
 * (de Integra: antes no se veían y parecían perdidos; se pueden continuar en este equipo).
 */
REG.pintarLista = function (cont) {
  REG.vista = 'lista'; REG.quitarBarra();
  var hoy = DR.hoyISO(), antes = NUBE.hora, nombre = (TC.cfg.usuario || '').split(' ')[0];
  // Casa Chica tiene otras etapas: su promedio va al lado, nunca mezclado con el de los demás fundos.
  var regsHoy = NUBE.todos().filter(function (r) { return r.fecha === hoy; }), o = RES.resumir(regsHoy);
  var deHoy = RES.flujos(regsHoy).map(function (f) { return { f: f, p: RES.resumir(RES.delFlujo(regsHoy, f)).prom }; }).filter(function (x) { return x.p !== null; });
  cont.innerHTML = '<div class="vista">' +
    '<div class="saludo entra"><div id="uviInicio" class="uvi-caja">' + MASCOTA.svg() + '</div><div><h1>¡Hola, ' + DR.esc(nombre) + '!</h1>' +
      '<p id="fraseInicio">' + MASCOTA.FRASES[0] + '</p></div></div>' +
    '<button class="btn verde bloque grande entra" id="btnNuevoPallet" type="button">' + DR.ICO.mas + '<span>Iniciar nuevo pallet</span></button>' +
    '<button class="btn bloque entra" id="btnUnirse" type="button" style="margin-top:8px">' + DR.ICO.lupa + '<span>Unirse a un pallet por su N° (carga en adelante)</span></button>' +
    '<div class="kpis entra" style="margin-top:14px"><div class="kpi"><b>' + o.n + '</b><span>Cerrados hoy (todos)</span></div>' +
      '<div class="kpi"><b>' + (deHoy.length ? deHoy.map(function (x) { return DR.num(x.p, deHoy.length > 1 ? 0 : 1); }).join(' / ') : '—') + '</b><span>' + (deHoy.length > 1 ? 'Ciclo prom. hoy: general / Casa Chica' : 'Ciclo prom. hoy (min)') + '</span></div>' +
      '<div class="kpi"><b>' + (o.pctMeta !== null ? DR.num(o.pctMeta) + '%' : '—') + '</b><span>Dentro de meta</span></div></div>' +
    '<div id="syncLista" class="entra"></div>' +
    '<div class="buscador entra" style="margin-top:14px">' + DR.ICO.lupa + '<input id="inBuscar" type="search" placeholder="Buscar lote, fundo, placa o grupo…" autocomplete="off" value="' + DR.esc(REG.filtro) + '"></div>' +
    '<div id="listaPallets"></div></div>';
  var pintar = function () {
    var q = DR.sinTildes(REG.filtro || '');
    var coincide = function (r) { return !q || DR.sinTildes([r.lote, r.fundo, r.placa, r.grupo, r.variedad, r.pallet, r.registrador].join(' ')).indexOf(q) > -1; };
    var locales = TC.registros().filter(coincide);
    var curso = locales.filter(function (r) { return r.estado !== 'cerrado'; });
    var cerr = locales.filter(function (r) { return r.estado === 'cerrado' && r.fecha === hoy; });
    var otros = NUBE.todos().filter(function (r) { return !r.local && r.origen !== 'planta' && r.estado !== 'cerrado' && coincide(r); });
    var mp = SHEETS.motivoPendiente(), pend = mp.n;
    DR.$('#syncLista').innerHTML = '<div class="aviso' + (pend ? ' alerta' : ' ok') + '">' +
      (pend ? mp.texto : 'Todo lo de este equipo ya está en Integra.') +
      (NUBE.hora ? ' Última lectura de Integra: ' + DR.hace(NUBE.hora) + '.' : '') + '</div>';
    DR.$('#listaPallets').innerHTML =
      '<div class="sep-titulo">En curso en este equipo (' + curso.length + ')</div>' + (curso.length ? curso.map(REG.tarjetaHtml).join('') : '<div class="vacio">No hay pallets en curso en este equipo.</div>') +
      '<div class="sep-titulo">En curso en otros equipos (' + otros.length + ')</div>' +
      (otros.length ? '<div id="otrosPallets">' + otros.map(function (r) { return REG.tarjetaHtml(r, 0, null, true); }).join('') + '</div>'
        : '<div class="vacio">' + (NUBE.hora ? 'Ningún otro equipo tiene pallets en curso.' : 'Conéctate para ver los pallets de los demás equipos.') + '</div>') +
      (cerr.length ? '<div class="sep-titulo">Cerrados hoy en este equipo (' + cerr.length + ')</div>' + cerr.map(REG.tarjetaHtml).join('') : '');
    REG.enlazarTarjetas(DR.$('#listaPallets'), pintar);
    // Los de otros equipos se abren en solo lectura (con «Continuar en este equipo» si se puede).
    DR.$$('#otrosPallets .ciclo-card').forEach(function (b) { b.onclick = function () { NUBE.abrir(b.getAttribute('data-id')); }; });
  };
  pintar();
  NUBE.cargar().then(function () { if (DR.vista === 'registrar' && REG.vista === 'lista' && NUBE.hora !== antes) pintar(); });
  DR.$('#btnNuevoPallet').onclick = function () { REG.abrir(null); };
  DR.$('#btnUnirse').onclick = REG.unirse;
  DR.$('#inBuscar').oninput = function () { REG.filtro = this.value; pintar(); };
  DR.$('#uviInicio').onclick = function () { MASCOTA.saltar(DR.$('#uviInicio svg')); DR.$('#fraseInicio').innerHTML = MASCOTA.siguienteFrase(); };
  REG.reloj();
  DR.entrarPaneles('#contenido');
};

/** Cronómetros en vivo (tarjetas y etapa abierta). */
REG.reloj = function () {
  clearInterval(DR._tick);
  DR._tick = setInterval(function () { DR.$$('.vivo[data-ini]').forEach(function (d) { d.textContent = DR.crono(d.getAttribute('data-ini')); }); }, 1000);
};

/* ================================================ ASISTENTE POR ETAPAS */
REG.pasosHtml = function (r) {
  var prox = REG.proxima(r);
  return TC.etapas(r).map(function (e, i) {
    var x = r.etapas[e.id], hecho = !!x.fin, actual = i === REG.idx;
    var om = TC.omitida(r, e.id), accesible = actual || om || hecho || !TC.bloqueada(r, e) || i === prox;
    return '<button type="button" class="paso' + (hecho ? ' hecho' : '') + (actual ? ' actual' : '') + (om ? ' omitido' : '') + (x.ini && !x.fin ? ' corriendo' : '') + '" data-paso="' + i + '" style="--c:' + e.color + '"' +
      (accesible ? '' : ' disabled') + ' aria-label="' + (i + 1) + '. ' + e.nombre + (om ? ' (no se hizo)' : '') + '"><i>' + (om ? '–' : hecho && !actual ? DR.ICO.check : (i + 1)) + '</i><span>' + e.corto + '</span></button>';
  }).join('');
};

REG.horaHtml = function (r, e, campo, deshab) {
  var x = r.etapas[e.id], v = x[campo];
  return '<div class="hora' + (v ? ' llena' : '') + '" data-hora="' + e.id + '|' + campo + '">' +
    '<div class="hora-info"><label>' + DR.ICO.check + '<span>' + REG.rotHora(e, campo) + (v && x.editado ? ' · editado' : '') + (v && campo === 'fin' && x.porPlanta ? (x.porCamion ? ' · tomada del mismo camión' : ' · marcada en planta') : '') + '</span></label>' +
      '<input type="time" data-e="' + e.id + '" data-f="' + campo + '" value="' + DR.hhmm(v) + '"' + (deshab ? ' disabled' : '') + '></div>' +
    '<button type="button" class="hora-ahora" data-ahora="' + e.id + '|' + campo + '"' + (deshab ? ' disabled' : '') + '>' + DR.ICO.reloj + '<span>Ahora</span></button>' +
    '<div class="hora-aviso" data-aviso="' + e.id + '|' + campo + '"></div></div>';
};

/** Datos del origen (van en la etapa 1, como en Integra: fundo, lote… y luego los tiempos de cosecha).
 *  La zona no se muestra: sale del fundo. Con permisos, solo los fundos/lotes del perfil y sus líderes. */
REG.origenHtml = function (r) {
  var opt = function (v, sel) { return '<option' + (v === sel ? ' selected' : '') + '>' + DR.esc(v) + '</option>'; };
  var fundos = PERM.fundos().slice(); if (r.fundo && fundos.indexOf(r.fundo) < 0) fundos.unshift(r.fundo);
  var lotes = CAT.filas().filter(function (f) { return r.fundo ? f[1] === r.fundo : fundos.indexOf(f[1]) > -1; })
    .map(function (f) { return f[2]; }).sort(function (a, b) { return a.localeCompare(b, 'es', { numeric: true }); });
  var lideres = PERM.lideres(r.zona, r.fundo, r.lote);
  if (r.grupo && lideres.length && lideres.indexOf(r.grupo) < 0) lideres.unshift(r.grupo);
  var grupo = lideres.length
    ? '<select id="inGrupo"><option value="">— Elegir —</option>' + lideres.map(function (g) { return opt(g, r.grupo); }).join('') + '</select>'
    : '<input id="inGrupo" list="dlGrupos" maxlength="50" autocomplete="off" value="' + DR.esc(r.grupo) + '" placeholder="ej. TOMÁS MENDOZA">' +
      '<datalist id="dlGrupos">' + TC.grupos().map(function (g) { return '<option value="' + DR.esc(g) + '">'; }).join('') + '</datalist>';
  var fl = TC.flujo(r), cch = fl.id === 'cch', sector = CAT.sector(r.fundo, r.lote);
  return '<div class="datos">' +
    '<p class="ayuda-campo ancho" style="margin:0">No hacen falta para las etapas 1 a 3: complétalos antes de pasar a ' + fl.etapas[3].nombre + '.' +
      (cch ? ' <b>Casa Chica tiene su propio ciclo de ' + fl.etapas.length + ' etapas</b>, con remontado y segundo enzunchado.' : ' El código de pallet va en la etapa ' + TC.E.lec.pos + '.') + '</p>' +
    '<div class="campo"><label for="inFundo">Fundo<em>desde etapa 4</em></label><select id="inFundo"><option value="">— Elegir —</option>' + fundos.map(function (f) { return opt(f, r.fundo); }).join('') + '</select></div>' +
    '<div class="campo"><label for="inLote">Lote<em>desde etapa 4</em></label><input id="inLote" list="dlLotes" maxlength="12" autocomplete="off" value="' + DR.esc(r.lote) + '" placeholder="' + (cch ? 'ej. HU32' : 'ej. YU8') + '">' +
      '<datalist id="dlLotes">' + lotes.map(function (l) { return '<option value="' + DR.esc(l) + '">'; }).join('') + '</datalist>' + (sector ? '<div class="ayuda-campo">Sector ' + sector + '</div>' : '') + '</div>' +
    '<div class="campo"><label for="inVariedad">Variedad</label><input id="inVariedad" list="dlVar" maxlength="40" autocomplete="off" value="' + DR.esc(r.variedad) + '">' +
      '<datalist id="dlVar">' + CAT.variedades().map(function (v) { return '<option value="' + DR.esc(v) + '">'; }).join('') + '</datalist></div>' +
    '<div class="campo"><label>Color</label><div class="opciones" id="selColor">' + CAT.COLORES.map(function (c) {
      return '<button type="button" class="opcion' + (r.color === c ? ' activa' : '') + '" data-c="' + c + '">' + c + '</button>'; }).join('') + '</div></div>' +
    '<div class="campo"><label for="inFecha">Fecha · semana <b id="outSemana">' + TC.semana(r.fecha) + '</b></label><input type="date" id="inFecha" value="' + r.fecha + '"></div>' +
    '<div class="campo"><label for="inGrupo">Grupo (líder)<em>al cerrar</em></label>' + grupo + '</div>' +
    '<div class="campo ancho"><label>Pasada</label><div class="opciones" id="selPasada">' + REG.PASADAS.map(function (n) {
      return '<button type="button" class="opcion' + (String(r.pasada) === String(n) ? ' activa' : '') + '" data-p="' + n + '">' + n + '</button>'; }).join('') + '</div></div>' +
    '<div class="ancho" id="avisoLote"></div>' +
  '</div>';
};
REG.PASADAS = [1, 2, 3, 4, 5, 6];

REG.extrasHtml = function (r, e) {
  var l = REG.extras(r, e);
  if (!l.length || TC.omitida(r, e.id)) return '';
  var x = r.etapas[e.id], antes = l.some(function (f) { return f[5]; });
  return '<div class="sep-titulo">Datos de la etapa' + (antes ? '' : x.fin ? ' · escríbelos ahora' : ' · luego del fin') + '</div><div class="datos' + (!antes && x.fin && REG.faltaDato(r, e) ? ' datos-pendientes' : '') + '">' + l.map(function (f) {
    if (f[2] === 'planta') return '<div class="campo ancho"><label>' + f[1] + '<em>obligatorio</em></label><div class="opciones" data-x-opc="planta">' +
      PERM.plantas().map(function (p) { return '<button type="button" class="opcion' + (r.planta === p ? ' activa' : '') + '" data-valor="' + DR.esc(p) + '">' + DR.esc(p) + '</button>'; }).join('') + '</div></div>';
    return '<div class="campo' + (f[0] === 'pallet' ? ' ancho' : '') + '"><label>' + f[1] + (f[4] ? '<em>obligatorio</em>' : '') + '</label><input data-x="' + f[0] + '" type="' + (f[2] === 'number' ? 'number' : 'text') + '" inputmode="' + (f[2] === 'number' ? 'decimal' : 'text') + '"' + (f[2] === 'number' ? ' step="any"' : '') + ' min="0" maxlength="' + (f[0] === 'pallet' ? 20 : 12) + '" autocomplete="off" placeholder="' + f[3] + '" value="' + DR.esc(r[f[0]]) + '"' + (REG.MAYUS[f[0]] ? ' style="text-transform:uppercase"' : '') + '></div>';
  }).join('') + (l.some(function (f) { return f[0] === 'pallet'; }) ? '<div class="ancho" id="avisoPallet">' + REG.avisoPallet(r) + '</div>' : '') + '</div>';
};

/** Interruptor «no se hizo» de las etapas opcionales de Casa Chica. */
REG.omitirHtml = function (r, e) {
  var o = TC.flujo(r).id === 'cch' && TC.OPCIONALES[e.id];
  return o ? '<label class="omitir"><input type="checkbox" id="chkOmitir"' + (TC.omitida(r, e.id) ? ' checked' : '') + '><span><b>' + o[1] + '</b><small>El ciclo sigue sin esta etapa y no cuenta como faltante.</small></span></label>' : '';
};

REG.notaHtml = function (r, e) {
  var x = r.etapas[e.id];
  return '<div class="sep-titulo">Comentario de la etapa</div><div class="datos">' +
    '<div class="campo ancho"><label>Causa de demora</label><select data-causa="' + e.id + '"><option value="">Sin demora</option>' +
      CAT.CAUSAS.map(function (q) { return '<option' + (q === x.causa ? ' selected' : '') + '>' + DR.esc(q) + '</option>'; }).join('') + '</select></div>' +
    '<div class="campo ancho"><label>Comentario</label><textarea data-com="' + e.id + '" maxlength="200" placeholder="Qué pasó en esta etapa">' + DR.esc(x.com) + '</textarea></div></div>';
};

REG.pintarWiz = function (cont, r, direccion) {
  // Si cambió el flujo con la etapa abierta (se eligió Casa Chica o llegó el fundo de otro equipo), se sigue en la misma etapa.
  var etapas = TC.etapas(r), e = etapas[REG.idx];
  if (!e || (REG.et && e.id !== REG.et)) { e = etapas.filter(function (y) { return y.id === REG.et; })[0] || etapas[0]; REG.idx = e.i; }
  REG.et = e.id;
  var omitida = TC.omitida(r, e.id), previa = TC.E[TC.previa(r, e)] || {}, activas = TC.activas(r);
  var x = r.etapas[e.id], c = TC.calcular(r), k = c.etapas[e.id];
  var prox = REG.proxima(r), req = REG.requisito(r, REG.idx), bloq = omitida || TC.bloqueada(r, e) || !!req;
  var pct = prox < 0 ? 100 : Math.round(activas.filter(function (y) { return r.etapas[y.id].fin; }).length / activas.length * 100);
  var vivo = x.ini && !x.fin;
  var espera = k.espera === 0 && e.libre ? '<span class="pill">En paralelo con ' + DR.esc(previa.nombre) + ' (sin espera)</span>'
    : k.espera !== null ? '<span class="pill' + (k.espera < 0 ? ' rojo' : (k.espera > (TC.cfg.metas.espera || 1e9) ? ' naranja' : '')) + '">Espera desde ' + DR.esc(previa.corto) + ': ' + DR.dur(k.espera) + '</span>' : '';
  var estado = omitida ? '<span class="pill">No se hizo en este pallet</span>' : x.fin ? '<span class="pill verde">Completada · ' + DR.dur(k.min) + (k.meta ? (k.min <= k.meta ? ' · en meta' : ' · sobre meta ' + k.meta + ' min') : '') + '</span>'
    : vivo ? '<span class="pill azul">En curso · <b class="vivo" data-ini="' + x.ini + '">' + DR.crono(x.ini) + '</b>' + (k.meta ? ' · meta ' + k.meta + ' min' : '') + '</span>'
    : bloq ? '<span class="pill">' + (req ? DR.esc(req.txt) : 'Se habilita al terminar ' + DR.esc(previa.nombre)) + '</span>' : '';

  var horas = '<div class="horas">' + REG.horaHtml(r, e, 'ini', bloq) + REG.horaHtml(r, e, 'fin', bloq || !x.ini) + '</div>';
  var cuerpo = (e.id === 'cos' ? horas + '<div class="sep-titulo">Datos iniciales del ciclo</div>' + REG.origenHtml(r) : REG.omitirHtml(r, e) + (omitida ? '' : horas) + REG.extrasHtml(r, e)) +
    (r.union && !REG.datosOrigen(r) ? '<div class="aviso" style="margin-top:10px">Unido por N° de pallet: fundo, lote y las etapas anteriores llegan del celular que inició el ciclo cuando suba sus datos.</div>' : '') +
    (omitida ? '' : REG.notaHtml(r, e));
  var grupos = TC.flujo(r).grupos;

  REG.quitarBarra();
  cont.innerHTML = '<div class="vista">' +
    '<div class="wiz-cab"><button type="button" class="wiz-volver" id="btnVolver">' + DR.ICO.atras + '<span>Pallets</span></button>' +
      '<div class="wiz-id"><b>' + DR.esc(r.lote || r.pallet ? TC.titulo(r) : 'Nuevo pallet') + '</b><span>' + (REG.subtitulo(r) || 'Fundo y lote: antes de la etapa 4') + '</span></div></div>' +
    '<div class="pasos-caja' + (grupos ? ' larga' : '') + '" id="pasosCaja" style="--np:' + etapas.length + '">' +
      (grupos ? '<div class="pasos-grupos">' + grupos.map(function (g) { return '<span style="grid-column:span ' + g[1] + '">' + g[0] + '</span>'; }).join('') + '</div>' : '') +
      '<div class="pasos"><div class="pasos-pista"><div class="pasos-relleno" id="pasosRelleno" style="width:' + REG._pct + '%"></div></div>' + REG.pasosHtml(r) + '</div></div>' +
    '<section class="etapa" id="etapaCard" style="--c:' + e.color + '">' +
      '<div class="etapa-cab"><span class="etapa-num">Etapa ' + (REG.idx + 1) + ' de ' + etapas.length + '</span><h2>' + e.nombre + '</h2><p class="etapa-desc">' + e.desc + '</p>' +
        '<div class="pills">' + estado + espera + '</div></div>' + cuerpo +
      '<div class="avisos" id="avisosEtapa"></div></section>' +
    '<div class="resumen-ciclo entra-no"><div><b>' + (c.total !== null ? DR.num(c.total, 0) : DR.num(c.suma + Math.max(0, c.esperas), 0)) + '</b><span>' + (c.total !== null ? 'Ciclo total (min)' : 'Acumulado (min)') + '</span></div>' +
      '<div><b>' + (c.conformacion !== null ? DR.num(c.conformacion, 0) : '—') + '</b><span>Conformación</span></div><div><b>' + DR.num(c.esperas, 0) + '</b><span>Esperas (min)</span></div></div>' +
    TC.barra(c) +
    '<div class="zona-peligro"><button type="button" class="btn-peligro" id="btnEliminar">Eliminar este pallet</button></div></div>';

  REG.ponerBarra(r, e, bloq);
  REG.enlazarWiz(cont, r, e);
  REG.revisar(r, e);
  REG.reloj();
  if (direccion) cont.scrollTop = 0;
  // Con más etapas que ancho de pantalla: la etapa abierta queda al centro.
  var caja = DR.$('#pasosCaja'), pa = DR.$('.paso.actual', caja);
  if (grupos && pa) caja.scrollLeft = pa.offsetLeft - (caja.clientWidth - pa.offsetWidth) / 2;
  var relleno = DR.$('#pasosRelleno');
  if (!DR.anima) { relleno.style.width = pct + '%'; REG._pct = pct; return; }
  anime({ targets: relleno, width: pct + '%', duration: 750, easing: 'easeOutCubic' });
  REG._pct = pct;
  if (direccion) {
    anime({ targets: '#etapaCard', opacity: [0, 1], translateX: [44 * direccion, 0], duration: 420, easing: 'easeOutCubic' });
    anime({ targets: '#etapaCard .hora, #etapaCard .campo, #etapaCard .sep-titulo', opacity: [0, 1], translateY: [12, 0], duration: 380, delay: anime.stagger(35, { start: 140 }), easing: 'easeOutQuad' });
    anime({ targets: '.paso.actual i', scale: [0.55, 1], duration: 700, easing: 'easeOutElastic(1, .55)' });
  }
};

/** Avisos en línea: espera negativa, fin antes del inicio, datos que faltan. */
REG.revisar = function (r, e) {
  var x = r.etapas[e.id], pf = TC.finPrevio(r, e);
  var poner = function (campo, txt) { var a = DR.$('[data-aviso="' + e.id + '|' + campo + '"]'); if (a) { a.textContent = txt; a.parentNode.classList.toggle('con-aviso', !!txt); } };
  poner('ini', pf && !e.libre && x.ini && new Date(x.ini) < new Date(pf)
    ? 'Empieza antes de terminar ' + TC.E[TC.previa(r, e)].nombre + ' (' + DR.hhmm(pf) + ').' + (String(x.com || '').trim() ? ' Explicado en el comentario.' : ' Corrige la hora o explica el motivo en el comentario.') : '');
  poner('fin', x.ini && x.fin && new Date(x.fin) < new Date(x.ini) ? 'El fin es anterior al inicio.' : '');
  var av = DR.$('#avisosEtapa');
  if (av && e.id === 'cos') {
    var f = r.lote ? CAT.lote(r.lote, r.fundo) : null;
    DR.$('#avisoLote').innerHTML = r.lote && !f ? '<div class="aviso">El lote ' + DR.esc(r.lote) + ' no está en el catálogo de ' + DR.esc(r.fundo || 'ese fundo') + '. Se guarda igual; revisa la variedad.</div>' : '';
  }
};

/** Botón grande inferior: siempre dice qué toca hacer. */
REG.ponerBarra = function (r, e, bloq) {
  var b = document.createElement('div'); b.id = 'barraAccion';
  var x = r.etapas[e.id], prox = REG.proxima(r), modo, txt, ico = '';
  var req = REG.requisito(r, REG.idx), dato = x.fin && REG.faltaDato(r, e);
  if (req) { modo = 'req'; txt = req.boton; ico = DR.ICO.adelante; }
  else if (prox < 0) { modo = dato ? 'dato' : 'cerrar'; txt = dato ? 'Escribe: ' + dato[1] : 'Cerrar registro'; ico = dato ? '' : DR.ICO.check; }
  else if (bloq) { modo = 'ir'; txt = (TC.omitida(r, e.id) ? 'Siguiente: ' : 'Ir a ') + TC.etapas(r)[Math.max(0, prox)].nombre; ico = DR.ICO.adelante; }
  else if (!x.ini) { modo = 'ini'; txt = 'Marcar inicio de ' + e.minus; ico = DR.ICO.play; }
  else if (!x.fin) { modo = 'fin'; txt = 'Marcar fin de ' + e.minus; ico = DR.ICO.stop; }
  else if (dato) { modo = 'dato'; txt = 'Escribe: ' + dato[1]; }
  else if (prox > -1) { modo = 'ir'; txt = 'Siguiente: ' + TC.etapas(r)[prox].nombre; ico = DR.ICO.adelante; }
  else { modo = 'cerrar'; txt = 'Cerrar registro'; ico = DR.ICO.check; }
  b.innerHTML = '<button type="button" class="btn grande ' + (modo === 'fin' ? 'naranja' : modo === 'cerrar' ? 'verde' : 'primario') + '" id="btnAccion" data-modo="' + modo + '" style="--c:' + e.color + '">' + ico + '<span>' + DR.esc(txt) + '</span></button>';
  document.body.appendChild(b);
  DR.$('#contenido').classList.add('con-barra');
  DR.$('#btnAccion').onclick = function () {
    var m = this.getAttribute('data-modo');
    if (m === 'req') { REG.irRequisito(r, REG.requisito(r, REG.idx)); return; }
    if (m === 'dato') { REG.enfocarDato(r, e); return; }
    if (m === 'ini' || m === 'fin') { REG.marcar(r, e, m); return; }
    if (m === 'ir') { REG.irEtapa(r, Math.max(0, REG.proxima(r))); return; }
    if (m === 'cerrar') REG.cerrar(r);
  };
  if (DR.anima) anime({ targets: b, translateY: [40, 0], opacity: [0, 1], duration: 380, easing: 'easeOutCubic' });
};
REG.quitarBarra = function () {
  var b = DR.$('#barraAccion'); if (b) b.remove();
  var c = DR.$('#contenido'); if (c) c.classList.remove('con-barra');
};

/** Lleva a la etapa y al campo que faltan (datos iniciales en la etapa 1 o pallet en la 4). */
REG.irRequisito = function (r, q) {
  if (!q) return;
  if (REG.idx !== q.idx) REG.irEtapa(r, q.idx);
  var c = DR.$(q.campo);
  if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); c.focus(); }
};
/** Lleva al primer dato de la etapa que falta (se escribe luego del fin). */
REG.enfocarDato = function (r, e) {
  var f = REG.faltaDato(r, e), c = f && (DR.$('[data-x="' + f[0] + '"]') || DR.$('[data-x-opc="' + f[0] + '"]'));
  if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (c.focus) c.focus(); }
};

/** Otro ciclo con el mismo N° de pallet, la MISMA fecha y el mismo fundo. Desde 0066 Integra solo los junta si
 *  uno de los dos se creó con «Unirse a un pallet por su N°» (continuar sin señal). Dos inicios distintos nunca
 *  se unen: los N° de pallet se repiten entre grupos, así que solo se avisa. Casa Chica es la excepción (0088):
 *  se juntan solos con el mismo fundo, grupo, N° de pallet («0015» = «15») y fecha. */
REG.mismoPallet = function (r) {
  var cch = TC.flujo(r).id === 'cch';
  var llave = function (p) { p = String(p || '').replace(/\s+/g, '').toUpperCase(); return cch && p ? 'N' + p.replace(/^0+/, '') : p; };
  var k = llave(r.pallet), gr = DR.sinTildes(CAT.limpiar(r.grupo));
  if (!k) return null;
  var fu = DR.sinTildes(r.fundo || '');
  return NUBE.todos().filter(function (o) {
    return o.id !== r.id && o.origen === 'integra' && llave(o.pallet) === k && o.fecha === r.fecha &&
      (cch ? TC.flujo(o).id === 'cch' && !!gr && DR.sinTildes(CAT.limpiar(o.grupo)) === gr : !fu || !o.fundo || DR.sinTildes(o.fundo) === fu) && (!PERM.soloPropios() || PERM.esMio(o));
  })[0] || null;
};
REG.avisoPallet = function (r) {
  var o = REG.mismoPallet(r);
  if (TC.flujo(r).id === 'cch') {
    if (!String(r.pallet || '').trim()) return '<div class="ayuda-campo">Si otra persona toma las demás etapas, escribe el N° de pallet: con él y el grupo Integra junta los dos registros.</div>';
    if (!r.grupo) return '<div class="aviso">Falta el grupo (datos iniciales, etapa 1). Integra junta los registros de Casa Chica solo si coinciden fundo, grupo y N° de pallet.</div>';
    if (!o) return '<div class="ayuda-campo">Se junta solo con el registro de otra persona que tenga el mismo grupo (' + DR.esc(r.grupo) + '), N° de pallet y fecha.</div>';
    // Misma persona y mismo celular: Integra no los junta (número repetido por error).
    if (!r.union && !o.union && (o.local || PERM.esMio(o)) && o.dispositivo === r.dispositivo)
      return '<div class="aviso">Ya tienes otro pallet N° ' + DR.esc(r.pallet) + ' de ' + DR.esc(r.grupo) + ' en este equipo. No se juntan: revisa el número.</div>';
    return '<div class="aviso">Coincide con el pallet ' + DR.esc(o.pallet) + ' de ' + DR.esc(o.registrador || 'otro equipo') + ' (' + DR.esc(TC.titulo(o)) +
      '): mismo fundo, grupo y fecha. Al subir, Integra junta los dos en un solo ciclo. Si es otro pallet, corrige el número.</div>';
  }
  if (!o) return '';
  return r.union
    ? '<div class="aviso">Sigues el pallet ' + DR.esc(r.pallet) + ' de ' + DR.esc(o.registrador || 'otro equipo') + ' (' + DR.esc(TC.titulo(o)) +
      '). Al subir, Integra junta tus etapas con las suyas en un solo ciclo.</div>'
    : '<div class="aviso">Ya existe otro pallet N° ' + DR.esc(r.pallet) + ' de hoy: ' + DR.esc(o.registrador || 'otro equipo') + ' (' + DR.esc(TC.titulo(o)) +
      '). Son ciclos distintos y no se unen. Si es el mismo pallet físico, no lo inicies de nuevo: búscalo en «Unirse a un pallet por su N°»; si no, revisa el número.</div>';
};

/**
 * «Unirse a un pallet por su N°»: el auxiliar que sigue el ciclo (de la carga en adelante) busca el
 * N° de pallet entre los ciclos en curso de todos los equipos (como la placa en Arándano) y lo
 * continúa. Sin señal o si aún no aparece, lo crea solo con el N°; al subir, Integra lo une al ciclo
 * del mismo N° de pallet y fecha sin perder los datos de nadie. Es la ÚNICA forma de unir dos ciclos (0066),
 * salvo en Casa Chica (0088): ahí se piden también fundo, grupo y la etapa desde la que se sigue.
 */
REG.unirse = function () {
  var hoy = DR.hoyISO(), q = '', base = TC.nuevo(), hayCch = PERM.fundos().indexOf(TC.FUNDO_CCH) > -1;
  var esCch = function () { return hayCch && TC.flujoDe(DR.$('#unFundo').value).id === 'cch'; };
  var lista = function () {
    var k = q.replace(/\s+/g, '').toUpperCase();
    return NUBE.todos().filter(function (r) {
      return r.origen === 'integra' && r.estado !== 'cerrado' && r.pallet && r.fecha === hoy && (!PERM.soloPropios() || PERM.esMio(r) || !!TC.obtener(r.id)) &&
        (!k || String(r.pallet).toUpperCase().indexOf(k) > -1);
    }).slice(0, 30);
  };
  var pintar = function () {
    var l = lista();
    DR.$('#unLista').innerHTML = l.length ? l.map(function (r) {
      var sit = TC.situacion(r);
      return '<button type="button" class="un-item" data-un="' + DR.esc(r.id) + '"><b>N° ' + DR.esc(r.pallet) + '</b><span>' +
        DR.esc([r.fundo, r.lote, r.registrador].filter(Boolean).join(' · ') || 'Sin datos iniciales') + ' · ' + DR.esc(sit.estado + ': ' + sit.etapa) + '</span></button>';
    }).join('') : '<div class="vacio">' + (NUBE.hora ? 'Ningún pallet en curso con ese N°.' : 'Sin señal: no se ven los pallets de los demás.') + '</div>';
    DR.$$('[data-un]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-un'); DR.cerrarHoja();
        if (TC.obtener(id)) REG.abrir(id); else NUBE.continuar(NUBE.todos().filter(function (x) { return x.id === id; })[0]);
      };
    });
    DR.$('#unCrear').disabled = !q.trim();
  };
  DR.hoja('<h3>Unirse a un pallet</h3><p class="ayuda-campo" style="margin-top:0">Escribe el N° de pallet (el que se ve en el pallet). Toca el que corresponde para seguirlo en este equipo. ' +
    'Si no aparece (otro equipo sin señal), créalo con el N°: al subir, Integra lo junta con el del mismo N° de pallet y fecha.</p>' +
    '<div class="buscador">' + DR.ICO.lupa + '<input id="unPallet" type="search" inputmode="text" autocomplete="off" placeholder="N° de pallet" style="text-transform:uppercase"></div>' +
    '<div id="unLista" style="max-height:40vh;overflow:auto;margin:10px 0"></div>' +
    // Solo quien tiene Casa Chica ve estos datos: allá la unión exige mismo fundo, grupo y N° de pallet.
    (hayCch ? '<div class="campo"><label for="unFundo">Fundo</label><select id="unFundo"><option value="">— Sin indicar —</option>' + PERM.fundos().map(function (f) {
        return '<option' + (f === base.fundo ? ' selected' : '') + '>' + DR.esc(f) + '</option>'; }).join('') + '</select></div>' +
      '<div id="unCch"><div class="campo"><label for="unGrupo">Grupo (líder)<em>obligatorio</em></label><input id="unGrupo" list="unGrupos" maxlength="50" autocomplete="off" value="' + DR.esc(base.grupo) + '">' +
        '<datalist id="unGrupos">' + CAT.unicos(PERM.lideres(PERM.zonaDe(TC.FUNDO_CCH), TC.FUNDO_CCH, '').concat(TC.grupos())).map(function (g) { return '<option value="' + DR.esc(g) + '">'; }).join('') + '</datalist></div>' +
      '<div class="campo"><label for="unEtapa">Seguir desde</label><select id="unEtapa">' + TC.FLUJOS.cch.etapas.map(function (e) {
        return '<option value="' + e.id + '"' + (e.id === 'lec' ? ' selected' : '') + '>' + e.pos + ' · ' + e.nombre + '</option>'; }).join('') + '</select></div>' +
      '<p class="ayuda-campo">Casa Chica: Integra junta los registros solo si coinciden fundo, grupo, N° de pallet y fecha. Escribe el grupo igual que tu compañero.</p></div>' : '') +
    '<button class="btn verde bloque" id="unCrear" type="button" disabled>Crear con este N° y seguir desde la Carga</button>' +
    '<button class="btn bloque" id="unCerrar" type="button" style="margin-top:8px">Cancelar</button>', function () {
      DR.$('#unCerrar').onclick = DR.cerrarHoja;
      DR.$('#unPallet').oninput = function () { q = this.value; pintar(); };
      if (hayCch) {
        DR.$('#unFundo').onchange = function () {
          DR.$('#unCch').classList.toggle('oculto', !esCch());
          DR.$('#unCrear').textContent = esCch() ? 'Crear con este N° y seguir' : 'Crear con este N° y seguir desde la Carga';
        };
        DR.$('#unFundo').onchange();
      }
      DR.$('#unCrear').onclick = function () {
        var r = TC.nuevo(), cch = esCch(), et = cch ? DR.$('#unEtapa').value : 'car';
        if (hayCch) { r.fundo = DR.$('#unFundo').value; r.zona = PERM.zonaDe(r.fundo); }
        if (cch) {
          r.grupo = CAT.limpiar(DR.$('#unGrupo').value);
          if (!r.grupo) { DR.toast('Indica el grupo (líder): sin él Integra no puede juntar el pallet.', 'error'); DR.$('#unGrupo').focus(); return; }
          TC.cfg.ultimo.fundo = r.fundo; TC.cfg.ultimo.zona = r.zona; TC.cfg.ultimo.grupo = r.grupo; TC.guardarCfg();
        }
        r.pallet = q.replace(/\s+/g, '').toUpperCase(); r.union = true; r.fecha = hoy;
        REG.guardar(r); DR.cerrarHoja();
        DR.toast('Pallet ' + r.pallet + ' creado: sigue desde ' + TC.e(r, et).nombre + '. Integra lo une al ciclo de ese pallet al subir.', 'ok');
        REG.abrir(r.id, TC.e(r, et).i);
      };
      pintar();
      NUBE.cargar(true).then(function () { if (DR.$('#unLista')) pintar(); });
      setTimeout(function () { var i = DR.$('#unPallet'); if (i) i.focus(); }, 200);
    });
};

REG.irEtapa = function (r, i) {
  var dir = i > REG.idx ? 1 : -1;
  REG.idx = i; REG.et = TC.etapas(r)[i].id;
  REG.pintarWiz(DR.$('#contenido'), r, dir);
};

/** «Ahora» o botón grande: marca la hora del celular y guarda. Al terminar una etapa se queda
 *  en ella; el supervisor decide luego a qué etapa pasar. */
REG.marcar = function (r, e, campo) {
  var q = REG.requisito(r, e.i);
  if (q) { DR.toast(q.txt, 'info'); REG.irRequisito(r, q); return; }
  if (campo === 'fin') {
    REG.leerExtras(r);
    var falta = REG.faltaParaFin(r, e);
    if (falta) {
      DR.toast('Antes de terminar ' + e.minus + ' indica: ' + falta[1] + '.', 'error');
      var c = DR.$('[data-x="' + falta[0] + '"]') || DR.$('[data-x-opc="' + falta[0] + '"]');
      if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (c.focus) c.focus(); }
      return;
    }
  }
  var antes = r.etapas[e.id][campo];
  r.etapas[e.id][campo] = new Date().toISOString();
  var imposible = TC.horaImposible(r);
  if (imposible) { r.etapas[e.id][campo] = antes; DR.toast(imposible + ' Corrige primero esa hora.', 'error'); return; }
  r.etapas[e.id].editado = false;
  if (campo === 'fin') { delete r.etapas[e.id].porPlanta; delete r.etapas[e.id].porCamion; }
  DR.vibrar(25);
  REG.guardar(r); ALERTAS.sync(r);
  DR.toast(REG.rotHora(e, campo) + ' · ' + DR.hhmm(r.etapas[e.id][campo]) + ' guardado.', 'ok');
  var fila = DR.$('[data-hora="' + e.id + '|' + campo + '"]');
  if (fila && DR.anima) anime({ targets: fila, scale: [0.96, 1], duration: 420, easing: 'easeOutBack' });
  if (campo === 'fin' && e.id === 'arm') DR.toast('Pallet armado: ' + TC.etapas(r)[3].nombre + ' habilitado.', 'info');
  REG.pintarWiz(DR.$('#contenido'), r, 0);
  // Los datos de la etapa se escriben luego del fin: se lleva al primero que falta.
  if (campo === 'fin' && REG.faltaDato(r, e)) { DR.toast('Ahora escribe: ' + REG.faltaDato(r, e)[1] + '.', 'info'); REG.enfocarDato(r, e); }
};

REG.cerrar = function (r) {
  var prob = TC.validar(r, true);
  if (prob) {
    DR.toast(prob, 'error');
    // «Falta completar la etapa 3 · …», «… (etapa Portabin).» o datos del origen (etapa Cosecha).
    var m = /etapa (\d+)/.exec(prob), n = /\(etapa ([^)]+)\)/.exec(prob), en = n && TC.etapas(r).filter(function (x) { return x.nombre === n[1]; })[0];
    var i = m ? +m[1] - 1 : en ? en.i : /datos iniciales|fundo|lote|variedad|grupo/i.test(prob) ? 0 : REG.idx;
    if (i !== REG.idx) REG.irEtapa(r, i); else REG.pintarWiz(DR.$('#contenido'), r, 0);
    DR.$('#avisosEtapa').innerHTML = '<div class="aviso alerta">' + DR.esc(prob) + '</div>';
    return;
  }
  r.estado = 'cerrado'; r.cerrado = new Date().toISOString(); r.error = '';
  REG.guardar(r); ALERTAS.sync(r); SHEETS.auto();
  REG.vista = 'fin';
  REG.pintarFin(DR.$('#contenido'), r);
};

REG.enlazarWiz = function (cont, r, e) {
  var guardar = function () { REG.guardar(r); };
  DR.$('#btnVolver').onclick = function () { REG.aLista(); };
  DR.$$('.paso', cont).forEach(function (p) {
    p.onclick = function () {
      var i = +p.getAttribute('data-paso'), q = REG.requisito(r, i);
      if (q) { DR.toast(q.txt, 'info'); REG.irRequisito(r, q); return; }
      if (i !== REG.idx) REG.irEtapa(r, i);
    };
  });
  DR.$$('.hora-ahora', cont).forEach(function (b) {
    b.onclick = function () { var p = b.getAttribute('data-ahora').split('|'); REG.marcar(r, TC.e(r, p[0]), p[1]); };
  });
  DR.$$('.hora input[type=time]', cont).forEach(function (inp) {
    inp.onchange = function () {
      var id = inp.getAttribute('data-e'), f = inp.getAttribute('data-f');
      REG.leerExtras(r);
      var falta = f === 'fin' && inp.value && REG.faltaParaFin(r, TC.e(r, id));
      if (falta) { DR.toast('Antes de terminar ' + TC.E[id].minus + ' indica: ' + falta[1] + '.', 'error'); inp.value = DR.hhmm(r.etapas[id].fin); return; }
      var previo = { ini: r.etapas[id].ini, fin: r.etapas[id].fin };
      r.etapas[id][f] = REG.horaAISO(r, id, f, inp.value);
      if (f === 'ini' && !inp.value) r.etapas[id].fin = '';
      // Horas imposibles: no se guardan (vuelve la hora anterior), como el orden de horas de Arándano.
      var imposible = TC.horaImposible(r);
      if (imposible) {
        r.etapas[id].ini = previo.ini; r.etapas[id].fin = previo.fin;
        inp.value = DR.hhmm(previo[f]);
        DR.toast(imposible, 'error'); DR.vibrar(60);
        var av = DR.$('#avisosEtapa'); if (av) av.innerHTML = '<div class="aviso alerta">' + DR.esc(imposible) + ' No se guardó.</div>';
        return;
      }
      r.etapas[id].editado = true;
      if (f === 'fin' || !inp.value) { delete r.etapas[id].porPlanta; delete r.etapas[id].porCamion; }
      if (f === 'ini' && !inp.value) r.etapas[id].fin = '';
      guardar(); ALERTAS.sync(r);
      REG.pintarWiz(cont, r, 0);
    };
  });
  if (DR.$('#chkOmitir')) DR.$('#chkOmitir').onchange = function () {
    var k = TC.OPCIONALES[e.id][0], x = r.etapas[e.id], chk = this;
    var poner = function (v) { r[k] = v; guardar(); ALERTAS.sync(r); REG.pintarWiz(cont, r, 0); };
    if (!chk.checked) { poner(''); return; }
    if (!x.ini && !x.fin) { poner('Sí'); return; }
    chk.checked = false;
    DR.confirmar(TC.OPCIONALES[e.id][1], 'Esta etapa ya tiene horas marcadas. Si no se hizo, se borran.', 'Borrar horas', function () { x.ini = x.fin = ''; x.editado = false; poner('Sí'); }, true);
  };
  DR.$$('[data-causa]', cont).forEach(function (s) { s.onchange = function () { r.etapas[e.id].causa = s.value; guardar(); }; });
  DR.$$('[data-com]', cont).forEach(function (t) {
    t.oninput = function () { r.etapas[e.id].com = t.value; guardar(); };
    t.onchange = function () { REG.revisar(r, e); };
  });
  DR.$$('[data-x]', cont).forEach(function (inp) {
    inp.onchange = function () {
      var k = inp.getAttribute('data-x');
      r[k] = REG.MAYUS[k] ? inp.value.replace(/\s+/g, '').toUpperCase() : inp.value; inp.value = r[k]; guardar();
      // El código de pallet habilita las etapas 5 a 8 y avisa si otro equipo tiene el mismo pallet.
      if (k === 'pallet') { REG.pintarWiz(cont, r, 0); return; }
      if (r.etapas[e.id].fin && !REG.faltaDato(r, e)) REG.pintarWiz(cont, r, 0);
    };
  });
  DR.$$('[data-x-opc="planta"] .opcion', cont).forEach(function (b) {
    b.onclick = function () {
      r.planta = b.getAttribute('data-valor'); TC.cfg.ultimo.planta = r.planta; TC.guardarCfg(); guardar();
      DR.$$('[data-x-opc="planta"] .opcion', cont).forEach(function (o) { o.classList.toggle('activa', o === b); });
    };
  });
  DR.$('#btnEliminar').onclick = function () {
    DR.confirmar('Eliminar pallet', 'Se borra del equipo y, si ya se subió, también de Integra en la próxima subida.', 'Eliminar', function () {
      r.estado = 'cerrado'; ALERTAS.sync(r);
      if (TC.obtener(r.id)) TC.eliminar(r.id);
      DR.toast('Pallet eliminado.', 'info'); REG.aLista();
    }, true);
  };
  if (e.id !== 'cos') return;

  /* ---------- datos del origen (etapa 1) ---------- */
  var repintar = function () { REG.pintarWiz(cont, r, 0); };
  /** Si hay lista de líderes para el nuevo fundo/lote y el grupo elegido no está en ella, se limpia. */
  var revisarGrupo = function () {
    var l = PERM.lideres(r.zona, r.fundo, r.lote);
    if (r.grupo && l.length && l.indexOf(r.grupo) < 0) r.grupo = '';
  };
  DR.$('#inFundo').onchange = function () {
    r.fundo = this.value; r.zona = PERM.zonaDe(r.fundo);
    if (r.lote && !CAT.lote(r.lote, r.fundo)) r.lote = '';
    revisarGrupo();
    TC.cfg.ultimo.fundo = r.fundo; TC.cfg.ultimo.zona = r.zona; TC.guardarCfg(); guardar(); repintar();
  };
  DR.$('#inLote').onchange = function () {
    var lote = CAT.limpiar(this.value), f = CAT.lote(lote, r.fundo) || CAT.lote(lote);
    if (lote && !f) {
      var inp = this;
      if (!r.fundo) { DR.toast('El lote ' + lote + ' no está en el catálogo: elige primero el fundo para agregarlo.', 'error'); inp.value = r.lote; return; }
      DR.confirmar('Lote nuevo', 'El lote <b>' + DR.esc(lote) + '</b> no está en el catálogo de <b>' + DR.esc(r.fundo) + '</b>. ¿Agregarlo? Queda guardado en Integra para todos.', 'Agregar lote', function () {
        CAT.agregarLote(r.fundo, lote, r.variedad);
        r.lote = lote; revisarGrupo(); guardar(); repintar();
        DR.toast('Lote ' + lote + ' agregado a ' + r.fundo + '.', 'ok');
      });
      inp.value = r.lote;
      return;
    }
    r.lote = lote;
    // El lote del catálogo define zona, fundo, variedad y color.
    if (f) { r.zona = f[0]; r.fundo = f[1]; r.variedad = f[3]; r.color = CAT.colorDe(f[3]) || r.color; }
    revisarGrupo();
    guardar(); repintar();
  };
  DR.$('#inVariedad').onchange = function () { r.variedad = CAT.normVariedad(this.value); var c = CAT.colorDe(r.variedad); if (c) r.color = c; guardar(); repintar(); };
  DR.$$('#selColor .opcion').forEach(function (b) {
    b.onclick = function () { r.color = b.getAttribute('data-c'); guardar(); DR.$$('#selColor .opcion').forEach(function (x) { x.classList.toggle('activa', x === b); }); };
  });
  DR.$$('#selPasada .opcion').forEach(function (b) {
    b.onclick = function () { r.pasada = b.getAttribute('data-p'); guardar(); DR.$$('#selPasada .opcion').forEach(function (x) { x.classList.toggle('activa', x === b); }); };
  });
  DR.$('#inFecha').onchange = function () { r.fecha = this.value || DR.hoyISO(); DR.$('#outSemana').textContent = TC.semana(r.fecha); guardar(); };
  DR.$('#inGrupo').onchange = function () { r.grupo = CAT.limpiar(this.value); this.value = r.grupo; TC.cfg.ultimo.grupo = r.grupo; TC.guardarCfg(); guardar(); };
};

/* ================================================ CIERRE */
REG.pintarFin = function (cont, r) {
  REG.quitarBarra();
  cont.scrollTop = 0;
  var c = TC.calcular(r), max = 1, activas = TC.activas(r);
  activas.forEach(function (e) { var k = c.etapas[e.id]; max = Math.max(max, (k.min || 0) + Math.max(0, k.espera || 0)); });
  var barras = activas.map(function (e) {
    var k = c.etapas[e.id], w = Math.max(0, k.espera || 0), t = k.min || 0;
    return '<div class="tramo"><div class="tramo-cab"><span><i style="background:' + e.color + '"></i>' + e.pos + '. ' + e.nombre + '</span><b>' + DR.num(t, 0) + ' min' +
      (k.espera !== null ? ' <small>' + (k.espera < 0 ? '· espera ' + DR.num(k.espera, 0) : '+ ' + DR.num(w, 0) + ' espera') + '</small>' : '') + '</b></div>' +
      '<div class="tramo-barra">' + (w ? '<span class="barra-valor" data-ancho="' + (w / max * 100) + '" style="background:var(--espera)"></span>' : '') +
      '<span class="barra-valor" data-ancho="' + (t / max * 100) + '" style="background:' + e.color + '"></span></div></div>';
  }).join('');
  cont.innerHTML = '<div class="vista">' +
    '<div class="fin-ciclo"><svg class="fin-check" viewBox="0 0 120 120" aria-hidden="true"><circle class="fin-aro" cx="60" cy="60" r="52"/><path class="fin-trazo" d="M37 62l15 15 32-34"/></svg>' +
      '<div class="ruta">Pallet cerrado</div><h1>' + DR.esc(TC.titulo(r)) + '</h1><p>' + REG.subtitulo(r) + '</p></div>' +
    '<div class="kpis"><div class="kpi"><b id="finTotal">' + (c.total !== null ? DR.num(c.total, 0) : '—') + '</b><span>Ciclo total (min)</span></div>' +
      '<div class="kpi"><b>' + (c.conformacion !== null ? DR.num(c.conformacion, 0) : '—') + '</b><span>Conformación (min)</span></div>' +
      '<div class="kpi"><b>' + TC.semana(r.fecha) + '</b><span>Semana · ' + DR.fechaCorta(r.fecha) + '</span></div></div>' +
    (c.enMeta !== null ? '<div class="aviso ' + (c.enMeta ? 'ok' : 'alerta') + '" style="margin:-4px 0 12px">' + (c.enMeta ? '✓ Ciclo dentro de la meta' : '⚠ Ciclo por encima de la meta') + ' de ' + c.meta + ' min.</div>' : '') +
    '<div class="tarjeta"><h2>Minutos por etapa</h2><p class="ayuda-campo" style="margin:0 0 10px">Gris: espera antes de la etapa · color: tiempo de la etapa.</p>' + barras + '</div>' +
    '<div class="acciones-fin"><button type="button" class="btn verde grande" id="btnOtro">' + DR.ICO.mas + '<span>Iniciar otro pallet</span></button>' +
      '<button type="button" class="btn" id="btnFinLista">Ver pallets en curso</button>' +
      '<button type="button" class="btn" id="btnCorregir">Corregir una etapa</button></div></div>';
  DR.$('#btnOtro').onclick = function () { REG.abrir(null); };
  DR.$('#btnFinLista').onclick = REG.aLista;
  DR.$('#btnCorregir').onclick = function () {
    DR.confirmar('Corregir pallet', 'El registro vuelve a <b>borrador</b>. Al cerrarlo de nuevo se actualiza en Integra sin duplicarse.', 'Corregir', function () {
      r.estado = 'borrador'; REG.guardar(r); REG.vista = 'wiz'; REG.idx = 0; REG.et = 'cos'; REG._pct = 0; APP.ir('registrar');
    });
  };
  DR.vibrar([40, 60, 90]);
  if (!DR.anima) { DR.$$('.barra-valor', cont).forEach(function (b) { b.style.width = b.getAttribute('data-ancho') + '%'; }); return; }
  anime({ targets: '.fin-check', scale: [0.4, 1], opacity: [0, 1], duration: 800, easing: 'easeOutElastic(1, .6)' });
  anime({ targets: '.fin-trazo', strokeDashoffset: [anime.setDashoffset, 0], duration: 700, delay: 250, easing: 'easeInOutQuad' });
  anime({ targets: '.fin-ciclo .ruta, .fin-ciclo h1, .fin-ciclo p, .kpi, .tarjeta, .acciones-fin .btn', opacity: [0, 1], translateY: [14, 0], duration: 500, delay: anime.stagger(60, { start: 350 }), easing: 'easeOutQuad' });
  DR.$$('.barra-valor', cont).forEach(function (b, i) { anime({ targets: b, width: [0, b.getAttribute('data-ancho') + '%'], duration: 800, delay: 600 + i * 40, easing: 'easeOutCubic' }); });
  if (c.total !== null) DR.contar(DR.$('#finTotal'), Math.round(c.total));
};
