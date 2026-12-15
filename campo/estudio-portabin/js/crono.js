/* ============================================================================
 * crono.js — CRONÓMETRO DEL RECORRIDO (objeto CRONO) · ruta #recorrido/<id>
 * Un botón grande que cambia: Iniciar ingreso → Inicia carga → Inicia salida → Terminar.
 * Cada toque guarda la hora con milisegundos (Date.now()). Al pasar de carga a salida pide
 * el # de pallets (la hora ya quedó marcada: pedirlo no atrasa nada).
 * El estado vive en localStorage (integra.portabin.crono): sobrevive a recargar la página o a
 * salir de la pantalla. Terminar guarda el recorrido (sin metros) en la cola y vuelve al registro.
 * Si el id ya es un recorrido guardado, la pantalla es «Corregir horas» de ese recorrido.
 * ==========================================================================*/
var CRONO = { _t: 0, _wake: null, _down: 0 };

CRONO.CLAVE = 'crono';
/** Toques a menos de 700 ms del anterior se ignoran (doble toque sin querer). */
CRONO.TOQUE_MIN = 700;
CRONO.BOTON = [
  { t: 'Iniciar ingreso', s: 'El portabin entra al lote', c: 'pb-b-verde' },
  { t: 'Inicia carga', s: 'Empieza a cargar pallets', c: 'pb-b-azul' },
  { t: 'Inicia salida', s: 'Terminó de cargar y sale', c: 'pb-b-naranja' },
  { t: 'Terminar', s: 'El portabin salió del lote', c: 'pb-b-rojo' }
];

/* ------------------------------------------------ estado */
CRONO.estado = function () { var s = PB.leer(CRONO.CLAVE, null); return s && s.recId ? s : null; };
CRONO.poner = function (s) {
  PB.escribir(CRONO.CLAVE, s);
  CRONO.persistir(s);
};
/** Guarda el recorrido en curso (horas tomadas y pallets) para medir metros mientras el cronómetro corre.
 *  No toca los metros: esos los guarda la pestaña «Medición». */
CRONO.persistir = function (s) {
  if (!s || !s.recId || !s.regId || !PB.registro(s.regId)) return;
  if (!(s.marcas && s.marcas.length) && !PB.recorrido(s.recId)) return;
  try { PB.guardarRecorrido(CRONO.aRecorrido(s)); } catch (e) { DR.toast(e.message, 'error'); }
};
/** Tramo desde el que se empezó a cronometrar (0 ingreso, 1 carga, 2 salida). */
CRONO.desde = function (s) { var d = Number(s && s.desde) || 0; return d >= 0 && d <= 2 ? d : 0; };
/** Las cuatro marcas (ingreso, carga, salida, fin) con undefined en las que no se tomaron. */
CRONO.completas = function (s) {
  var a = [undefined, undefined, undefined, undefined], d = CRONO.desde(s);
  (s.marcas || []).forEach(function (t, k) { a[d + k] = t; });
  return a;
};
/** Posición del cronómetro: cuántas marcas «van» contando los tramos que se saltaron. */
CRONO.pos = function (s) { return CRONO.desde(s) + ((s.marcas || []).length); };
/** ¿Hay un recorrido cronometrándose? (para no recargar la página ni cerrar por horario). */
CRONO.ocupado = function () { var s = CRONO.estado(); return !!(s && s.marcas && s.marcas.length); };

/**
 * Lógica pura del cronómetro (se prueba sin pantalla).
 * marcar: agrega la marca t (ms) si corresponde; devuelve { ok, fase, pedirPallets, termina }.
 */
CRONO.marcar = function (s, t) {
  s.marcas = s.marcas || [];
  if (CRONO.pos(s) >= 4) return { ok: false, motivo: 'terminado' };
  var ult = s.marcas[s.marcas.length - 1];
  if (ult !== undefined && t - ult < CRONO.TOQUE_MIN) return { ok: false, motivo: 'doble' };
  if (ult !== undefined && t < ult) t = ult;
  s.marcas.push(t);
  var n = CRONO.pos(s);
  return { ok: true, fase: n, primera: s.marcas.length === 1, pedirPallets: n === 3, termina: n === 4 };
};
CRONO.deshacer = function (s) {
  if (!s.marcas || !s.marcas.length) return false;
  s.marcas.pop();
  if (CRONO.pos(s) < 3) s.pallets = null;
  return true;
};
/** Recorrido (para la cola) a partir del estado. */
CRONO.aRecorrido = function (s) {
  var p = { id: s.recId, registro_id: s.regId, numero: s.numero }, m = CRONO.completas(s);
  PB.MARCAS.forEach(function (k, i) { p[k] = m[i] !== undefined ? new Date(m[i]).toISOString() : null; });
  p.pallets = s.pallets === null || s.pallets === undefined || s.pallets === '' ? null : Number(s.pallets);
  return p;
};
/** Segundos de cada tramo y total (en vivo usa `ahora` para el tramo abierto). */
CRONO.tiempos = function (s, ahora) {
  var m = CRONO.completas(s), t = PB.tramos(), r = { tramos: {}, total: null, actual: null }, d = CRONO.desde(s);
  t.forEach(function (tr, i) {
    if (m[i] === undefined) { r.tramos[tr] = null; return; }
    var fin = m[i + 1] !== undefined ? m[i + 1] : ahora;
    r.tramos[tr] = (fin - m[i]) / 1000;
    if (m[i + 1] === undefined) r.actual = tr;
  });
  if ((s.marcas || []).length) r.total = ((m[3] !== undefined ? m[3] : ahora) - m[d]) / 1000;
  return r;
};

/** Segundos → «m:ss.d» para el reloj grande. */
CRONO.reloj = function (seg) {
  if (seg === null || seg === undefined || isNaN(seg)) return '0:00.0';
  var ds = Math.max(0, Math.floor(seg * 10)), m = Math.floor(ds / 600), s = Math.floor((ds % 600) / 10);
  return m + ':' + PB.pad(s) + '.' + (ds % 10);
};

/* ------------------------------------------------ empezar uno nuevo desde el registro */
CRONO.empezar = function (regId) {
  var s = CRONO.estado();
  if (s && s.regId !== regId && ((s.marcas && s.marcas.length) || PB.recorrido(s.recId))) {
    var g = PB.registro(s.regId);
    return PB.confirmar('Hay un recorrido en curso', 'Está corriendo el recorrido ' + s.numero + ' de ' +
      (g ? [g.codigo, g.lote, g.portabin].filter(Boolean).join(' · ') : 'otro registro') + '. Termínalo o cancélalo antes de empezar otro.', 'Ir al recorrido')
      .then(function (ir) { if (ir) location.hash = '#recorrido/' + s.recId; });
  }
  if (s && s.regId === regId) { location.hash = '#recorrido/' + s.recId; return Promise.resolve(); }
  s = { recId: PB.uuid(), regId: regId, numero: PB.siguienteNumero(regId), marcas: [], pallets: null, creado: Date.now() };
  CRONO.poner(s);
  location.hash = '#recorrido/' + s.recId;
  return Promise.resolve();
};

/* ------------------------------------------------ pantalla */
CRONO.pintar = function (cont, recId) {
  CRONO.parar();
  var s = CRONO.estado();
  if (s && s.recId === recId) return CRONO.pintarCrono(cont, s);
  var rec = PB.recorrido(recId);
  if (rec) return CRONO.pintarCorregir(cont, rec);
  cont.innerHTML = '<div class="vista angosta"><div class="panel"><div class="vacio">Este recorrido ya no está en el celular.</div>' +
    '<div class="acciones"><a class="btn sec" href="#registrar">Volver a la lista</a></div></div></div>';
};

CRONO.cabecera = function (g, numero) {
  return '<a class="pb-volver" href="#registro/' + DR.esc(g ? g.id : '') + '">' + DR.ICONOS.atras + 'Volver al registro</a>' +
    '<div class="pb-crono-cab"><div><small>' + DR.esc(g ? (g.codigo || 'Registro nuevo') : '') + '</small>' +
    '<b>Recorrido ' + numero + '</b></div><span>' + DR.esc(g ? [g.fundo, g.lote].filter(Boolean).join(' · ') : '') +
    (g && g.portabin ? '<br>Portabin ' + DR.esc(g.portabin) + (g.tractor ? ' · Tractor ' + DR.esc(g.tractor) : '') : '') + '</span></div>';
};

CRONO.pintarCrono = function (cont, s) {
  CRONO._recId = s.recId;
  var g = PB.registro(s.regId);
  if (!g) {
    cont.innerHTML = '<div class="vista angosta"><div class="panel"><div class="aviso alerta">El registro de este recorrido ya no está. Cancélalo.</div>' +
      '<div class="acciones"><button type="button" class="btn sec" id="crCancelar">Cancelar recorrido</button></div></div></div>';
    DR.$('#crCancelar').onclick = function () { CRONO.poner(null); location.hash = '#registrar'; };
    return;
  }
  var edita = PB.puedeEditar(g);
  cont.innerHTML = '<div class="vista angosta pb-crono">' + CRONO.cabecera(g, s.numero) +
    '<div class="pb-tabs" role="tablist"><button type="button" class="pb-tab" data-tab="tiempo" role="tab">' + DR.ICONOS.reloj + 'Tiempo<small id="crTabT"></small></button>' +
      '<button type="button" class="pb-tab" data-tab="medir" role="tab">' + REG.ICO_REGLA + 'Medición<small id="crTabM"></small></button></div>' +
    '<div id="crTabTiempo">' +
    '<div id="crDesde"></div>' +
    '<section class="panel pb-crono-panel" id="crPanel">' +
      '<div class="pb-fases" id="crFases"></div>' +
      '<div class="pb-reloj-etq" id="crEtq"></div>' +
      '<div class="pb-reloj" id="crReloj">0:00.0</div>' +
      '<div class="pb-reloj-total" id="crTotal"></div>' +
      '<div class="pb-pallets-fila" id="crPallets"></div>' +
    '</section>' +
    (edita ? '<button type="button" class="pb-main" id="crMain"><b></b><small></small></button>' +
      '<div class="pb-crono-acc">' +
        '<button type="button" class="btn sec" id="crDeshacer">↶ Deshacer último toque</button>' +
        '<button type="button" class="btn sec" id="crCorregir">' + DR.ICONOS.reloj + 'Corregir horas</button>' +
      '</div>' +
      '<button type="button" class="pb-link-peligro" id="crCancelar">Cancelar este recorrido</button>'
      : '<div class="aviso alerta">No tienes permiso para registrar recorridos.</div>') +
    '<p class="ayuda-campo pb-ayuda">Toca el botón grande en el momento exacto de cada cambio. Si te equivocas, usa «Deshacer» o «Corregir horas». ' +
    'Los metros puedes medirlos en la pestaña «Medición» aunque el cronómetro siga corriendo, o después desde el registro.</p></div>' +
    '<div id="crTabMedir" hidden><div class="pb-med-tramos" id="crMedTramos"></div><div id="crMedir"></div></div></div>';

  DR.$$('.pb-tab').forEach(function (b) { b.onclick = function () { CRONO.verTab(b.getAttribute('data-tab')); }; });
  CRONO.verTab(CRONO._tab === 'medir' && CRONO._tabRec === s.recId ? 'medir' : 'tiempo');
  if (!edita) return;
  var main = DR.$('#crMain');
  main.addEventListener('pointerdown', function () { CRONO._down = Date.now(); });
  main.onclick = function () {
    var t = CRONO._down && Date.now() - CRONO._down < 1500 ? CRONO._down : Date.now();
    CRONO._down = 0;
    CRONO.tocar(t);
  };
  DR.$('#crDeshacer').onclick = function () {
    var st = CRONO.estado();
    if (!st || !CRONO.deshacer(st)) return;
    CRONO.poner(st);
    DR.vibrar(30);
    DR.toast('Se quitó el último toque.', 'info');
    CRONO.refrescar();
  };
  DR.$('#crCorregir').onclick = function () { CRONO.hojaCorregir(); };
  DR.$('#crCancelar').onclick = function () {
    PB.confirmar('¿Cancelar este recorrido?', 'Se pierden las horas y los metros tomados de este recorrido. El registro queda igual.', 'Sí, cancelar', true).then(function (si) {
      if (!si) return;
      if (MEDIR.ocupado()) MEDIR.cerrar();
      MEDIR.borrarBorrador();
      CRONO.poner(null);
      if (PB.recorrido(s.recId)) PB.borrarRecorrido(s.recId);
      CRONO.soltarWake();
      location.hash = '#registro/' + s.regId;
    });
  };
  CRONO.refrescar();
  CRONO._t = setInterval(CRONO.tic, 100);
};

CRONO.tocar = function (t) {
  var s = CRONO.estado();
  if (!s) return;
  var r = CRONO.marcar(s, t);
  if (!r.ok) return;
  CRONO.poner(s);
  DR.vibrar(r.termina ? [60, 60, 60] : 50);
  DR.desbloquearAudio(); DR.sonar(true);
  if (r.primera) CRONO.pedirWake();
  if (r.termina) { CRONO.terminar(s); return; }
  CRONO.refrescar();
  if (r.pedirPallets) CRONO.hojaPallets();
};

CRONO.terminar = function (s) {
  try {
    PB.guardarRecorrido(CRONO.aRecorrido(s));
  } catch (e) { DR.toast(e.message, 'error'); return; }
  CRONO.poner(null);
  CRONO.soltarWake();
  CRONO.parar();
  var tm = CRONO.tiempos(s, Date.now()), rec = PB.recorrido(s.recId), faltan = rec ? REG.faltan(rec) : PB.tramos();
  DR.toast('Recorrido ' + s.numero + ' guardado (' + PB.mmss(tm.total) + ').' + (faltan.length ? ' Falta medir ' + faltan.length + ' tramo(s).' : ''));
  // Si está midiendo (caminata con GPS o regla sin guardar), sigue en la pestaña «Medición».
  if ((CRONO._tab === 'medir' || MEDIR.ocupado()) && DR.$('#crTabMedir') && MEDIR.st) {
    DR.$('#crTabTiempo').innerHTML = '<section class="panel"><div class="aviso">Recorrido ' + s.numero + ' terminado: ' + PB.mmss(tm.total) + ' en total.</div>' +
      '<div class="acciones"><a class="btn sec" href="#registro/' + DR.esc(s.regId) + '">Ir al registro</a></div></section>';
    if (DR.$('#crTabT')) DR.$('#crTabT').textContent = 'listo';
    CRONO.verTab('medir');
    return;
  }
  location.hash = '#registro/' + s.regId;
};

/** Repinta fases, botón y pallets (el reloj lo mueve tic()). */
CRONO.refrescar = function () {
  var s = CRONO.estado();
  if (!s || !DR.$('#crPanel')) return;
  var n = CRONO.pos(s), d = CRONO.desde(s), tm = CRONO.tiempos(s, Date.now()), nada = !s.marcas.length;
  DR.$('#crFases').innerHTML = PB.tramos().map(function (tr, i) {
    var cls = i < d ? 'saltado' : (i < n - 1 || n === 4 ? 'hecho' : (i === n - 1 && !nada ? 'actual' : ''));
    return '<div class="pb-fase ' + cls + '"><small>' + (i + 1) + '</small><b>' + DR.esc(PB.tramoTxt(tr)) + '</b><span>' +
      (cls === 'saltado' ? 'sin tiempo' : tm.tramos[tr] === null ? '—' : (cls === 'actual' ? 'en curso' : PB.mmss(tm.tramos[tr]))) + '</span></div>';
  }).join('');
  var dd = DR.$('#crDesde');
  if (dd) {
    dd.innerHTML = nada && PB.puedeEditar(PB.registro(s.regId)) ? '<div class="pb-desde"><span>Empezar en</span>' + PB.tramos().map(function (tr, i) {
      return '<button type="button" class="pb-chip' + (i === d ? ' activo' : '') + '" data-desde="' + i + '">' + DR.esc(PB.tramoTxt(tr)) + '</button>';
    }).join('') + '<small>Si llegaste tarde, empieza en la carga o en la salida: el tramo anterior queda sin tiempo.</small></div>' : '';
    DR.$$('[data-desde]').forEach(function (b) {
      b.onclick = function () {
        var st = CRONO.estado();
        if (!st || st.marcas.length) return;
        st.desde = Number(b.getAttribute('data-desde'));
        CRONO.poner(st);
        CRONO.refrescar();
      };
    });
  }
  if (DR.$('#crTabT')) DR.$('#crTabT').textContent = nada ? '' : (n === 4 ? 'listo' : 'en curso');
  var b = DR.$('#crMain');
  if (b) {
    var bt = CRONO.BOTON[Math.min(n, 3)];
    b.className = 'pb-main ' + bt.c;
    b.querySelector('b').textContent = bt.t;
    b.querySelector('small').textContent = bt.s;
  }
  if (DR.$('#crDeshacer')) DR.$('#crDeshacer').disabled = nada;
  var p = DR.$('#crPallets');
  p.innerHTML = n >= 3 ? '<span>Pallets cargados: <b>' + (s.pallets === null || s.pallets === undefined ? 'falta' : DR.esc(s.pallets)) + '</b></span>' +
    '<button type="button" class="btn mini sec" id="crPalBtn">' + (s.pallets === null || s.pallets === undefined ? 'Poner' : 'Cambiar') + '</button>' : '';
  if (DR.$('#crPalBtn')) DR.$('#crPalBtn').onclick = CRONO.hojaPallets;
  CRONO.tic();
};

CRONO.tic = function () {
  var el = DR.$('#crReloj');
  if (!el) { CRONO.parar(); return; }
  var s = CRONO.estado();
  if (!s) return;
  var tm = CRONO.tiempos(s, Date.now()), n = s.marcas.length;
  DR.$('#crEtq').textContent = !s.marcas.length ? 'Listo para empezar' : 'Tiempo de ' + PB.tramoTxt(tm.actual || PB.tramos()[2]).toLowerCase();
  el.textContent = CRONO.reloj(tm.actual ? tm.tramos[tm.actual] : 0);
  DR.$('#crTotal').textContent = n ? 'Total del recorrido ' + CRONO.reloj(tm.total) :
    'Toca «' + CRONO.BOTON[CRONO.desde(s)].t + '» en el momento exacto';
};

CRONO.parar = function () { clearInterval(CRONO._t); CRONO._t = 0; };

/* ------------------------------------------------ pallets */
CRONO.hojaPallets = function () {
  var s = CRONO.estado();
  if (!s) return;
  CRONO.pedirNumero('¿Cuántos pallets cargó?', 'Pallets cargados en este recorrido.', s.pallets).then(function (v) {
    if (v === undefined) return;
    var st = CRONO.estado();
    if (!st) return;
    st.pallets = v;
    CRONO.poner(st);
    CRONO.refrescar();
  });
};
/** Hoja con botones 1–8 y casilla; resuelve el número, null (vacío) o undefined (después). */
CRONO.pedirNumero = function (titulo, texto, actual) {
  return new Promise(function (resolve) {
    var botones = '';
    for (var i = 1; i <= 8; i++) botones += '<button type="button" class="pb-num-btn' + (Number(actual) === i ? ' activo' : '') + '" data-n="' + i + '">' + i + '</button>';
    UI.abrirHoja('<div class="pb-hoja"><h2>' + DR.esc(titulo) + '</h2><p class="pb-hoja-txt">' + DR.esc(texto) + '</p>' +
      '<div class="pb-num-grid">' + botones + '</div>' +
      '<div class="campo"><label>Otro número</label><input type="number" inputmode="numeric" min="0" max="50" step="1" id="pbNum" value="' +
        (actual === null || actual === undefined ? '' : DR.esc(actual)) + '"></div>' +
      '<div class="pb-hoja-acc"><button type="button" class="btn sec" id="pbNumDespues">Después</button>' +
      '<button type="button" class="btn verde" id="pbNumOk">Guardar</button></div></div>', { fija: true });
    var listo = false, fin = function (v) { if (listo) return; listo = true; UI.cerrarHoja(); resolve(v); };
    DR.$$('.pb-num-btn').forEach(function (b) { b.onclick = function () { fin(Number(b.getAttribute('data-n'))); }; });
    DR.$('#pbNumDespues').onclick = function () { fin(undefined); };
    DR.$('#pbNumOk').onclick = function () {
      var v = DR.$('#pbNum').value.trim();
      if (v === '') { fin(null); return; }
      var n = Number(v);
      if (!isFinite(n) || n < 0 || n > 50 || Math.round(n) !== n) { DR.toast('Escribe un número entero de 0 a 50.', 'error'); return; }
      fin(n);
    };
  });
};

/* ------------------------------------------------ corregir horas */
/** epoch ms → «HH:MM:SS.mmm» local (para <input type="time" step="0.001">). */
CRONO.aHora = function (ms) {
  if (ms === null || ms === undefined || isNaN(ms)) return '';
  var d = new Date(ms);
  return PB.localDe(d).substring(11, 19) + '.' + ('00' + d.getMilliseconds()).slice(-3);
};
/** «HH:MM[:SS[.mmm]]» sobre el día de `base` (ms) → epoch ms; null si no se entiende. */
CRONO.deHora = function (txt, base) {
  var m = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,3}))?)?$/.exec(String(txt || '').trim());
  if (!m) return null;
  var d = new Date(base || Date.now());
  var ms = m[4] ? Number((m[4] + '00').substring(0, 3)) : 0;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), +m[1], +m[2], +(m[3] || 0), ms).getTime();
};
/** Valida y arma las marcas desde las casillas; cruza la medianoche si una hora es menor que la anterior. */
CRONO.leerHoras = function (valores, base, desde) {
  var res = [], previo = null, o = desde || 0;
  for (var i = 0; i < valores.length; i++) {
    var v = String(valores[i] || '').trim();
    if (!v) break;
    var t = CRONO.deHora(v, previo !== null ? previo : base);
    if (t === null) return { error: 'La hora de «' + CRONO.nombreMarca(i + o) + '» no es válida.' };
    if (previo !== null && t < previo) t += 86400000;   // pasó la medianoche
    if (previo !== null && t - previo > 12 * 3600000) return { error: '«' + CRONO.nombreMarca(i + o) + '» quedó más de 12 horas después de la anterior. Revisa las horas.' };
    res.push(t);
    previo = t;
  }
  for (var j = res.length; j < valores.length; j++) {
    if (String(valores[j] || '').trim()) return { error: 'Falta la hora de «' + CRONO.nombreMarca(res.length + o) + '».' };
  }
  return { marcas: res };
};
CRONO.nombreMarca = function (i) {
  return ['Inicio del ingreso', 'Inicio de la carga', 'Inicio de la salida', 'Fin'][i];
};
CRONO.casillasHoras = function (marcas, total, desde) {
  var h = '<div class="pb-horas">';
  for (var i = desde || 0; i < total; i++) {
    h += '<div class="campo"><label>' + CRONO.nombreMarca(i) + '</label><input type="time" step="0.001" data-marca="' + i + '" value="' + CRONO.aHora(marcas[i]) + '"></div>';
  }
  return h + '</div><div class="ayuda-campo">Hora con segundos y milisegundos (ej. 07:42:15.318).</div>';
};

/** Hoja para el recorrido que está corriendo: solo las marcas ya tomadas. */
CRONO.hojaCorregir = function () {
  var s = CRONO.estado();
  if (!s) return;
  if (!s.marcas.length) { DR.toast('Aún no hay horas tomadas.', 'info'); return; }
  UI.abrirHoja('<div class="pb-hoja"><h2>Corregir horas</h2><p class="pb-hoja-txt">Cambia la hora que tomaste mal. El tramo en curso sigue corriendo.</p>' +
    CRONO.casillasHoras(CRONO.completas(s), CRONO.pos(s), CRONO.desde(s)) +
    '<div class="pb-hoja-acc"><button type="button" class="btn sec" id="pbHorNo">Cancelar</button><button type="button" class="btn verde" id="pbHorOk">Guardar horas</button></div></div>');
  DR.$('#pbHorNo').onclick = UI.cerrarHoja;
  DR.$('#pbHorOk').onclick = function () {
    var st = CRONO.estado();
    if (!st) { UI.cerrarHoja(); return; }
    var r = CRONO.leerHoras(DR.$$('[data-marca]').map(function (i) { return i.value; }), st.marcas[0], CRONO.desde(st));
    if (r.error) { DR.toast(r.error, 'error'); return; }
    if (r.marcas.length !== st.marcas.length) { DR.toast('Completa todas las horas.', 'error'); return; }
    if (r.marcas[r.marcas.length - 1] > Date.now() + 1000) { DR.toast('Una hora quedó en el futuro.', 'error'); return; }
    st.marcas = r.marcas;
    CRONO.poner(st);
    UI.cerrarHoja();
    CRONO.refrescar();
    DR.toast('Horas corregidas.');
  };
};

/** Pantalla #recorrido/<id> de un recorrido ya guardado: corregir horas, pallets y nota. */
CRONO.pintarCorregir = function (cont, rec) {
  var g = PB.registro(rec.registro_id), edita = PB.puedeEditar(g);
  var marcas = PB.MARCAS.map(function (k) { return rec[k] ? new Date(rec[k]).getTime() : undefined; });
  var desde = 0;
  while (desde < 3 && marcas[desde] === undefined && marcas.slice(desde + 1).some(function (x) { return x !== undefined; })) desde++;
  var dis = edita ? '' : ' disabled';
  cont.innerHTML = '<div class="vista angosta">' + CRONO.cabecera(g || { id: rec.registro_id }, rec.numero) +
    '<section class="panel entra"><h2>Corregir horas</h2><div class="sub">Horas de cada cambio de tramo. Los segundos se recalculan solos.</div>' +
      '<div id="corHoras">' + CRONO.casillasHoras(marcas, 4, desde) + '</div>' +
      '<div class="form pb-form-2" style="margin-top:12px">' +
        '<div class="campo"><label>Pallets cargados</label><input type="number" inputmode="numeric" min="0" max="50" step="1" id="corPallets" value="' +
          (rec.pallets === null || rec.pallets === undefined ? '' : DR.esc(rec.pallets)) + '"' + dis + '></div>' +
        '<div class="campo ancho"><label>Nota del recorrido</label><textarea id="corNota" rows="2" maxlength="500"' + dis + '>' + DR.esc(rec.nota || '') + '</textarea></div>' +
      '</div>' +
      (edita ? '<div class="acciones"><a class="btn sec" href="#registro/' + DR.esc(rec.registro_id) + '">Cancelar</a>' +
        '<button type="button" class="btn verde" id="corGuardar">Guardar cambios</button></div>' : '') +
    '</section></div>';
  DR.entrarPaneles('#' + cont.id);
  if (!edita) { DR.$$('[data-marca]').forEach(function (i) { i.disabled = true; }); return; }
  DR.$('#corGuardar').onclick = function () {
    var r = CRONO.leerHoras(DR.$$('[data-marca]').map(function (i) { return i.value; }), marcas[desde] || Date.now(), desde);
    if (r.error) { DR.toast(r.error, 'error'); return; }
    if (r.marcas.length < 4 - desde) { DR.toast('Faltan horas: completa hasta el fin del recorrido.', 'error'); return; }
    r.marcas = [undefined, undefined, undefined].slice(0, desde).concat(r.marcas);
    var pv = DR.$('#corPallets').value.trim(), pal = pv === '' ? null : Number(pv);
    if (pal !== null && (!isFinite(pal) || pal < 0 || pal > 50 || Math.round(pal) !== pal)) { DR.toast('Pallets: un número entero de 0 a 50.', 'error'); return; }
    var p = { id: rec.id, registro_id: rec.registro_id };
    PB.MARCAS.forEach(function (k, i) {
      if (r.marcas[i] === undefined) return;
      var iso = new Date(r.marcas[i]).toISOString();
      if (!rec[k] || new Date(rec[k]).getTime() !== r.marcas[i]) p[k] = iso;
    });
    if (pal !== (rec.pallets === undefined ? null : rec.pallets)) p.pallets = pal;
    var nota = DR.$('#corNota').value.trim();
    if (nota !== (rec.nota || '')) p.nota = nota || null;
    try { PB.guardarRecorrido(p); } catch (e) { DR.toast(e.message, 'error'); return; }
    DR.toast('Recorrido corregido.');
    location.hash = '#registro/' + rec.registro_id;
  };
};

/* ------------------------------------------------ pantalla despierta mientras corre */
CRONO.pedirWake = function () {
  try {
    if (!navigator.wakeLock || CRONO._wake) return;
    navigator.wakeLock.request('screen').then(function (w) {
      CRONO._wake = w;
      w.addEventListener('release', function () { CRONO._wake = null; });
    }).catch(function () { /* sin permiso */ });
  } catch (e) { /* sin Wake Lock */ }
};
CRONO.soltarWake = function () {
  try { if (CRONO._wake) CRONO._wake.release(); } catch (e) { /* ya liberado */ }
  CRONO._wake = null;
};
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible' && DR.$('#crReloj') && CRONO.ocupado()) { CRONO.pedirWake(); CRONO.refrescar(); }
});

/* ------------------------------------------------ pestañas «Tiempo» y «Medición»
 * Las dos viven en la misma pantalla (#recorrido/<id>): cambiar de pestaña no para
 * el cronómetro ni la caminata con GPS. Cada tramo se mide en cualquier orden. */
CRONO._tab = 'tiempo';
CRONO.verTab = function (tab) {
  var tt = DR.$('#crTabTiempo'), tm = DR.$('#crTabMedir');
  if (!tt || !tm) return;
  CRONO._tab = tab; CRONO._tabRec = CRONO._recId;
  DR.$$('.pb-tab').forEach(function (b) { var on = b.getAttribute('data-tab') === tab; b.classList.toggle('activo', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
  tt.hidden = tab !== 'tiempo';
  tm.hidden = tab !== 'medir';
  CRONO.pintarTramosMedir(CRONO._recId);
  if (tab !== 'medir') return;
  if (!DR.$('#mdMapa')) {
    var rec = PB.recorrido(CRONO._recId), faltan = rec ? REG.faltan(rec) : PB.tramos();
    CRONO.abrirMedir(CRONO._tramoMed && CRONO._tramoRec === CRONO._recId ? CRONO._tramoMed : (faltan[0] || 'ingreso'));
  } else if (MEDIR.mapa) {
    setTimeout(function () { try { MEDIR.mapa.invalidateSize(); } catch (e) { /* sin mapa */ } }, 30);
  }
};
/** Botones de tramo en «Medición»: metros guardados o «falta». */
CRONO.pintarTramosMedir = function (recId) {
  var c = DR.$('#crMedTramos');
  if (!c) return;
  var rec = PB.recorrido(recId) || {}, medidos = 0;
  c.innerHTML = PB.tramos().map(function (t) {
    var m = window.PBC ? PBC.n(rec['m_' + t]) : rec['m_' + t];
    if (m !== null && m !== undefined) medidos++;
    return '<button type="button" class="pb-med-tr' + (t === CRONO._tramoMed ? ' activo' : '') + (m !== null && m !== undefined ? ' ok' : '') + '" data-medtr="' + t + '">' +
      '<b>' + DR.esc(PB.tramoTxt(t)) + '</b><small>' + (m !== null && m !== undefined ? DR.num(m, m < 100 ? 1 : 0) + ' m' : 'falta medir') + '</small></button>';
  }).join('');
  DR.$$('[data-medtr]').forEach(function (b) { b.onclick = function () { CRONO.abrirMedir(b.getAttribute('data-medtr')); }; });
  if (DR.$('#crTabM')) DR.$('#crTabM').textContent = medidos + '/3';
};
/** Abre la medición de un tramo dentro de la pestaña (sin esperar a que termine el cronómetro ni otro tramo). */
CRONO.abrirMedir = function (t) {
  var slot = DR.$('#crMedir'), recId = CRONO._recId;
  if (!slot || !recId) return;
  if (MEDIR.st && MEDIR.st.tramo !== t && MEDIR.ocupado()) {
    DR.toast('Termina la caminata de ' + PB.tramoTxt(MEDIR.st.tramo).toLowerCase() + ' y guarda sus metros antes de medir otro tramo.', 'error');
    return;
  }
  var s = CRONO.estado(), rec = PB.recorrido(recId);
  var stub = { id: recId, registro_id: s ? s.regId : (rec && rec.registro_id), numero: s ? s.numero : (rec && rec.numero), ruta: {}, metodo: {} };
  CRONO._tramoMed = t; CRONO._tramoRec = recId;
  MEDIR.pintar(slot, recId, t, { embebido: true, stub: stub, alGuardar: function () {
    CRONO.pintarTramosMedir(recId);
    var r = PB.recorrido(recId), faltan = r ? REG.faltan(r) : [];
    if (!CRONO.estado() && !faltan.length) {   // cronómetro terminado y todo medido
      location.hash = '#registro/' + (r ? r.registro_id : stub.registro_id);
      return;
    }
    CRONO.abrirMedir(faltan.filter(function (x) { return x !== t; })[0] || t);
  } });
  CRONO.pintarTramosMedir(recId);
};
