/* ============================================================================
 * bimanual.js — PESTAÑA BIMANUAL DE LA EVALUACIÓN (objeto BIM)
 * Tres segmentos: Tomar | Pasos | Resumen.
 * Tomar: diagrama bimanual cronometrado con milisegundos. Un mismo botón hace
 * INICIO y FIN (solo cambian el texto y la clase); se mide con performance.now()
 * y el ev.timeStamp del pointerdown. El estado en curso vive en
 * localStorage (integra.poda.bim.<evalId>) con t0_epoch para recuperarse tras una
 * recarga (esa medición queda «interrumpido»). Cada muestra cerrada va a la cola
 * integra.poda.pend.bim.<evalId> y sube con UNA llamada a rpc_poda_guardar_muestra
 * (id uuid del celular: reintentar no duplica).
 * Pasos: catálogo poda_bim_pasos (rpc_poda_guardar_paso / rpc_poda_ordenar_pasos;
 * quitar = guardar_paso con activo:false).
 * Resumen: BIMRES (bim-resumen.js) con los datos de esta evaluación.
 * ==========================================================================*/
var BIM = { sucio: false, seg: 'tomar', st: null, cont: null, _raf: 0, _wake: null, _quiereWake: false, _t0: null, _run: null, _ult: -1e9, _conf: false, _subiendo: null };

/** Toques dentro de 250 ms del anterior se ignoran; un paso de menos de 100 ms se rechaza; más de 60 s pregunta. */
BIM.TOQUE_MIN = 80;  // anti-rebote de un mismo toque; el mínimo real de un paso es PASO_MIN
BIM.PASO_MIN = 100;
BIM.PASO_AVISO = 60000;
/** Tope de poda_bim_tiempos.ms (check 0–600000 en la migración 0081). */
BIM.PASO_MAX = 600000;
BIM.MANOS = [['A', 'Ambas'], ['I', 'Izq'], ['D', 'Der']];
BIM.PREF_COLA = 'integra.poda.pend.bim.';

/* ------------------------------------------------ utilidades */
BIM.uuid = function () {
  if (window.crypto && typeof crypto.randomUUID === 'function') { try { return crypto.randomUUID(); } catch (e) { /* sin contexto seguro */ } }
  var b = [], i;
  if (window.crypto && crypto.getRandomValues) { var a = new Uint8Array(16); crypto.getRandomValues(a); for (i = 0; i < 16; i++) b.push(a[i]); }
  else for (i = 0; i < 16; i++) b.push(Math.floor(Math.random() * 256));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  var h = b.map(function (x) { return (x + 256).toString(16).slice(1); }).join('');
  return h.substring(0, 8) + '-' + h.substring(8, 12) + '-' + h.substring(12, 16) + '-' + h.substring(16, 20) + '-' + h.substring(20);
};
/** Instante del toque en la escala de performance.now() (ev.timeStamp si es confiable). */
BIM.ahora = function (ev) {
  var p = window.performance && performance.now ? performance.now() : Date.now();
  if (ev && ev.timeStamp > 0 && ev.timeStamp <= p + 1 && p - ev.timeStamp < 1000) return ev.timeStamp;
  return p;
};
BIM.perfAhora = function () { return window.performance && performance.now ? performance.now() : Date.now(); };
BIM.sim = function (k, cls) {
  var t = TOP.TIPOS[k] || { s: '?', c: '#888', t: '' };
  return '<span class="bim-sim' + (cls ? ' ' + cls : '') + '" style="--c:' + t.c + '" title="' + DR.esc(t.t) + '">' + t.s + '</span>';
};
BIM.edita = function () {
  if (!EVAL.ev) return false;
  return typeof EVAL.edita === 'boolean' ? EVAL.edita : TOP.puedeEditar(EVAL.ev);
};
BIM.puedePasos = function () { return AT.esAdmin() || (AT.puedeCapturar() && AT.tieneAcceso('campo.poda.evaluar')); };
BIM.manoTxt = function (m) { return m === 'I' ? 'Mano izquierda' : (m === 'D' ? 'Mano derecha' : 'Ambas manos'); };

/* ------------------------------------------------ pasos visibles según la herramienta */
BIM.pasosDe = function (herr) {
  var fam = TOP.familia(herr);
  return TOP.pasos.filter(function (p) { return p.contexto === 'GENERAL' || p.contexto === fam; });
};
BIM.ciclo = function (herr) { return BIM.pasosDe(herr).filter(function (p) { return p.frecuencia !== 'OCASIONAL'; }); };
BIM.ocasionales = function (herr) { return BIM.pasosDe(herr).filter(function (p) { return p.frecuencia === 'OCASIONAL'; }); };
BIM.indice = function (l, id) { for (var i = 0; i < l.length; i++) if (l[i].id === id) return i; return -1; };
BIM.pasoActual = function (st) {
  var vis = BIM.pasosDe(st.herr), ciclo = BIM.ciclo(st.herr);
  return vis.filter(function (p) { return p.id === st.pasoId; })[0] || ciclo[0] || vis[0] || null;
};

/* ------------------------------------------------ cola sin señal */
BIM.cola = function (evId) { var l = TOP.leer('pend.bim.' + evId, []); return Array.isArray(l) ? l : []; };
BIM.ponerCola = function (evId, l) { TOP.escribir('pend.bim.' + evId, l && l.length ? l : null); };
BIM.evsConCola = function () {
  var r = [];
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(BIM.PREF_COLA) === 0) r.push(k.substring(BIM.PREF_COLA.length));
    }
  } catch (e) { /* sin almacenamiento */ }
  return r;
};
/** Muestras cerradas que aún no suben (de la evaluación abierta; sin evaluación, de todas). */
BIM.pendientes = function () {
  try {
    if (EVAL.ev) return BIM.cola(EVAL.ev.id).length;
    return BIM.evsConCola().reduce(function (s, id) { return s + BIM.cola(id).length; }, 0);
  } catch (e) { return 0; }
};

/**
 * jsonb EXACTO de rpc_poda_guardar_muestra (0081):
 * { id, evaluacion_id, sesion, numero, herramienta, inicio, fin, estado, nota,
 *   tiempos: [{ paso_id, mano, ms, tipo, descripcion, orden, interrumpido }] }
 * Un tiempo fuera de 0–600000 ms no se envía (rompería el check): queda una nota. Ninguna muestra se marca
 * incompleta: el estudio está en evaluación y los pasos cambian hasta mapearlos todos.
 */
BIM.payload = function (m) {
  var fuera = 0;
  var ts = (m.tiempos || []).filter(function (t) {
    var ok = typeof t.ms === 'number' && isFinite(t.ms) && t.ms >= 0 && t.ms <= BIM.PASO_MAX && TOP.TIPOS[t.tipo];
    if (!ok) fuera++;
    return ok;
  });
  var estado = 'COMPLETA', nota = m.nota || '';
  if (fuera) { nota = (nota ? nota + ' · ' : '') + fuera + ' tiempo(s) fuera de rango no se guardaron'; }
  return {
    id: m.id, evaluacion_id: m.evaluacion_id, sesion: m.sesion, numero: m.numero, herramienta: m.herramienta,
    inicio: m.inicio || null, fin: m.fin || null, estado: estado, nota: nota,
    tiempos: ts.map(function (t) {
      return { paso_id: t.paso_id, mano: t.mano, ms: Math.round(t.ms), tipo: t.tipo, descripcion: t.descripcion || '', orden: t.orden, interrumpido: !!t.interrumpido };
    })
  };
};

/** Sube todas las colas (de cualquier evaluación) en orden; una llamada por muestra. */
BIM.subirPendientes = function (silencioso) {
  if (BIM._subiendo) return BIM._subiendo;
  var evs = BIM.evsConCola();
  if (!evs.length) return Promise.resolve(0);
  var quedan = 0, subidas = 0, ultErr = '';
  BIM._subiendo = evs.reduce(function (pr, evId) {
    return pr.then(function () {
      return BIM.cola(evId).reduce(function (p2, it) {
        return p2.then(function () {
          return AT.rpc('rpc_poda_guardar_muestra', { p: BIM.payload(it) }).then(function (fila) {
            if (it._descartar !== true) return fila;
            return AT.rpc('rpc_poda_descartar_muestra', { p_id: it.id, p_descartar: true }).then(function () { if (fila) fila.descartada = true; return fila; });
          }).then(function (fila) {
            BIM.ponerCola(evId, BIM.cola(evId).filter(function (x) { return x.id !== it.id; }));
            subidas++;
            BIM.alSubir(evId, fila, it);
          }).catch(function (e) {
            quedan++;
            ultErr = e && e.message ? e.message : String(e);
            var l = BIM.cola(evId);
            l.forEach(function (x) { if (x.id === it.id) x._error = ultErr; });
            BIM.ponerCola(evId, l);
          });
        });
      }, Promise.resolve());
    });
  }, Promise.resolve()).then(function () {
    BIM._subiendo = null;
    if (!silencioso) {
      if (quedan) DR.toast('Aún quedan ' + quedan + ' muestra(s) sin subir' + (ultErr ? ': ' + ultErr : '.'), 'error');
      else if (subidas) DR.toast(subidas + ' muestra(s) subidas.');
    }
    BIM.pintarAviso();
    return quedan;
  });
  return BIM._subiendo;
};

/** Tras subir: la fila devuelta y sus tiempos (vale la última medición de cada paso y mano) pasan a EVAL.d. */
BIM.alSubir = function (evId, fila, it) {
  if (!EVAL.ev || EVAL.ev.id !== evId || !EVAL.d || !fila) return;
  var d = EVAL.d;
  d.bimMuestras = (d.bimMuestras || []).filter(function (m) { return m.id !== fila.id; }).concat([fila]);
  var p = BIM.payload(it), ult = {};
  p.tiempos.forEach(function (t) { ult[t.paso_id + '|' + t.mano] = t; });
  d.bimTiempos = (d.bimTiempos || []).filter(function (t) { return t.muestra_id !== fila.id; }).concat(Object.keys(ult).map(function (k) {
    var t = ult[k];
    return { muestra_id: fila.id, evaluacion_id: evId, paso_id: t.paso_id, mano: t.mano, ms: t.ms, tipo: t.tipo, descripcion: t.descripcion || null, orden: t.orden, interrumpido: t.interrumpido };
  }));
  BIM.contador();
};

/** Número de la pestaña «Bimanual» de la ficha (EVAL.nMuestras) sin repintar la ficha. */
BIM.contador = function () {
  try {
    var b = DR.$('[data-tab="bimanual"] span');
    if (!b || typeof EVAL.nMuestras !== 'function') return;
    var n = EVAL.nMuestras(), i = DR.$('.top-tab-n', b);
    if (!n) { if (i) i.remove(); return; }
    if (!i) { b.appendChild(document.createTextNode(' ')); i = document.createElement('i'); i.className = 'top-tab-n'; b.appendChild(i); }
    i.textContent = n;
  } catch (e) { /* sin ficha */ }
};

/* ------------------------------------------------ estado en curso */
BIM.clave = function () { return 'bim.' + EVAL.ev.id; };
/** Muestras cerradas de la evaluación: las del servidor y las de la cola (la cola manda). */
BIM.todas = function () {
  var cola = EVAL.ev ? BIM.cola(EVAL.ev.id) : [], ids = {};
  cola.forEach(function (m) { ids[m.id] = true; });
  var serv = ((EVAL.d && EVAL.d.bimMuestras) || []).filter(function (m) { return !ids[m.id]; });
  return serv.concat(cola.map(function (m) { return { id: m.id, sesion: m.sesion, numero: m.numero, herramienta: m.herramienta, fin: m.fin, estado: m.estado, descartada: m._descartar === true, enCola: true }; }));
};
BIM.sesionInicial = function () {
  var l = BIM.todas();
  if (!l.length) return 1;
  var s = Math.max.apply(null, l.map(function (m) { return m.sesion || 1; }));
  var ult = l.filter(function (m) { return (m.sesion || 1) === s; }).map(function (m) { return m.fin ? new Date(m.fin).getTime() : 0; });
  // Si la última muestra es de hace menos de 30 min, sigue la misma toma; si no, empieza otra.
  return Date.now() - Math.max.apply(null, ult) < 30 * 60000 ? s : s + 1;
};
BIM.siguienteNumero = function () {
  var l = BIM.todas();
  return (l.length ? Math.max.apply(null, l.map(function (m) { return m.numero || 0; })) : 0) + 1;
};
BIM.enToma = function (s, sin) {
  return BIM.todas().filter(function (m) { return (m.sesion || 1) === s && !m.descartada && m.id !== sin; });
};
BIM.cargarEstado = function () {
  var ev = EVAL.ev, st = TOP.leer(BIM.clave(), null);
  if (!st || st.ev !== ev.id) st = { ev: ev.id, sesion: BIM.sesionInicial(), herr: null, mano: 'A', pasoId: null, volverA: null, muestra: null, corriendo: null, k: 0, ultCerrada: null, ultimo: null };
  var hs = ev.herramientas || [];
  if (hs.length && hs.indexOf(st.herr) < 0) st.herr = hs[0];
  if (!st.herr) st.herr = 'TIJERA';
  // Se recargó la página con un paso corriendo: el reloj preciso se perdió y se sigue con t0_epoch.
  if (st.corriendo && BIM._run !== st.corriendo.id) { st.corriendo.interrumpido = true; BIM._t0 = null; }
  BIM.st = st;
  BIM.guardar(st);
  return st;
};
BIM.guardar = function (st) {
  BIM.sucio = !!(st && (st.corriendo || (st.muestra && st.muestra.tiempos.length)));
  if (st && st.ev) TOP.escribir('bim.' + st.ev, st);
};
/** Hay un paso corriendo o una muestra a medias: no recargar la página. Nunca falla. */
BIM.ocupado = function () {
  try {
    var st = BIM.st;
    if ((!st || !EVAL.ev || st.ev !== EVAL.ev.id) && EVAL.ev) st = TOP.leer('bim.' + EVAL.ev.id, null);
    return !!(st && (st.corriendo || (st.muestra && st.muestra.tiempos && st.muestra.tiempos.length)));
  } catch (e) { return false; }
};
BIM.encadenar = function () { return !!TOP.leer('bim.encadenar', false); };
BIM.transcurrido = function (st, t) {
  var c = st.corriendo;
  if (!c) return 0;
  if (BIM._t0 !== null && BIM._run === c.id) return (t || BIM.perfAhora()) - BIM._t0;
  return Date.now() - c.t0_epoch;
};

/* ------------------------------------------------ reloj en pantalla (rAF) y pantalla encendida */
BIM.tic = function () {
  BIM._raf = 0;
  var el = DR.$('#bimCrono'), st = BIM.st;
  if (!el) { BIM.soltarWake(); return; }   // se fue de la pestaña: el paso sigue guardado en el celular
  if (!st || !st.corriendo || BIM._conf) return;
  el.textContent = TOP.crono(BIM.transcurrido(st));
  BIM._raf = requestAnimationFrame(BIM.tic);
};
BIM.arrancarTic = function () { if (!BIM._raf && window.requestAnimationFrame) BIM._raf = requestAnimationFrame(BIM.tic); };
BIM.pararTic = function () { if (BIM._raf && window.cancelAnimationFrame) cancelAnimationFrame(BIM._raf); BIM._raf = 0; };
BIM.pedirWake = function () {
  BIM._quiereWake = true;
  if (!BIM._oyeVis) {
    BIM._oyeVis = true;
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && BIM._quiereWake && DR.$('#bimBarra')) { BIM.pedirWake(); if (BIM.st && BIM.st.corriendo) BIM.arrancarTic(); }
    });
  }
  if (BIM._wake || !navigator.wakeLock || document.visibilityState !== 'visible') return;
  navigator.wakeLock.request('screen').then(function (l) {
    BIM._wake = l;
    l.addEventListener('release', function () { BIM._wake = null; });
  }).catch(function () { /* sin permiso: la pantalla puede apagarse */ });
};
BIM.soltarWake = function () {
  BIM._quiereWake = false;
  if (BIM._wake) { try { BIM._wake.release(); } catch (e) { /* ya liberado */ } BIM._wake = null; }
};
/** Al salir de la vista: detiene el rAF y suelta la pantalla. Lo medido sigue en el celular. Nunca falla. */
BIM.parar = function () {
  try { BIM.pararTic(); BIM.soltarWake(); BIM._conf = false; } catch (e) { /* nada que detener */ }
};

/* ------------------------------------------------ pintar */
BIM.cargar = function () {
  var id = EVAL.ev.id;
  return Promise.all([
    sb.from('poda_bim_muestras').select('*').eq('evaluacion_id', id).order('numero'),
    sb.from('poda_bim_tiempos').select('*').eq('evaluacion_id', id)
  ]).then(function (r) {
    r.forEach(function (x) { if (x.error) throw new Error(x.error.message); });
    if (!EVAL.ev || EVAL.ev.id !== id) return;
    EVAL.d.bimMuestras = r[0].data || [];
    EVAL.d.bimTiempos = r[1].data || [];
  });
};

BIM.pintar = function (cont) {
  BIM.cont = cont;
  BIM.pararTic();
  if (!EVAL.ev) return;
  if (!EVAL.d) EVAL.d = {};
  if (!EVAL.d.bimMuestras || !EVAL.d.bimTiempos) {
    cont.innerHTML = '<div class="vacio">Cargando el bimanual…</div>';
    BIM.cargar().then(function () { if (BIM.cont === cont && document.body.contains(cont)) BIM.pintar(cont); }).catch(function (e) { UI.error(cont, e); });
    return;
  }
  var edita = BIM.edita();
  BIM.cargarEstado();
  var segs = (edita ? [['tomar', 'Tomar']] : []).concat([['pasos', 'Pasos'], ['resumen', 'Resumen']]);
  if (!segs.some(function (s) { return s[0] === BIM.seg; })) BIM.seg = edita ? 'tomar' : 'resumen';
  cont.innerHTML = '<div class="bim"><div class="opciones bim-segs">' + segs.map(function (s) {
    return '<button type="button" class="opcion' + (BIM.seg === s[0] ? ' activa' : '') + '" data-bimseg="' + s[0] + '">' + s[1] + '</button>';
  }).join('') + '</div><div id="bimCuerpo"></div></div>';
  DR.$$('[data-bimseg]', cont).forEach(function (b) {
    b.onclick = function () {
      if (BIM._conf) { DR.toast('Responde primero la pregunta de arriba.', 'info'); return; }
      BIM.seg = b.getAttribute('data-bimseg');
      BIM.pintar(cont);
    };
  });
  var c = DR.$('#bimCuerpo', cont);
  if (BIM.seg === 'tomar') BIM.pintarTomar(c);
  else if (BIM.seg === 'pasos') BIM.pintarPasos(c);
  else BIM.pintarResumen(c);
};

BIM.pintarResumen = function (c) {
  BIM.soltarWake();
  var n = BIM.pendientes();
  c.innerHTML = (n ? '<div class="aviso alerta" style="margin-bottom:12px">' + n + ' muestra(s) aún no suben y no cuentan en este resumen.</div>' : '') + '<div id="bimRes"></div>';
  BIMRES.pintar(DR.$('#bimRes', c), { muestras: EVAL.d.bimMuestras || [], bimt: EVAL.d.bimTiempos || [], evals: [EVAL.ev],
    edita: BIM.edita(), alCambiar: function () { BIM.pintar(BIM.cont); } });
};

/* ------------------------------------------------ Tomar */
BIM.pintarTomar = function (c) {
  var st = BIM.st, ev = EVAL.ev, hs = ev.herramientas || [];
  if (!BIM.pasosDe(st.herr).length) {
    c.innerHTML = '<div class="panel"><div class="aviso alerta">No hay pasos activos para ' + DR.esc(TOP.herrTxt(st.herr)) + '. Agrégalos en «Pasos».</div></div>';
    return;
  }
  c.innerHTML = '<div id="bimAviso"></div>' +
    '<section class="panel bim-cab">' +
      (hs.length > 1 ? '<div class="bim-herrs">' + hs.map(function (k) {
        return '<button type="button" class="bim-herr' + (k === st.herr ? ' activo' : '') + '" data-herr="' + DR.esc(k) + '">' + TOP.icoHerr(k) + '<b>' + DR.esc(TOP.herrTxt(k)) + '</b></button>';
      }).join('') + '</div>' : '<div class="bim-herr-uno">' + TOP.icoHerr(st.herr) + '<b>' + DR.esc(TOP.herrTxt(st.herr)) + '</b></div>') +
      '<div class="bim-toma"><div><b id="bimToma"></b><small id="bimTomaSub"></small></div><button type="button" class="btn sec chico" id="bimTerminar">Terminar toma</button></div>' +
      '<div class="bim-fila"><span class="bim-etq">Mano</span><div class="opciones bim-manos">' + BIM.MANOS.map(function (m) {
        return '<button type="button" class="opcion" data-mano="' + m[0] + '">' + m[1] + '</button>';
      }).join('') + '</div></div>' +
      '<div id="bimConfirma"></div>' +
    '</section>' +
    '<section class="panel bim-actual" id="bimActual"></section>' +
    '<section class="panel"><h2>Pasos del ciclo</h2><div class="sub">Toca un paso para que sea el siguiente en medirse.</div><div id="bimLista" class="bim-lista"></div>' +
      '<div id="bimOcasCab" class="top-sub-tit">Fuera de ciclo</div><div id="bimOcas" class="bim-ocas"></div></section>' +
    '<div class="bim-opc"><button type="button" class="opcion" id="bimEnc">Encadenar</button>' +
      '<button type="button" class="btn sec chico" id="bimCorregir">Corregir tiempos</button>' +
      '<button type="button" class="btn sec chico btn-peligro" id="bimDescartar">Descartar última muestra</button></div>' +
    '<div class="ayuda-campo bim-ayuda">Encadenar: al tocar FIN arranca enseguida el paso siguiente. Deshacer cancela el paso en curso o quita el último tiempo. ' +
      'Saltar pasa al paso siguiente sin medir (la muestra igual vale). Corregir tiempos: cambia, quita o agrega un tiempo de la muestra en curso o de la última.</div>' +
    '<div class="bim-espacio"></div>' +
    '<div class="bim-barra" id="bimBarra"><button type="button" class="btn sec bim-lado" id="bimDeshacer">↶ Deshacer</button>' +
      '<button type="button" class="bim-main bim-ini" id="bimMain">INICIO</button>' +
      '<button type="button" class="btn sec bim-lado" id="bimSaltar">Saltar ›</button></div>';

  DR.$$('[data-herr]', c).forEach(function (b) { b.onclick = function () { BIM.cambiarHerr(b.getAttribute('data-herr')); }; });
  DR.$$('[data-mano]', c).forEach(function (b) {
    b.onclick = function () {
      st.mano = b.getAttribute('data-mano');
      BIM.guardar(st);
      BIM.pintarCab(); BIM.pintarActual();
      if (st.corriendo) DR.toast('El paso en curso sigue con la mano que tenía; el cambio vale desde el siguiente.', 'info');
    };
  });
  DR.$('#bimTerminar').onclick = BIM.terminarToma;
  DR.$('#bimEnc').onclick = function () { TOP.escribir('bim.encadenar', !BIM.encadenar()); BIM.pintarCab(); };
  DR.$('#bimDescartar').onclick = BIM.descartarUltima;
  DR.$('#bimCorregir').onclick = function () {
    if (BIM._conf) return;
    if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) antes de corregir.', 'info'); return; }
    var m = st.muestra && st.muestra.tiempos.length ? st.muestra : BIM.ultimaCerrada();
    if (!m) { DR.toast('Aún no hay tiempos que corregir.', 'info'); return; }
    BIM.corregirMuestra(m.id);
  };
  var elegir = function (e) {
    var b = e.target.closest ? e.target.closest('[data-paso]') : null;
    if (b) BIM.elegirPaso(Number(b.getAttribute('data-paso')));
  };
  DR.$('#bimLista').onclick = elegir;
  DR.$('#bimOcas').onclick = elegir;
  DR.$('#bimDeshacer').onclick = BIM.deshacer;
  DR.$('#bimSaltar').onclick = BIM.saltar;
  var main = DR.$('#bimMain');
  main.addEventListener(window.PointerEvent ? 'pointerdown' : 'touchstart', BIM.toque, { passive: false });
  main.onclick = function (e) { if (e.detail === 0) BIM.toque(null); };   // teclado (Enter / Espacio)
  main.oncontextmenu = function (e) { e.preventDefault(); };
  BIM.refrescar();
  if (st.corriendo) BIM.arrancarTic();
  BIM.pedirWake();
};

BIM.refrescar = function () {
  if (!DR.$('#bimBarra')) return;
  BIM.pintarCab(); BIM.pintarActual(); BIM.pintarLista(); BIM.ponerBoton(); BIM.pintarAviso();
};

BIM.pintarCab = function () {
  var st = BIM.st, el = DR.$('#bimToma');
  if (!el) return;
  var hechas = BIM.enToma(st.sesion, st.muestra && st.muestra.id).length;
  el.textContent = 'Toma ' + st.sesion + ' · Muestra ' + (hechas + 1);
  var total = BIM.todas().filter(function (m) { return !m.descartada; }).length;
  DR.$('#bimTomaSub').textContent = total + ' muestra(s) válidas en la evaluación' + (st.muestra && st.muestra.tiempos.length ? ' · muestra en curso' : '');
  DR.$$('[data-mano]').forEach(function (b) { b.classList.toggle('activa', b.getAttribute('data-mano') === st.mano); });
  var enc = DR.$('#bimEnc');
  if (enc) { enc.classList.toggle('activa', BIM.encadenar()); enc.textContent = 'Encadenar: ' + (BIM.encadenar() ? 'sí' : 'no'); }
};

BIM.pintarActual = function () {
  var el = DR.$('#bimActual'), st = BIM.st;
  if (!el) return;
  var c = st.corriendo, q = (c && TOP.paso(c.paso_id)) || BIM.pasoActual(st);
  if (!q) { el.innerHTML = '<div class="vacio">No hay pasos para esta herramienta.</div>'; return; }
  var ciclo = BIM.ciclo(st.herr), i = BIM.indice(ciclo, q.id), mano = c ? c.mano : st.mano;
  var lado = function (h) {
    var on = mano === 'A' || mano === h;
    return '<div class="bim-mano' + (on ? '' : ' apagada') + '"><small>' + BIM.manoTxt(h) + '</small>' +
      BIM.sim(h === 'I' ? q.tipo_izq : q.tipo_der, 'grande') + '<p>' + DR.esc(h === 'I' ? q.desc_izq : q.desc_der) + '</p></div>';
  };
  var ult = st.ultimo ? TOP.paso(st.ultimo.paso_id) : null;
  el.classList.toggle('corriendo', !!c);
  el.innerHTML = '<div class="bim-actual-cab"><span class="bim-n">' + (q.frecuencia === 'OCASIONAL' ? 'Fuera de ciclo' : 'Paso ' + (i + 1) + ' de ' + ciclo.length) + '</span>' +
    (c ? '<span class="pill ' + (c.interrumpido ? 'naranja' : 'verde') + '">' + (c.interrumpido ? 'Recuperado tras recargar' : 'Midiendo') + ' · ' + DR.esc(BIM.manoTxt(c.mano)) + '</span>' :
      '<span class="pill gris">' + DR.esc(BIM.manoTxt(st.mano)) + '</span>') + '</div>' +
    '<div class="bim-manos-desc">' + lado('I') + lado('D') + '</div>' +
    '<div class="bim-crono" id="bimCrono">' + TOP.crono(c ? BIM.transcurrido(st) : 0) + '</div>' +
    '<div class="bim-ultimo">' + (st.ultimo ? 'Último: ' + (ult ? 'paso «' + DR.esc(DR.recortar ? DR.recortar(ult.desc_der, 40) : ult.desc_der) + '»' : 'paso') + ' · <b>' + TOP.ms(st.ultimo.ms) + '</b>' :
      'Toca INICIO cuando empiece el paso.') + '</div>';
};

/** Último tiempo y n.° de veces medido de cada paso (servidor + cola + muestra en curso) con esta herramienta. */
BIM.stats = function (st) {
  var r = {}, herr = st.herr;
  var poner = function (pid, ms) { var x = r[pid] = r[pid] || { n: 0, ult: null }; x.n++; x.ult = ms; };
  var cola = BIM.cola(EVAL.ev.id), enCola = {};
  cola.forEach(function (m) { enCola[m.id] = true; });
  var ms = {};
  ((EVAL.d && EVAL.d.bimMuestras) || []).forEach(function (m) { if (!enCola[m.id] && !m.descartada && m.herramienta === herr) ms[m.id] = m; });
  var vistos = {};
  ((EVAL.d && EVAL.d.bimTiempos) || []).filter(function (t) { return ms[t.muestra_id]; })
    .sort(function (a, b) { return (ms[a.muestra_id].numero || 0) - (ms[b.muestra_id].numero || 0); })
    .forEach(function (t) { var k = t.muestra_id + '|' + t.paso_id; if (!vistos[k]) { vistos[k] = 1; poner(t.paso_id, t.ms); } else r[t.paso_id].ult = t.ms; });
  var deMuestra = function (m) {
    var k = {};
    (m.tiempos || []).forEach(function (t) { var kk = t.k + '|' + t.paso_id; if (!k[kk]) { k[kk] = 1; poner(t.paso_id, t.ms); } });
  };
  cola.filter(function (m) { return m.herramienta === herr && m._descartar !== true; }).forEach(deMuestra);
  if (st.muestra && st.muestra.herramienta === herr) deMuestra(st.muestra);
  return r;
};

BIM.pintarLista = function () {
  var st = BIM.st, el = DR.$('#bimLista');
  if (!el) return;
  var s = BIM.stats(st), act = BIM.pasoActual(st), corre = st.corriendo ? st.corriendo.paso_id : null;
  var fila = function (p, i) {
    var x = s[p.id];
    return '<button type="button" class="bim-paso' + (act && act.id === p.id ? ' actual' : '') + (corre === p.id ? ' corriendo' : '') + '" data-paso="' + p.id + '">' +
      '<span class="bim-paso-n">' + (i + 1) + '</span><span class="bim-paso-txt"><span>' + BIM.sim(p.tipo_izq) + DR.esc(p.desc_izq) + '</span>' +
      '<span>' + BIM.sim(p.tipo_der) + DR.esc(p.desc_der) + '</span></span>' +
      '<span class="bim-paso-dato">' + (x ? '<b>' + TOP.ms(x.ult) + '</b><small>×' + x.n + '</small>' : '<small>sin medir</small>') + '</span></button>';
  };
  el.innerHTML = BIM.ciclo(st.herr).map(fila).join('') || '<div class="vacio">Sin pasos de ciclo.</div>';
  var oc = BIM.ocasionales(st.herr), eo = DR.$('#bimOcas');
  DR.$('#bimOcasCab').classList.toggle('oculto', !oc.length);
  eo.innerHTML = oc.map(function (p) {
    var x = s[p.id];
    return '<button type="button" class="bim-oca' + (act && act.id === p.id ? ' actual' : '') + (corre === p.id ? ' corriendo' : '') + '" data-paso="' + p.id + '">' +
      BIM.sim(p.tipo_izq) + BIM.sim(p.tipo_der) + '<span>' + DR.esc(p.desc_izq) + '</span>' + (x ? '<b>×' + x.n + '</b>' : '') + '</button>';
  }).join('');
};

BIM.ponerBoton = function () {
  var b = DR.$('#bimMain'), st = BIM.st;
  if (!b) return;
  var corre = !!st.corriendo;
  b.className = 'bim-main ' + (corre ? 'bim-fin' : 'bim-ini');
  b.textContent = corre ? 'FIN' : 'INICIO';
};

BIM.pintarAviso = function () {
  var el = DR.$('#bimAviso');
  if (!el || !EVAL.ev) return;
  var cola = BIM.cola(EVAL.ev.id), err = cola.filter(function (m) { return m._error; }).map(function (m) { return m._error; })[0];
  el.innerHTML = cola.length ? '<div class="aviso alerta bim-pend"><b>' + cola.length + ' sin subir</b>' + (err ? ' · ' + DR.esc(err) : ' (sin señal)') +
    ' · <button type="button" class="btn mini azul" id="bimReintentar">Reintentar</button></div>' : '';
  if (DR.$('#bimReintentar')) DR.$('#bimReintentar').onclick = function () { this.classList.add('cargando'); BIM.subirPendientes(false); };
};

/** Pregunta dentro de la página (sin confirm del navegador). botones: [{ t, c, f }]. */
BIM.confirmar = function (titulo, texto, botones) {
  var el = DR.$('#bimConfirma');
  if (!el) return;
  BIM._conf = true;
  el.innerHTML = '<div class="bim-confirma"><b>' + DR.esc(titulo) + '</b>' + (texto ? '<p>' + DR.esc(texto) + '</p>' : '') + '<div class="acciones">' + botones.map(function (b, i) {
    return '<button type="button" class="btn chico ' + (b.c || 'sec') + '" data-conf="' + i + '">' + DR.esc(b.t) + '</button>';
  }).join('') + '</div></div>';
  DR.$$('[data-conf]', el).forEach(function (x) {
    x.onclick = function () {
      var b = botones[Number(x.getAttribute('data-conf'))];
      BIM._conf = false;
      el.innerHTML = '';
      if (b.f) b.f();
    };
  });
  try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* sin scroll suave */ }
};

/* ------------------------------------------------ medición */
BIM.toque = function (ev) {
  if (ev) {
    if (ev.button > 0) return;
    if (ev.cancelable) ev.preventDefault();
  }
  var t = BIM.ahora(ev), st = BIM.st;
  if (!st || BIM._conf) return;
  if (t - BIM._ult < BIM.TOQUE_MIN) return;
  BIM._ult = t;
  DR.desbloquearAudio();
  if (!st.corriendo) {
    if (BIM.iniciar(st, t)) { DR.vibrar(20); BIM.guardar(st); BIM.ponerBoton(); BIM.pintarActual(); BIM.pintarLista(); BIM.pintarCab(); BIM.arrancarTic(); BIM.pedirWake(); }
    return;
  }
  var ms = Math.round(BIM.transcurrido(st, t));
  if (ms < BIM.PASO_MIN) { DR.toast('Menos de 0,1 s: no se guardó. El paso sigue corriendo.', 'info'); return; }
  if (ms > BIM.PASO_AVISO) { BIM.preguntarLargo(st, ms); return; }
  BIM.fin(st, ms, t, false);
};

BIM.iniciar = function (st, t) {
  var p = BIM.pasoActual(st);
  if (!p) { DR.toast('No hay pasos para esta herramienta. Agrégalos en «Pasos».', 'error'); return false; }
  if (!st.muestra) {
    st.muestra = { id: BIM.uuid(), evaluacion_id: EVAL.ev.id, sesion: st.sesion, numero: BIM.siguienteNumero(), herramienta: st.herr, inicio: new Date().toISOString(), tiempos: [] };
  }
  var id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  st.corriendo = { id: id, paso_id: p.id, mano: st.mano, t0_epoch: Date.now() - (BIM.perfAhora() - t), interrumpido: false };
  st.pasoId = p.id;
  BIM._t0 = t; BIM._run = id;
  return true;
};

BIM.preguntarLargo = function (st, ms) {
  BIM.pararTic();
  BIM._conf = true;   // congela el reloj mientras se responde
  var el = DR.$('#bimCrono');
  if (el) el.textContent = TOP.crono(ms);
  var bot = [];
  if (ms <= BIM.PASO_MAX) bot.push({ t: 'Guardar ' + TOP.crono(ms), c: 'verde', f: function () { BIM.fin(st, ms, null, true); } });
  bot.push({ t: 'Descartar este paso', c: 'sec btn-peligro', f: function () { BIM.cancelarPaso(st); DR.toast('Paso descartado: no se guardó.', 'info'); } });
  if (ms <= BIM.PASO_MAX) bot.push({ t: 'Sigue midiendo', c: 'sec', f: function () { BIM.arrancarTic(); } });
  BIM.confirmar('¿Olvidaste tocar FIN?', 'Este paso lleva ' + TOP.crono(ms) + (ms > BIM.PASO_MAX ? '. Pasa de 10 min y no se puede guardar.' : '. Si fue real, guárdalo.'), bot);
};

BIM.cancelarPaso = function (st) {
  st.corriendo = null; BIM._t0 = null; BIM._run = null;
  BIM.pararTic();
  BIM.guardar(st);
  BIM.refrescar();
};

BIM.fin = function (st, ms, t, sinEncadenar) {
  if (!st.corriendo) return;
  var r = BIM.registrar(st, ms);
  BIM.pararTic();
  DR.vibrar(r.cerrada ? [30, 40, 30] : 30);
  if (r.cerrada) DR.sonar(true);
  if (BIM.encadenar() && !sinEncadenar && t !== null) BIM.iniciar(st, t);
  BIM.guardar(st);
  BIM.refrescar();
  if (st.corriendo) BIM.arrancarTic();
  if (r.cerrada) {
    DR.toast('Muestra ' + r.cerrada.numero + ' guardada. Sigue el paso 1.');
    BIM.subirPendientes(true).then(function () { BIM.pintarCab(); BIM.pintarLista(); });
  }
};

/** Guarda el tiempo del paso corriendo (Ambas = las dos columnas) y avanza al siguiente. */
BIM.registrar = function (st, ms) {
  var c = st.corriendo, p = TOP.paso(c.paso_id), cerrada = null;
  if (!p) p = { id: c.paso_id, tipo_izq: 'O', tipo_der: 'O', desc_izq: '', desc_der: '', orden: null, frecuencia: 'CICLO' };
  if (!st.muestra) st.muestra = { id: BIM.uuid(), evaluacion_id: EVAL.ev.id, sesion: st.sesion, numero: BIM.siguienteNumero(), herramienta: st.herr, inicio: new Date().toISOString(), tiempos: [] };
  st.k = (st.k || 0) + 1;
  (c.mano === 'A' ? ['I', 'D'] : [c.mano]).forEach(function (m) {
    st.muestra.tiempos.push({ paso_id: p.id, mano: m, ms: ms, tipo: m === 'I' ? p.tipo_izq : p.tipo_der, descripcion: m === 'I' ? p.desc_izq : p.desc_der,
      orden: p.orden, interrumpido: !!c.interrumpido, k: st.k });
  });
  st.ultimo = { paso_id: p.id, ms: ms, mano: c.mano };
  st.ultCerrada = null;
  st.corriendo = null; BIM._t0 = null; BIM._run = null;
  var ciclo = BIM.ciclo(st.herr);
  if (p.frecuencia === 'OCASIONAL') { st.pasoId = st.volverA; st.volverA = null; }
  else {
    var i = BIM.indice(ciclo, p.id);
    if (ciclo.length && i === ciclo.length - 1) { cerrada = BIM.cerrarMuestra(st, ''); st.pasoId = ciclo[0].id; }
    else st.pasoId = i < 0 ? (ciclo[0] ? ciclo[0].id : null) : ciclo[i + 1].id;
  }
  return { paso: p, cerrada: cerrada };
};

/** Cierra la muestra en curso y la pone en la cola. Siempre vale (aunque falten pasos): la nota solo informa. */
BIM.cerrarMuestra = function (st, nota) {
  var m = st.muestra;
  st.muestra = null;
  if (!m || !m.tiempos.length) return null;
  m.fin = new Date().toISOString();
  m.estado = 'COMPLETA';
  m.nota = nota || m.nota || '';
  m.evaluacion_id = m.evaluacion_id || EVAL.ev.id;
  var cola = BIM.cola(m.evaluacion_id).filter(function (x) { return x.id !== m.id; });
  cola.push(m);
  BIM.ponerCola(m.evaluacion_id, cola);
  st.ultCerrada = JSON.parse(JSON.stringify(m));
  return m;
};

BIM.elegirPaso = function (id) {
  var st = BIM.st;
  if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) antes de cambiar de paso.', 'info'); return; }
  var p = TOP.paso(id);
  if (!p) return;
  if (p.frecuencia === 'OCASIONAL') {
    var act = BIM.pasoActual(st);
    if (!st.volverA) st.volverA = act && act.frecuencia !== 'OCASIONAL' ? act.id : null;
  } else st.volverA = null;
  st.pasoId = id;
  DR.vibrar(10);
  BIM.guardar(st);
  BIM.pintarActual(); BIM.pintarLista();
};

BIM.saltar = function () {
  var st = BIM.st;
  if (BIM._conf) return;
  if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) antes de saltar.', 'info'); return; }
  var p = BIM.pasoActual(st), ciclo = BIM.ciclo(st.herr), cerrada = null;
  if (!p) return;
  if (p.frecuencia === 'OCASIONAL') { st.pasoId = st.volverA; st.volverA = null; }
  else {
    var i = BIM.indice(ciclo, p.id);
    if (i === ciclo.length - 1) { if (st.muestra && st.muestra.tiempos.length) cerrada = BIM.cerrarMuestra(st, 'Se saltaron pasos'); st.pasoId = ciclo[0].id; }
    else st.pasoId = ciclo[i + 1].id;
  }
  BIM.guardar(st);
  BIM.refrescar();
  if (cerrada) {
    DR.toast('Muestra ' + cerrada.numero + ' guardada.');
    BIM.subirPendientes(true).then(function () { BIM.pintarCab(); });
  }
};

/** Deshacer: cancela el paso en curso; si no, quita el último tiempo (aunque la muestra se haya cerrado con ese toque). */
BIM.deshacer = function () {
  var st = BIM.st;
  if (BIM._conf) return;
  if (st.corriendo) { BIM.cancelarPaso(st); DR.toast('Paso cancelado: no se guardó.', 'info'); return; }
  if (!(st.muestra && st.muestra.tiempos.length)) {
    var m = st.ultCerrada;
    if (!m || m.herramienta !== st.herr) { DR.toast('Nada que deshacer. Si una muestra cerrada estuvo mal, usa «Descartar última muestra».', 'info'); return; }
    // Se reabre la última muestra (mismo id): al cerrarla otra vez se vuelve a subir y reemplaza a la anterior.
    BIM.ponerCola(m.evaluacion_id, BIM.cola(m.evaluacion_id).filter(function (x) { return x.id !== m.id; }));
    delete m.fin; delete m.estado; delete m.nota; delete m._error;
    st.muestra = m; st.ultCerrada = null;
  }
  var ts = st.muestra.tiempos, kmax = Math.max.apply(null, ts.map(function (t) { return t.k || 0; }));
  var quit = ts.filter(function (t) { return (t.k || 0) === kmax; });
  st.muestra.tiempos = ts.filter(function (t) { return (t.k || 0) !== kmax; });
  var p = TOP.paso(quit[0].paso_id);
  st.volverA = p && p.frecuencia === 'OCASIONAL' ? st.pasoId : null;
  st.pasoId = quit[0].paso_id;
  st.ultimo = null;
  BIM.guardar(st);
  BIM.refrescar();
  DR.toast('Se quitó el último tiempo (' + TOP.ms(quit[0].ms) + ').', 'info');
};

BIM.cambiarHerr = function (k) {
  var st = BIM.st;
  if (k === st.herr || BIM._conf) return;
  var cerrada = null;
  if (st.corriendo) { st.corriendo = null; BIM._t0 = null; BIM._run = null; BIM.pararTic(); }
  if (st.muestra && st.muestra.tiempos.length) cerrada = BIM.cerrarMuestra(st, 'Cambio de herramienta');
  st.muestra = null;
  st.herr = k; st.pasoId = null; st.volverA = null; st.ultimo = null;
  BIM.guardar(st);
  BIM.pintarTomar(DR.$('#bimCuerpo'));
  if (cerrada) {
    DR.toast('Muestra ' + cerrada.numero + ' guardada. La siguiente es con ' + TOP.herrTxt(k) + '.', 'info');
    BIM.subirPendientes(true).then(function () { BIM.pintarCab(); });
  } else DR.toast('Ahora con ' + TOP.herrTxt(k) + '.');
};

BIM.terminarToma = function () {
  var st = BIM.st;
  if (BIM._conf) return;
  if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) antes de terminar la toma.', 'info'); return; }
  var enCurso = !!(st.muestra && st.muestra.tiempos.length);
  if (!BIM.enToma(st.sesion).length && !enCurso) { DR.toast('La toma ' + st.sesion + ' aún no tiene muestras.', 'info'); return; }
  BIM.confirmar('¿Terminar la toma ' + st.sesion + '?', (enCurso ? 'La muestra en curso se guardará tal como está. ' : '') +
    'Las siguientes muestras serán de la toma ' + (st.sesion + 1) + '.', [
    { t: 'Sí, terminar toma', c: 'verde', f: function () {
      var c = BIM.cerrarMuestra(st, 'Toma terminada');
      st.sesion++; st.pasoId = null; st.volverA = null; st.ultCerrada = null; st.ultimo = null;
      BIM.guardar(st);
      BIM.refrescar();
      DR.vibrar([30, 40, 30]);
      DR.toast('Toma ' + (st.sesion - 1) + ' terminada. Sigue la toma ' + st.sesion + '.');
      if (c) BIM.subirPendientes(true).then(function () { BIM.pintarCab(); });
    } },
    { t: 'Cancelar', c: 'sec' }
  ]);
};

BIM.ultimaCerrada = function () {
  return BIM.todas().filter(function (m) { return !m.descartada; }).sort(function (a, b) { return (b.numero || 0) - (a.numero || 0); })[0] || null;
};

BIM.descartarUltima = function () {
  var st = BIM.st;
  if (BIM._conf) return;
  if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) primero.', 'info'); return; }
  var enCurso = !!(st.muestra && st.muestra.tiempos.length), ult = enCurso ? st.muestra : BIM.ultimaCerrada();
  if (!ult) { DR.toast('No hay muestras para descartar.', 'info'); return; }
  BIM.confirmar('¿Descartar la muestra ' + ult.numero + (enCurso ? ' (en curso)' : '') + '?',
    'No contará en el Resumen ni en el Excel. Queda guardada como descartada y se puede restaurar desde Resumen.', [
      { t: 'Sí, descartar', c: 'sec btn-peligro', f: function () {
        if (enCurso) {
          var m = BIM.cerrarMuestra(st, 'Descartada al medir'), cola = BIM.cola(EVAL.ev.id);
          cola.forEach(function (x) { if (x.id === m.id) x._descartar = true; });
          BIM.ponerCola(EVAL.ev.id, cola);
          st.ultCerrada = null; st.ultimo = null;
          BIM.guardar(st);
          BIM.refrescar();
          DR.toast('Muestra ' + m.numero + ' descartada.');
          BIM.subirPendientes(true).then(function () { BIM.pintarCab(); });
          return;
        }
        st.ultCerrada = null;
        BIM.guardar(st);
        BIM.descartar(ult.id, true, function () { BIM.refrescar(); });
      } },
      { t: 'Cancelar', c: 'sec' }
    ]);
};

/** Marca (o restaura) una muestra como descartada. Si aún está en la cola, se marca allí y se sube. */
BIM.descartar = function (id, valor, listo) {
  var evId = EVAL.ev.id, cola = BIM.cola(evId), it = cola.filter(function (x) { return x.id === id; })[0];
  if (it) {
    it._descartar = valor;
    BIM.ponerCola(evId, cola);
    DR.toast(valor ? 'Muestra descartada.' : 'Muestra restaurada.');
    if (listo) listo();
    return BIM.subirPendientes(true);
  }
  return AT.rpc('rpc_poda_descartar_muestra', { p_id: id, p_descartar: valor }).then(function () {
    ((EVAL.d && EVAL.d.bimMuestras) || []).forEach(function (m) { if (m.id === id) m.descartada = valor; });
    BIM.contador();
    DR.toast(valor ? 'Muestra descartada.' : 'Muestra restaurada.');
    if (listo) listo();
  }).catch(function (e) { DR.toast(e.message, 'error'); });
};

/* ------------------------------------------------ Corregir tiempos (como Tiempos de ciclo: el estudio está en evaluación) */
/** Muestra a corregir: la que está en curso, una de la cola o una ya subida. */
BIM.fuenteMuestra = function (id) {
  var st = BIM.st, evId = EVAL.ev.id;
  if (st && st.muestra && st.muestra.id === id) return { donde: 'curso', m: st.muestra, tiempos: st.muestra.tiempos || [] };
  var it = BIM.cola(evId).filter(function (x) { return x.id === id; })[0];
  if (it) return { donde: 'cola', m: it, tiempos: it.tiempos || [] };
  var sv = ((EVAL.d && EVAL.d.bimMuestras) || []).filter(function (x) { return x.id === id; })[0];
  if (sv) return { donde: 'serv', m: sv, tiempos: ((EVAL.d && EVAL.d.bimTiempos) || []).filter(function (t) { return t.muestra_id === id; }) };
  return null;
};

BIM.etiquetaPaso = function (pid, herr) {
  var p = TOP.paso(pid);
  if (!p) return 'Paso ' + pid;
  if (p.frecuencia === 'OCASIONAL') return 'Fuera de ciclo';
  var i = BIM.indice(BIM.ciclo(herr), pid);
  return 'Paso ' + (i < 0 ? p.orden : i + 1);
};

/** Cambiar, quitar o agregar tiempos de una muestra. Al guardar se vuelve a subir (reemplaza sus tiempos). */
BIM.corregirMuestra = function (id) {
  if (!BIM.edita()) { DR.toast('No puedes editar esta evaluación.', 'info'); return; }
  var f = BIM.fuenteMuestra(id);
  if (!f) { DR.toast('No se encontró la muestra.', 'error'); return; }
  var herr = f.m.herramienta, ult = {}, orden = [];
  // Vale la última medición de cada paso y mano (igual que en el servidor).
  f.tiempos.forEach(function (t) { var k = t.paso_id + '|' + t.mano; if (!ult[k]) orden.push(k); ult[k] = t; });
  var filas = orden.map(function (k) {
    var t = ult[k];
    return { paso_id: t.paso_id, mano: t.mano, ms: t.ms, tipo: t.tipo, descripcion: t.descripcion || '', orden: t.orden, interrumpido: !!t.interrumpido, quitar: false, k: t.k };
  });
  var pasos = BIM.pasosDe(herr);
  var leer = function () {
    DR.$$('[data-corr]').forEach(function (inp) {
      var r = filas[Number(inp.getAttribute('data-corr'))], v = String(inp.value).replace(/,/g, '.').trim();
      r.nuevo = v === '' ? null : Number(v);
    });
  };
  var pintar = function () {
    var lista = filas.map(function (r, i) {
      var desc = r.descripcion || (function () { var p = TOP.paso(r.paso_id); return p ? (r.mano === 'I' ? p.desc_izq : p.desc_der) : ''; })();
      var val = r.nuevo !== undefined ? (r.nuevo === null ? '' : r.nuevo) : (r.ms / 1000).toFixed(3);
      return '<div class="bim-corr-fila' + (r.quitar ? ' quitado' : '') + '"><div class="bim-corr-txt"><b>' + DR.esc(BIM.etiquetaPaso(r.paso_id, herr)) + ' · ' +
        (r.mano === 'I' ? 'Izq' : 'Der') + '</b><small>' + DR.esc(desc) + '</small></div>' +
        '<input type="text" inputmode="decimal" autocomplete="off" data-corr="' + i + '" value="' + val + '"' + (r.quitar ? ' disabled' : '') + ' aria-label="Segundos">' +
        '<button type="button" class="btn mini sec" data-quitar="' + i + '">' + (r.quitar ? 'Volver' : 'Quitar') + '</button></div>';
    }).join('') || '<div class="vacio">Sin tiempos. Agrega uno abajo.</div>';
    UI.abrirHoja('<h2>Corregir tiempos · Muestra ' + f.m.numero + '</h2>' +
      '<div class="sub">' + DR.esc(TOP.herrTxt(herr)) + ' · Toma ' + (f.m.sesion || 1) + (f.donde === 'curso' ? ' · en curso' : '') +
        '. Tiempo en segundos con milésimas (ej. 1.250).</div>' +
      '<div class="bim-corr">' + lista + '</div>' +
      '<div class="top-sub-tit">Agregar un tiempo</div>' +
      '<div class="bim-corr-add"><select id="corrPaso">' + pasos.map(function (p) {
        return '<option value="' + p.id + '">' + DR.esc(BIM.etiquetaPaso(p.id, herr) + ' · ' + (DR.recortar ? DR.recortar(p.desc_der, 40) : p.desc_der)) + '</option>';
      }).join('') + '</select>' +
        '<select id="corrMano"><option value="A">Ambas</option><option value="I">Izq</option><option value="D">Der</option></select>' +
        '<input id="corrSeg" type="text" inputmode="decimal" autocomplete="off" placeholder="seg">' +
        '<button type="button" class="btn mini azul" id="corrAgregar">Agregar</button></div>' +
      '<div class="acciones"><button type="button" class="btn sec" id="corrCancelar">Cancelar</button>' +
        '<button type="button" class="btn verde" id="corrGuardar">Guardar cambios</button></div>');
    DR.$$('[data-quitar]').forEach(function (b) {
      b.onclick = function () { leer(); var r = filas[Number(b.getAttribute('data-quitar'))]; r.quitar = !r.quitar; pintar(); };
    });
    DR.$('#corrCancelar').onclick = UI.cerrarHoja;
    DR.$('#corrAgregar').onclick = function () {
      leer();
      var pid = Number(DR.$('#corrPaso').value), mano = DR.$('#corrMano').value, s = Number(String(DR.$('#corrSeg').value).replace(/,/g, '.').trim());
      var p = TOP.paso(pid);
      if (!p) { DR.toast('Elige un paso.', 'error'); return; }
      if (!(s > 0) || s * 1000 > BIM.PASO_MAX) { DR.toast('Escribe un tiempo entre 0,001 y 600 s.', 'error'); return; }
      var kNuevo = 1 + Math.max.apply(null, [0].concat(filas.map(function (r) { return r.k || 0; })));
      (mano === 'A' ? ['I', 'D'] : [mano]).forEach(function (h) {
        filas = filas.filter(function (r) { return !(r.paso_id === pid && r.mano === h); });
        filas.push({ paso_id: pid, mano: h, ms: Math.round(s * 1000), tipo: h === 'I' ? p.tipo_izq : p.tipo_der, descripcion: h === 'I' ? p.desc_izq : p.desc_der,
          orden: p.orden, interrumpido: false, quitar: false, k: kNuevo });
      });
      pintar();
    };
    DR.$('#corrGuardar').onclick = function () {
      leer();
      var malo = filas.filter(function (r) { return !r.quitar && r.nuevo !== undefined && !(r.nuevo === null || (r.nuevo > 0 && r.nuevo * 1000 <= BIM.PASO_MAX)); });
      if (malo.length) { DR.toast('Hay un tiempo fuera de rango (0,001 a 600 s). Corrígelo o quítalo.', 'error'); return; }
      var kSig = 1 + Math.max.apply(null, [0].concat(filas.map(function (r) { return r.k || 0; })));
      var ts = filas.filter(function (r) { return !r.quitar && r.nuevo !== null; }).map(function (r) {
        return { paso_id: r.paso_id, mano: r.mano, ms: r.nuevo !== undefined ? Math.round(r.nuevo * 1000) : r.ms, tipo: r.tipo, descripcion: r.descripcion,
          orden: r.orden, interrumpido: r.interrumpido, k: r.k || kSig++ };
      });
      if (!ts.length && f.donde !== 'curso') { DR.toast('La muestra quedaría sin tiempos: si no sirve, usa «Descartar».', 'info'); return; }
      BIM.guardarCorreccion(f, ts);
    };
  };
  pintar();
};

BIM.guardarCorreccion = function (f, ts) {
  var st = BIM.st, m = f.m;
  UI.cerrarHoja();
  if (f.donde === 'curso') {
    st.muestra.tiempos = ts; st.k = Math.max.apply(null, [0].concat(ts.map(function (t) { return t.k || 0; }))); st.ultimo = null;
    BIM.guardar(st);
    BIM.refrescar();
    DR.toast('Tiempos corregidos en la muestra en curso.');
    return;
  }
  var nota = m.nota || '';
  if (nota.indexOf('Corregida a mano') < 0) nota = (nota ? nota + ' · ' : '') + 'Corregida a mano';
  var it = { id: m.id, evaluacion_id: m.evaluacion_id || EVAL.ev.id, sesion: m.sesion || 1, numero: m.numero, herramienta: m.herramienta,
    inicio: m.inicio || null, fin: m.fin || new Date().toISOString(), estado: 'COMPLETA', nota: nota, tiempos: ts };
  if (f.donde === 'cola' && m._descartar !== undefined) it._descartar = m._descartar;
  var cola = BIM.cola(it.evaluacion_id).filter(function (x) { return x.id !== it.id; });
  cola.push(it);
  BIM.ponerCola(it.evaluacion_id, cola);
  if (st && st.ultCerrada && st.ultCerrada.id === it.id) { st.ultCerrada = JSON.parse(JSON.stringify(it)); BIM.guardar(st); }
  DR.toast('Corrección guardada. Subiendo…');
  var subir = function () { return BIM.subirPendientes(false); };
  (BIM._subiendo ? BIM._subiendo.then(subir) : subir()).then(function () {
    if (BIM.cont && document.body.contains(BIM.cont)) BIM.pintar(BIM.cont);
  });
};

/* ------------------------------------------------ Pasos (catálogo) */
BIM.pintarPasos = function (c) {
  BIM.soltarWake();
  var puede = BIM.puedePasos(), act = TOP.pasos, quit = TOP.pasosTodos.filter(function (p) { return !p.activo; });
  // La herramienta va como título del grupo, solo cuando cambia (Tijera: 1, 2, 3… · Tijerón: 1, 2…).
  var grupo = function (l, activo) {
    var prev = null, n = 0;
    return l.map(function (p, i) {
      var cab = '';
      if (p.contexto !== prev) {
        prev = p.contexto; n = 0;
        cab = '<div class="bim-grupo">' + (p.contexto === 'GENERAL' ? '' : TOP.ICO_HERR[p.contexto] || '') + '<b>' +
          DR.esc(p.contexto === 'GENERAL' ? 'Ambas herramientas' : TOP.CONTEXTOS[p.contexto] || p.contexto) + '</b></div>';
      }
      n++;
      return cab + fila(p, i, activo, n);
    }).join('');
  };
  var fila = function (p, i, activo, nGrupo) {
    return '<div class="bim-ped' + (activo ? '' : ' quitado') + '"><span class="bim-paso-n">' + (activo ? nGrupo : '—') + '</span>' +
      '<div class="bim-ped-txt"><div>' + BIM.sim(p.tipo_izq) + '<span>' + DR.esc(p.desc_izq) + '</span></div><div>' + BIM.sim(p.tipo_der) + '<span>' + DR.esc(p.desc_der) + '</span></div>' +
      (p.frecuencia === 'OCASIONAL' ? '<small>Fuera de ciclo</small>' : '') + '</div>' +
      (puede ? '<div class="bim-ped-acc">' + (activo ?
        '<button type="button" class="btn mini sec" data-sube="' + p.id + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Subir">↑</button>' +
        '<button type="button" class="btn mini sec" data-baja="' + p.id + '"' + (i === act.length - 1 ? ' disabled' : '') + ' aria-label="Bajar">↓</button>' +
        '<button type="button" class="btn mini sec" data-edita="' + p.id + '">Editar</button>' :
        '<button type="button" class="btn mini sec" data-restaura="' + p.id + '">Restaurar</button>') + '</div>' : '') + '</div>';
  };
  c.innerHTML = '<section class="panel entra"><h2>Pasos del diagrama</h2><div class="sub">Qué hace cada mano en cada paso y su tipo: ' +
    TOP.ORDEN_TIPOS.map(function (k) { return TOP.TIPOS[k].s + ' ' + TOP.TIPOS[k].t; }).join(', ') +
    '. Cada medición guarda una copia del paso: editarlo no cambia lo ya registrado.</div>' +
    (puede ? '<div class="acciones" style="margin:10px 0"><button type="button" class="btn verde chico" id="bimPasoNuevo">' + DR.ICONOS.mas + 'Paso nuevo</button></div>' : '') +
    '<div class="bim-peds">' + (grupo(act, true) || '<div class="vacio">No hay pasos activos.</div>') + '</div></section>' +
    (quit.length ? '<details class="panel"><summary>Pasos quitados (' + quit.length + ')</summary><div class="bim-peds">' +
      grupo(quit, false) + '</div></details>' : '');
  DR.entrarPaneles('#' + (c.id || 'bimCuerpo'));
  if (DR.$('#bimPasoNuevo')) DR.$('#bimPasoNuevo').onclick = function () { BIM.editarPaso(null); };
  DR.$$('[data-edita]', c).forEach(function (b) { b.onclick = function () { BIM.editarPaso(TOP.paso(b.getAttribute('data-edita'))); }; });
  DR.$$('[data-sube]', c).forEach(function (b) { b.onclick = function () { BIM.moverPaso(Number(b.getAttribute('data-sube')), -1, b); }; });
  DR.$$('[data-baja]', c).forEach(function (b) { b.onclick = function () { BIM.moverPaso(Number(b.getAttribute('data-baja')), 1, b); }; });
  DR.$$('[data-restaura]', c).forEach(function (b) {
    b.onclick = function () {
      var p = TOP.paso(b.getAttribute('data-restaura'));
      b.classList.add('cargando');
      BIM.enviarPaso(BIM.filaPaso(p, { activo: true })).then(function () { DR.toast('Paso restaurado.'); })
        .catch(function (e) { b.classList.remove('cargando'); DR.toast(e.message, 'error'); });
    };
  });
};

/** Fila completa que pide rpc_poda_guardar_paso (no hay desactivar_paso: quitar = activo:false). */
BIM.filaPaso = function (p, extra) {
  var f = { id: p.id, desc_izq: p.desc_izq, desc_der: p.desc_der, tipo_izq: p.tipo_izq, tipo_der: p.tipo_der, contexto: p.contexto, frecuencia: p.frecuencia };
  Object.keys(extra || {}).forEach(function (k) { f[k] = extra[k]; });
  return f;
};
BIM.enviarPaso = function (f) {
  return AT.rpc('rpc_poda_guardar_paso', { p: f }).then(function (fila) {
    var l = TOP.pasosTodos.filter(function (x) { return x.id !== fila.id; }).concat([fila]);
    TOP.ponerPasos(l);
    TOP.escribir('cache.pasos', TOP.pasosTodos);
    if (BIM.cont && document.body.contains(BIM.cont)) BIM.pintar(BIM.cont);
    return fila;
  });
};

BIM.moverPaso = function (id, dir, btn) {
  var ids = TOP.pasos.map(function (p) { return p.id; }), i = ids.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  ids[i] = ids[j]; ids[j] = id;
  var todos = ids.concat(TOP.pasosTodos.filter(function (p) { return !p.activo; }).map(function (p) { return p.id; }));
  if (btn) btn.classList.add('cargando');
  AT.rpc('rpc_poda_ordenar_pasos', { p_ids: todos }).then(function () {
    todos.forEach(function (pid, n) { var p = TOP.paso(pid); if (p) p.orden = n + 1; });
    TOP.ponerPasos(TOP.pasosTodos);
    TOP.escribir('cache.pasos', TOP.pasosTodos);
    BIM.pintar(BIM.cont);
  }).catch(function (e) { if (btn) btn.classList.remove('cargando'); DR.toast(e.message, 'error'); });
};

/** Hoja para crear o editar un paso: descripciones, tipo obligatorio por mano, herramienta y frecuencia. */
BIM.editarPaso = function (p) {
  var nuevo = !p, sel = { tipo_izq: p ? p.tipo_izq : '', tipo_der: p ? p.tipo_der : '', contexto: p ? p.contexto : 'GENERAL', frecuencia: p ? p.frecuencia : 'CICLO' };
  var tipos = function (g) {
    return '<div class="bim-tipos" data-grupo="' + g + '">' + TOP.ORDEN_TIPOS.map(function (k) {
      return '<button type="button" class="bim-tipo' + (sel[g] === k ? ' activo' : '') + '" data-v="' + k + '" style="--c:' + TOP.TIPOS[k].c + '">' +
        '<span class="bim-sim">' + TOP.TIPOS[k].s + '</span><small>' + DR.esc(TOP.TIPOS[k].t) + '</small></button>';
    }).join('') + '</div>';
  };
  var ops = function (g, l) {
    return '<div class="opciones" data-grupo="' + g + '">' + l.map(function (o) {
      return '<button type="button" class="opcion' + (sel[g] === o[0] ? ' activa' : '') + '" data-v="' + o[0] + '">' + DR.esc(o[1]) + '</button>';
    }).join('') + '</div>';
  };
  UI.abrirHoja('<h2>' + (nuevo ? 'Paso nuevo' : 'Editar paso') + '</h2><div class="sub">' + (nuevo ? 'Se agrega al final de la lista; luego puedes moverlo con las flechas.' :
      'Lo ya medido conserva la descripción y el tipo de antes.') + '</div>' +
    '<div class="form" id="frmPaso" style="margin-top:12px">' +
    '<div class="campo ancho"><label>Mano izquierda</label><textarea data-campo="desc_izq" rows="2" maxlength="300" placeholder="Ej. Sujeta la rama seleccionada (usa «—» si no hace nada)">' + DR.esc(p ? p.desc_izq : '') + '</textarea></div>' +
    '<div class="campo ancho"><label>Tipo · mano izquierda <em>obligatorio</em></label>' + tipos('tipo_izq') + '</div>' +
    '<div class="campo ancho"><label>Mano derecha</label><textarea data-campo="desc_der" rows="2" maxlength="300" placeholder="Ej. Cierra las tijeras y realiza el corte">' + DR.esc(p ? p.desc_der : '') + '</textarea></div>' +
    '<div class="campo ancho"><label>Tipo · mano derecha <em>obligatorio</em></label>' + tipos('tipo_der') + '</div>' +
    '<div class="campo ancho"><label>Herramienta <em>Ambas si no sabes</em></label>' + ops('contexto', [['TIJERA', 'Tijera'], ['TIJERON', 'Tijerón'], ['GENERAL', 'Ambas']]) + '</div>' +
    '<div class="campo ancho"><label>Frecuencia</label>' + ops('frecuencia', [['CICLO', 'Ciclo (cada muestra)'], ['OCASIONAL', 'Fuera de ciclo (cuando ocurre)']]) + '</div>' +
    '</div><div id="pasoQuitarConf"></div>' +
    '<div class="acciones"><button type="button" class="btn verde" id="btnGuardarPaso">Guardar</button>' +
    (nuevo ? '' : '<button type="button" class="btn sec btn-peligro" id="btnQuitarPaso">Quitar paso</button>') +
    '<button type="button" class="btn sec" onclick="UI.cerrarHoja()">Cancelar</button></div>');
  DR.$$('#hojaTarjeta [data-grupo]').forEach(function (g) {
    var k = g.getAttribute('data-grupo');
    DR.$$('[data-v]', g).forEach(function (b) {
      b.onclick = function () {
        sel[k] = b.getAttribute('data-v');
        DR.$$('[data-v]', g).forEach(function (o) { o.classList.toggle(o.classList.contains('opcion') ? 'activa' : 'activo', o === b); });
      };
    });
  });
  DR.$('#btnGuardarPaso').onclick = function () {
    var f = UI.leerForm('frmPaso'), btn = this;
    var fila = { id: p ? p.id : null, desc_izq: (f.desc_izq || '').trim() || '—', desc_der: (f.desc_der || '').trim() || '—',
      tipo_izq: sel.tipo_izq, tipo_der: sel.tipo_der, contexto: sel.contexto, frecuencia: sel.frecuencia || 'CICLO' };
    if (fila.desc_izq === '—' && fila.desc_der === '—') { DR.toast('Describe lo que hace al menos una mano.', 'error'); return; }
    if (!fila.tipo_izq || !fila.tipo_der) { DR.toast('Elige el tipo de cada mano.', 'error'); return; }
    if (!fila.contexto) { DR.toast('Elige la herramienta del paso.', 'error'); return; }
    btn.classList.add('cargando');
    BIM.enviarPaso(fila).then(function () { UI.cerrarHoja(); DR.toast(nuevo ? 'Paso agregado.' : 'Paso guardado.'); })
      .catch(function (e) { btn.classList.remove('cargando'); DR.toast(e.message, 'error'); });
  };
  if (DR.$('#btnQuitarPaso')) DR.$('#btnQuitarPaso').onclick = function () {
    var cf = DR.$('#pasoQuitarConf');
    cf.innerHTML = '<div class="bim-confirma"><b>¿Quitar este paso?</b><p>Deja de aparecer al medir. Lo ya medido se conserva y puedes restaurarlo desde «Pasos quitados».</p>' +
      '<div class="acciones"><button type="button" class="btn chico sec btn-peligro" id="btnQuitarSi">Sí, quitar</button><button type="button" class="btn chico sec" id="btnQuitarNo">No</button></div></div>';
    DR.$('#btnQuitarNo').onclick = function () { cf.innerHTML = ''; };
    DR.$('#btnQuitarSi').onclick = function () {
      var b = this;
      b.classList.add('cargando');
      BIM.enviarPaso(BIM.filaPaso(p, { activo: false })).then(function () { UI.cerrarHoja(); DR.toast('Paso quitado.'); })
        .catch(function (e) { b.classList.remove('cargando'); DR.toast(e.message, 'error'); });
    };
  };
};
