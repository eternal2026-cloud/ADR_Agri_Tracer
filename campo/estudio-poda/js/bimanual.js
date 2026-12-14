/* ============================================================================
 * bimanual.js — PESTAÑA BIMANUAL DE LA EVALUACIÓN (objeto BIM)
 * Tres segmentos: Tomar | Lista del día | Resumen.
 * Desde 0083 los pasos van SEPARADOS POR MANO: cada evaluación (un podador en un día)
 * tiene su propia lista por herramienta (Tijera / Tijerón) y por mano, que arma el
 * auxiliar en el orden que ve (poda_bim_lista, catálogo poda_bim_acciones). Una mano
 * puede hacer una acción y la otra nada.
 * Tomar: un solo cronómetro con milisegundos; se elige la mano (Izq / Der) y se mide
 * la acción que toca de SU lista. Cada mano lleva su propio avance; la muestra se
 * cierra cuando las dos manos (las que tienen lista) llegan al final, o a mano.
 * Un mismo botón hace INICIO y FIN; se mide con performance.now() y el ev.timeStamp
 * del pointerdown. El estado en curso vive en localStorage (integra.poda.bim.<evalId>)
 * con t0_epoch para recuperarse tras una recarga (esa medición queda «interrumpido»).
 * Cada muestra cerrada va a la cola integra.poda.pend.bim.<evalId> y sube con UNA
 * llamada a rpc_poda_guardar_muestra (id uuid del celular: reintentar no duplica).
 * Resumen: BIMRES (bim-resumen.js) con los datos de esta evaluación.
 * ==========================================================================*/
var BIM = { sucio: false, seg: 'tomar', st: null, cont: null, famLista: null, _raf: 0, _wake: null, _quiereWake: false, _t0: null, _run: null, _ult: -1e9, _conf: false, _subiendo: null };

/** Toques dentro de 80 ms del anterior se ignoran; un paso de menos de 100 ms se rechaza; más de 60 s pregunta. */
BIM.TOQUE_MIN = 80;
BIM.PASO_MIN = 100;
BIM.PASO_AVISO = 60000;
/** Tope de poda_bim_tiempos.ms (check 0–600000 en la migración 0081). */
BIM.PASO_MAX = 600000;
BIM.MANOS = [['I', 'Mano izquierda', 'Izq'], ['D', 'Mano derecha', 'Der']];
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
BIM.manoTxt = function (m) { return m === 'I' ? 'Mano izquierda' : 'Mano derecha'; };
BIM.manoCorta = function (m) { return m === 'I' ? 'Izq' : 'Der'; };
BIM.otra = function (m) { return m === 'I' ? 'D' : 'I'; };

/* ------------------------------------------------ lista del día (por herramienta y mano) */
BIM.fam = function (herr) { return TOP.familia(herr); };
/** Familias (TIJERA / TIJERON) de la evaluación, en el orden de sus herramientas. */
BIM.familias = function () {
  var l = [];
  ((EVAL.ev && EVAL.ev.herramientas) || []).forEach(function (k) { var f = TOP.familia(k); if (l.indexOf(f) < 0) l.push(f); });
  return l.length ? l : ['TIJERA'];
};
/** Herramienta exacta con la que se mide una familia: la tijera, o el tijerón en uso. */
BIM.herrDeFam = function (fam) {
  if (fam === 'TIJERON' && window.TIEMPOS && TIEMPOS.tijeronActual) { var t = TIEMPOS.tijeronActual(); if (t) return t; }
  return ((EVAL.ev && EVAL.ev.herramientas) || []).filter(function (k) { return TOP.familia(k) === fam; })[0] || (fam === 'TIJERA' ? 'TIJERA' : 'TIJERON_ASR_M');
};
BIM.filasLista = function () { return (EVAL.d && EVAL.d.bimLista) || []; };
/** Acciones de la lista del día de una mano, en orden. */
BIM.lista = function (fam, mano) {
  return BIM.filasLista().filter(function (f) { return f.familia === fam && f.mano === mano; })
    .sort(function (a, b) { return a.orden - b.orden; })
    .map(function (f) { return TOP.accion(f.accion_id) || { id: f.accion_id, mano: mano, descripcion: 'Acción ' + f.accion_id, tipo: 'O' }; });
};
BIM.hayLista = function (fam) { return BIM.lista(fam, 'I').length + BIM.lista(fam, 'D').length > 0; };
BIM.indice = function (l, id) { for (var i = 0; i < l.length; i++) if (l[i].id === id) return i; return -1; };
/** Acción que toca medir en una mano (la elegida, o la primera de su lista). */
BIM.actual = function (st, mano) {
  var l = BIM.lista(BIM.fam(st.herr), mano), id = (st.ptr || {})[mano];
  return l.filter(function (a) { return a.id === id; })[0] || l[0] || null;
};
/** Guarda la lista de una mano en el servidor y en EVAL.d.bimLista. ids en orden. */
BIM.guardarLista = function (fam, mano, ids) {
  var evId = EVAL.ev.id;
  return AT.rpc('rpc_poda_guardar_lista', { p_eval: evId, p_familia: fam, p_mano: mano, p_ids: ids }).then(function () {
    if (!EVAL.ev || EVAL.ev.id !== evId) return;
    EVAL.d.bimLista = BIM.filasLista().filter(function (f) { return !(f.familia === fam && f.mano === mano); })
      .concat(ids.map(function (id, i) { return { evaluacion_id: evId, familia: fam, mano: mano, accion_id: id, orden: i + 1 }; }));
    TOP.escribir('bimlista.' + evId, EVAL.d.bimLista);
  });
};
BIM.cargarLista = function () {
  var id = EVAL.ev.id;
  return sb.from('poda_bim_lista').select('*').eq('evaluacion_id', id).order('orden').then(function (r) {
    if (r.error) throw new Error(r.error.message);
    if (EVAL.ev && EVAL.ev.id === id) { EVAL.d.bimLista = r.data || []; TOP.escribir('bimlista.' + id, EVAL.d.bimLista); }
  }).catch(function () {
    // Sin señal: la última lista vista en este celular.
    if (EVAL.ev && EVAL.ev.id === id) EVAL.d.bimLista = TOP.leer('bimlista.' + id, []) || [];
  });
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

/** Clave de un tiempo: la acción (0083) o, en lo medido antes, el paso + la mano. */
BIM.claveT = function (t) { return (t.accion_id ? 'a' + t.accion_id : 'p' + t.paso_id) + '|' + t.mano; };

/**
 * jsonb de rpc_poda_guardar_muestra (0083):
 * { id, evaluacion_id, sesion, numero, herramienta, inicio, fin, estado, nota,
 *   tiempos: [{ accion_id, paso_id, mano, ms, tipo, descripcion, orden, interrumpido }] }
 * Un tiempo fuera de 0–600000 ms no se envía (rompería el check): queda una nota.
 */
BIM.payload = function (m) {
  var fuera = 0;
  var ts = (m.tiempos || []).filter(function (t) {
    var ok = typeof t.ms === 'number' && isFinite(t.ms) && t.ms >= 0 && t.ms <= BIM.PASO_MAX && TOP.TIPOS[t.tipo] && (t.accion_id || t.paso_id) && (t.mano === 'I' || t.mano === 'D');
    if (!ok) fuera++;
    return ok;
  });
  var nota = m.nota || '';
  if (fuera) { nota = (nota ? nota + ' · ' : '') + fuera + ' tiempo(s) fuera de rango no se guardaron'; }
  return {
    id: m.id, evaluacion_id: m.evaluacion_id, sesion: m.sesion, numero: m.numero, herramienta: m.herramienta,
    inicio: m.inicio || null, fin: m.fin || null, estado: 'COMPLETA', nota: nota,
    tiempos: ts.map(function (t) {
      return { accion_id: t.accion_id || null, paso_id: t.paso_id || null, mano: t.mano, ms: Math.round(t.ms), tipo: t.tipo, descripcion: t.descripcion || '',
        orden: t.orden, interrumpido: !!t.interrumpido };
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

/** Tras subir: la fila devuelta y sus tiempos (vale la última medición de cada acción) pasan a EVAL.d. */
BIM.alSubir = function (evId, fila, it) {
  if (!EVAL.ev || EVAL.ev.id !== evId || !EVAL.d || !fila) return;
  var d = EVAL.d;
  d.bimMuestras = (d.bimMuestras || []).filter(function (m) { return m.id !== fila.id; }).concat([fila]);
  var p = BIM.payload(it), ult = {}, orden = [];
  p.tiempos.forEach(function (t) { var k = BIM.claveT(t); if (!ult[k]) orden.push(k); ult[k] = t; });
  d.bimTiempos = (d.bimTiempos || []).filter(function (t) { return t.muestra_id !== fila.id; }).concat(orden.map(function (k) {
    var t = ult[k];
    return { muestra_id: fila.id, evaluacion_id: evId, accion_id: t.accion_id, paso_id: t.paso_id, mano: t.mano, ms: t.ms, tipo: t.tipo,
      descripcion: t.descripcion || null, orden: t.orden, interrumpido: t.interrumpido };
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
  if (!st || st.ev !== ev.id) st = { ev: ev.id, sesion: BIM.sesionInicial(), herr: null, mano: 'D', ptr: {}, muestra: null, corriendo: null, k: 0, ultCerrada: null, ultimo: null };
  // Estado de la versión anterior (pasos con las dos manos juntas).
  if (st.mano !== 'I' && st.mano !== 'D') st.mano = 'D';
  if (!st.ptr) st.ptr = {};
  if (st.corriendo && !st.corriendo.accion_id) st.corriendo = null;
  if (st.muestra && (st.muestra.tiempos || []).some(function (t) { return !t.accion_id; })) st.muestra = null;
  var hs = ev.herramientas || [];
  if (!st.herr || hs.indexOf(st.herr) < 0) st.herr = BIM.herrDeFam(BIM.familias()[0]);
  // Cambió el tijerón en Tiempos: el bimanual sigue al tijerón en uso (sin cortar una muestra a medias).
  if (BIM.fam(st.herr) === 'TIJERON' && !st.corriendo && !(st.muestra && st.muestra.tiempos.length)) st.herr = BIM.herrDeFam('TIJERON');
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
    sb.from('poda_bim_tiempos').select('*').eq('evaluacion_id', id).order('id')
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
  if (!EVAL.d.bimMuestras || !EVAL.d.bimTiempos || !EVAL.d.bimLista) {
    cont.innerHTML = '<div class="vacio">Cargando el bimanual…</div>';
    var pr = [];
    if (!EVAL.d.bimMuestras || !EVAL.d.bimTiempos) pr.push(BIM.cargar());
    if (!EVAL.d.bimLista) pr.push(BIM.cargarLista());
    Promise.all(pr).then(function () { if (BIM.cont === cont && document.body.contains(cont)) BIM.pintar(cont); }).catch(function (e) { UI.error(cont, e); });
    return;
  }
  var edita = BIM.edita();
  BIM.cargarEstado();
  var segs = (edita ? [['tomar', 'Tomar']] : []).concat([['lista', 'Lista del día'], ['resumen', 'Resumen']]);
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
  else if (BIM.seg === 'lista') BIM.pintarListaDia(c);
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
  var st = BIM.st, fams = BIM.familias(), fam = BIM.fam(st.herr);
  var cabHerr = fams.length > 1 ? '<div class="bim-herrs">' + fams.map(function (f) {
    var k = f === fam ? st.herr : BIM.herrDeFam(f);
    return '<button type="button" class="bim-herr' + (f === fam ? ' activo' : '') + '" data-herr="' + DR.esc(k) + '">' + TOP.icoHerr(k) + '<b>' + DR.esc(TOP.herrTxt(k)) + '</b></button>';
  }).join('') + '</div>' : '<div class="bim-herr-uno">' + TOP.icoHerr(st.herr) + '<b>' + DR.esc(TOP.herrTxt(st.herr)) + '</b></div>';
  if (!BIM.hayLista(fam)) {
    c.innerHTML = '<section class="panel bim-cab">' + cabHerr +
      '<div class="aviso alerta" style="margin-top:6px"><b>Primero arma la lista del día.</b> Elige qué hace cada mano con ' + DR.esc(TOP.herrTxt(st.herr)) +
      ' y en qué orden, según lo que ves en este podador.</div>' +
      '<div class="acciones"><button type="button" class="btn verde" id="bimIrLista">Armar lista del día</button></div></section>';
    DR.$$('[data-herr]', c).forEach(function (b) { b.onclick = function () { BIM.cambiarHerr(b.getAttribute('data-herr')); }; });
    DR.$('#bimIrLista').onclick = function () { BIM.famLista = fam; BIM.seg = 'lista'; BIM.pintar(BIM.cont); };
    return;
  }
  c.innerHTML = '<div id="bimAviso"></div>' +
    '<section class="panel bim-cab">' + cabHerr +
      '<div class="bim-toma"><div><b id="bimToma"></b><small id="bimTomaSub"></small></div><button type="button" class="btn sec chico" id="bimTerminar">Terminar toma</button></div>' +
      '<div class="bim-fila"><span class="bim-etq">Mano</span><div class="opciones bim-manos">' + BIM.MANOS.map(function (m) {
        return '<button type="button" class="opcion" data-mano="' + m[0] + '">' + m[2] + ' <small data-manoav="' + m[0] + '"></small></button>';
      }).join('') + '</div></div>' +
      '<div id="bimConfirma"></div>' +
    '</section>' +
    '<section class="panel bim-actual" id="bimActual"></section>' +
    '<section class="panel"><div class="bim-lista-cab"><h2 id="bimListaTit"></h2><button type="button" class="btn mini sec" id="bimAgregar">' + DR.ICONOS.mas + 'Actividad</button></div>' +
      '<div class="sub">Toca una acción para que sea la siguiente en medirse. Si ves otra, agrégala con «+ Actividad».</div><div id="bimLista" class="bim-lista"></div></section>' +
    '<div class="bim-opc"><button type="button" class="opcion" id="bimEnc">Encadenar</button>' +
      '<button type="button" class="btn sec chico" id="bimCerrarM">Cerrar muestra</button>' +
      '<button type="button" class="btn sec chico" id="bimCorregir">Corregir tiempos</button>' +
      '<button type="button" class="btn sec chico btn-peligro" id="bimDescartar">Descartar última muestra</button></div>' +
    '<div class="ayuda-campo bim-ayuda">Elige la mano y toca INICIO / FIN. Cada mano avanza en su propia lista; al terminar una mano se pasa sola a la otra. ' +
      'La muestra se guarda cuando las dos manos completan su lista (o con «Cerrar muestra»). Encadenar: al tocar FIN arranca enseguida la acción siguiente de esa mano. ' +
      'Deshacer cancela la acción en curso o quita el último tiempo. Saltar pasa a la siguiente sin medir.</div>' +
    '<div class="bim-espacio"></div>' +
    '<div class="bim-barra" id="bimBarra"><button type="button" class="btn sec bim-lado" id="bimDeshacer">↶ Deshacer</button>' +
      '<button type="button" class="bim-main bim-ini" id="bimMain">INICIO</button>' +
      '<button type="button" class="btn sec bim-lado" id="bimSaltar">Saltar ›</button></div>';

  DR.$$('[data-herr]', c).forEach(function (b) { b.onclick = function () { BIM.cambiarHerr(b.getAttribute('data-herr')); }; });
  DR.$$('[data-mano]', c).forEach(function (b) {
    b.onclick = function () { BIM.elegirMano(b.getAttribute('data-mano')); };
  });
  DR.$('#bimTerminar').onclick = BIM.terminarToma;
  DR.$('#bimEnc').onclick = function () { TOP.escribir('bim.encadenar', !BIM.encadenar()); BIM.pintarCab(); };
  DR.$('#bimDescartar').onclick = BIM.descartarUltima;
  DR.$('#bimCerrarM').onclick = BIM.cerrarAMano;
  DR.$('#bimAgregar').onclick = function () {
    if (BIM._conf) return;
    BIM.agregarAccion(BIM.fam(st.herr), st.mano, function () { BIM.refrescar(); });
  };
  DR.$('#bimCorregir').onclick = function () {
    if (BIM._conf) return;
    if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) antes de corregir.', 'info'); return; }
    var m = st.muestra && st.muestra.tiempos.length ? st.muestra : BIM.ultimaCerrada();
    if (!m) { DR.toast('Aún no hay tiempos que corregir.', 'info'); return; }
    BIM.corregirMuestra(m.id);
  };
  DR.$('#bimLista').onclick = function (e) {
    var b = e.target.closest ? e.target.closest('[data-accion]') : null;
    if (b) BIM.elegirAccion(Number(b.getAttribute('data-accion')));
  };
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

/** Acciones ya medidas de una mano en la muestra en curso. */
BIM.hechas = function (st, mano) {
  var r = {};
  ((st.muestra && st.muestra.tiempos) || []).forEach(function (t) { if (t.mano === mano && t.accion_id) r[t.accion_id] = true; });
  return r;
};

BIM.pintarCab = function () {
  var st = BIM.st, el = DR.$('#bimToma');
  if (!el) return;
  var hechas = BIM.enToma(st.sesion, st.muestra && st.muestra.id).length, fam = BIM.fam(st.herr);
  el.textContent = 'Toma ' + st.sesion + ' · Muestra ' + (hechas + 1);
  var total = BIM.todas().filter(function (m) { return !m.descartada; }).length;
  DR.$('#bimTomaSub').textContent = total + ' muestra(s) válidas en la evaluación' + (st.muestra && st.muestra.tiempos.length ? ' · muestra en curso' : '');
  DR.$$('[data-mano]').forEach(function (b) { b.classList.toggle('activa', b.getAttribute('data-mano') === st.mano); });
  BIM.MANOS.forEach(function (m) {
    var s = DR.$('[data-manoav="' + m[0] + '"]');
    if (!s) return;
    var l = BIM.lista(fam, m[0]), h = BIM.hechas(st, m[0]), n = l.filter(function (a) { return h[a.id]; }).length;
    s.textContent = l.length ? n + '/' + l.length + ((st.muestra && st.muestra.hecho && st.muestra.hecho[m[0]]) ? ' ✓' : '') : 'sin lista';
  });
  var enc = DR.$('#bimEnc');
  if (enc) { enc.classList.toggle('activa', BIM.encadenar()); enc.textContent = 'Encadenar: ' + (BIM.encadenar() ? 'sí' : 'no'); }
};

BIM.pintarActual = function () {
  var el = DR.$('#bimActual'), st = BIM.st;
  if (!el) return;
  var c = st.corriendo, mano = c ? c.mano : st.mano;
  var q = (c && TOP.accion(c.accion_id)) || BIM.actual(st, mano);
  if (!q) {
    el.classList.remove('corriendo');
    el.innerHTML = '<div class="vacio">La ' + DR.esc(BIM.manoTxt(mano).toLowerCase()) + ' no tiene acciones en la lista del día. Agrégalas con «+ Actividad» o elige la otra mano.</div>';
    return;
  }
  var l = BIM.lista(BIM.fam(st.herr), mano), i = BIM.indice(l, q.id);
  var ult = st.ultimo ? TOP.accion(st.ultimo.accion_id) : null;
  el.classList.toggle('corriendo', !!c);
  el.innerHTML = '<div class="bim-actual-cab"><span class="bim-n">' + DR.esc(BIM.manoTxt(mano)) + ' · ' + (i < 0 ? 'fuera de la lista' : 'acción ' + (i + 1) + ' de ' + l.length) + '</span>' +
    (c ? '<span class="pill ' + (c.interrumpido ? 'naranja' : 'verde') + '">' + (c.interrumpido ? 'Recuperado tras recargar' : 'Midiendo') + '</span>' : '') + '</div>' +
    '<div class="bim-accion-actual">' + BIM.sim(q.tipo, 'grande') + '<p>' + DR.esc(q.descripcion) + '</p></div>' +
    '<div class="bim-crono" id="bimCrono">' + TOP.crono(c ? BIM.transcurrido(st) : 0) + '</div>' +
    '<div class="bim-ultimo">' + (st.ultimo ? 'Último: ' + DR.esc(BIM.manoCorta(st.ultimo.mano)) + ' · «' + DR.esc(DR.recortar(ult ? ult.descripcion : '', 40)) + '» · <b>' + TOP.ms(st.ultimo.ms) + '</b>' :
      'Toca INICIO cuando empiece la acción.') + '</div>';
};

/** Último tiempo y n.° de veces medida cada acción (servidor + cola + muestra en curso) con esta herramienta. */
BIM.stats = function (st) {
  var r = {}, herr = st.herr;
  var poner = function (aid, ms) { var x = r[aid] = r[aid] || { n: 0, ult: null }; x.n++; x.ult = ms; };
  var cola = BIM.cola(EVAL.ev.id), enCola = {};
  cola.forEach(function (m) { enCola[m.id] = true; });
  var ms = {};
  ((EVAL.d && EVAL.d.bimMuestras) || []).forEach(function (m) { if (!enCola[m.id] && !m.descartada && m.herramienta === herr) ms[m.id] = m; });
  ((EVAL.d && EVAL.d.bimTiempos) || []).filter(function (t) { return ms[t.muestra_id] && t.accion_id; })
    .sort(function (a, b) { return (ms[a.muestra_id].numero || 0) - (ms[b.muestra_id].numero || 0); })
    .forEach(function (t) { poner(t.accion_id, t.ms); });
  var deMuestra = function (m) {
    var k = {};
    (m.tiempos || []).forEach(function (t) { if (!t.accion_id) return; var kk = t.accion_id + '|' + t.mano; if (!k[kk]) { k[kk] = 1; poner(t.accion_id, t.ms); } else r[t.accion_id].ult = t.ms; });
  };
  cola.filter(function (m) { return m.herramienta === herr && m._descartar !== true; }).forEach(deMuestra);
  if (st.muestra && st.muestra.herramienta === herr) deMuestra(st.muestra);
  return r;
};

BIM.pintarLista = function () {
  var st = BIM.st, el = DR.$('#bimLista');
  if (!el) return;
  var fam = BIM.fam(st.herr), l = BIM.lista(fam, st.mano), s = BIM.stats(st), act = BIM.actual(st, st.mano);
  var corre = st.corriendo && st.corriendo.mano === st.mano ? st.corriendo.accion_id : null, h = BIM.hechas(st, st.mano);
  DR.$('#bimListaTit').textContent = BIM.manoTxt(st.mano) + ' · ' + TOP.herrTxt(st.herr);
  el.innerHTML = l.map(function (a, i) {
    var x = s[a.id];
    return '<button type="button" class="bim-paso' + (act && act.id === a.id ? ' actual' : '') + (corre === a.id ? ' corriendo' : '') + (h[a.id] ? ' hecho' : '') + '" data-accion="' + a.id + '">' +
      '<span class="bim-paso-n">' + (h[a.id] ? '✓' : i + 1) + '</span><span class="bim-paso-txt"><span>' + BIM.sim(a.tipo) + DR.esc(a.descripcion) + '</span></span>' +
      '<span class="bim-paso-dato">' + (x ? '<b>' + TOP.ms(x.ult) + '</b><small>×' + x.n + '</small>' : '<small>sin medir</small>') + '</span></button>';
  }).join('') || '<div class="vacio">Sin acciones para esta mano.</div>';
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
BIM.elegirMano = function (m) {
  var st = BIM.st;
  if (m === st.mano) return;
  st.mano = m;
  BIM.guardar(st);
  BIM.pintarCab(); BIM.pintarActual(); BIM.pintarLista();
  if (st.corriendo) DR.toast('La acción en curso sigue con la ' + BIM.manoTxt(st.corriendo.mano).toLowerCase() + '; el cambio vale desde la siguiente.', 'info');
};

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
  if (ms < BIM.PASO_MIN) { DR.toast('Menos de 0,1 s: no se guardó. La acción sigue corriendo.', 'info'); return; }
  if (ms > BIM.PASO_AVISO) { BIM.preguntarLargo(st, ms); return; }
  BIM.fin(st, ms, t, false);
};

BIM.nuevaMuestra = function (st) {
  return { id: BIM.uuid(), evaluacion_id: EVAL.ev.id, sesion: st.sesion, numero: BIM.siguienteNumero(), herramienta: st.herr, inicio: new Date().toISOString(), tiempos: [], hecho: {} };
};

BIM.iniciar = function (st, t) {
  var a = BIM.actual(st, st.mano);
  if (!a) { DR.toast('La ' + BIM.manoTxt(st.mano).toLowerCase() + ' no tiene acciones: agrégalas con «+ Actividad».', 'error'); return false; }
  if (!st.muestra) st.muestra = BIM.nuevaMuestra(st);
  var id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  st.corriendo = { id: id, accion_id: a.id, mano: st.mano, t0_epoch: Date.now() - (BIM.perfAhora() - t), interrumpido: false };
  st.ptr[st.mano] = a.id;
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
  bot.push({ t: 'Descartar esta acción', c: 'sec btn-peligro', f: function () { BIM.cancelarPaso(st); DR.toast('Acción descartada: no se guardó.', 'info'); } });
  if (ms <= BIM.PASO_MAX) bot.push({ t: 'Sigue midiendo', c: 'sec', f: function () { BIM.arrancarTic(); } });
  BIM.confirmar('¿Olvidaste tocar FIN?', 'Esta acción lleva ' + TOP.crono(ms) + (ms > BIM.PASO_MAX ? '. Pasa de 10 min y no se puede guardar.' : '. Si fue real, guárdala.'), bot);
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
  if (BIM.encadenar() && !sinEncadenar && t !== null && !r.cerrada) BIM.iniciar(st, t);
  BIM.guardar(st);
  BIM.refrescar();
  if (st.corriendo) BIM.arrancarTic();
  if (r.cerrada) {
    DR.toast('Muestra ' + r.cerrada.numero + ' guardada. Sigue la siguiente.');
    BIM.subirPendientes(true).then(function () { BIM.pintarCab(); BIM.pintarLista(); });
  } else if (r.cambioMano) DR.toast(BIM.manoTxt(r.termino) + ' completa: sigue la ' + BIM.manoTxt(st.mano).toLowerCase() + '.', 'info');
};

/**
 * Avanza el puntero de una mano tras medir (o saltar) la acción `aid`. Si era la última de su lista,
 * esa mano queda completa en la muestra; con las dos completas, la muestra se cierra.
 * Devuelve { cerrada, cambioMano, termino }.
 */
BIM.avanzar = function (st, mano, aid, notaCierre) {
  var l = BIM.lista(BIM.fam(st.herr), mano), i = BIM.indice(l, aid), r = { cerrada: null, cambioMano: false, termino: null };
  if (i < 0) return r;   // acción que ya no está en la lista: el puntero no cambia
  if (i < l.length - 1) { st.ptr[mano] = l[i + 1].id; return r; }
  st.ptr[mano] = l[0].id;
  if (!st.muestra) return r;
  st.muestra.hecho = st.muestra.hecho || {};
  st.muestra.hecho[mano] = true;
  var otra = BIM.otra(mano), lo = BIM.lista(BIM.fam(st.herr), otra);
  if (!lo.length || st.muestra.hecho[otra]) {
    r.cerrada = BIM.cerrarMuestra(st, notaCierre || '');
    st.ptr = {};
  } else if (st.mano === mano) { st.mano = otra; r.cambioMano = true; r.termino = mano; }
  return r;
};

/** Guarda el tiempo de la acción corriendo y avanza esa mano. */
BIM.registrar = function (st, ms) {
  var c = st.corriendo, a = TOP.accion(c.accion_id) || { id: c.accion_id, tipo: 'O', descripcion: '' };
  if (!st.muestra) st.muestra = BIM.nuevaMuestra(st);
  var l = BIM.lista(BIM.fam(st.herr), c.mano), i = BIM.indice(l, a.id);
  st.k = (st.k || 0) + 1;
  st.muestra.tiempos.push({ accion_id: a.id, mano: c.mano, ms: ms, tipo: a.tipo, descripcion: a.descripcion, orden: i < 0 ? null : i + 1, interrumpido: !!c.interrumpido, k: st.k });
  st.ultimo = { accion_id: a.id, ms: ms, mano: c.mano };
  st.ultCerrada = null;
  st.corriendo = null; BIM._t0 = null; BIM._run = null;
  var r = BIM.avanzar(st, c.mano, a.id, '');
  r.accion = a;
  return r;
};

/** Cierra la muestra en curso y la pone en la cola. Siempre vale (aunque falten acciones): la nota solo informa. */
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

BIM.cerrarAMano = function () {
  var st = BIM.st;
  if (BIM._conf) return;
  if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) antes de cerrar la muestra.', 'info'); return; }
  if (!(st.muestra && st.muestra.tiempos.length)) { DR.toast('La muestra en curso aún no tiene tiempos.', 'info'); return; }
  var m = BIM.cerrarMuestra(st, 'Cerrada a mano');
  st.ptr = {};
  BIM.guardar(st);
  BIM.refrescar();
  DR.vibrar([30, 40, 30]);
  DR.toast('Muestra ' + m.numero + ' guardada.');
  BIM.subirPendientes(true).then(function () { BIM.pintarCab(); BIM.pintarLista(); });
};

BIM.elegirAccion = function (id) {
  var st = BIM.st;
  if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) antes de cambiar de acción.', 'info'); return; }
  st.ptr[st.mano] = id;
  DR.vibrar(10);
  BIM.guardar(st);
  BIM.pintarActual(); BIM.pintarLista();
};

BIM.saltar = function () {
  var st = BIM.st;
  if (BIM._conf) return;
  if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) antes de saltar.', 'info'); return; }
  var a = BIM.actual(st, st.mano);
  if (!a) return;
  var r = BIM.avanzar(st, st.mano, a.id, 'Se saltaron acciones');
  BIM.guardar(st);
  BIM.refrescar();
  if (r.cerrada) {
    DR.toast('Muestra ' + r.cerrada.numero + ' guardada.');
    BIM.subirPendientes(true).then(function () { BIM.pintarCab(); });
  } else if (r.cambioMano) DR.toast(BIM.manoTxt(r.termino) + ' completa: sigue la ' + BIM.manoTxt(st.mano).toLowerCase() + '.', 'info');
};

/** Deshacer: cancela la acción en curso; si no, quita el último tiempo (aunque la muestra se haya cerrado con ese toque). */
BIM.deshacer = function () {
  var st = BIM.st;
  if (BIM._conf) return;
  if (st.corriendo) { BIM.cancelarPaso(st); DR.toast('Acción cancelada: no se guardó.', 'info'); return; }
  if (!(st.muestra && st.muestra.tiempos.length)) {
    var m = st.ultCerrada;
    if (!m || m.herramienta !== st.herr || (m.tiempos || []).some(function (t) { return !t.accion_id; })) {
      DR.toast('Nada que deshacer. Si una muestra cerrada estuvo mal, usa «Descartar última muestra».', 'info'); return;
    }
    // Se reabre la última muestra (mismo id): al cerrarla otra vez se vuelve a subir y reemplaza a la anterior.
    BIM.ponerCola(m.evaluacion_id, BIM.cola(m.evaluacion_id).filter(function (x) { return x.id !== m.id; }));
    delete m.fin; delete m.estado; delete m.nota; delete m._error;
    st.muestra = m; st.ultCerrada = null;
  }
  var ts = st.muestra.tiempos, kmax = Math.max.apply(null, ts.map(function (t) { return t.k || 0; }));
  var quit = ts.filter(function (t) { return (t.k || 0) === kmax; })[0];
  st.muestra.tiempos = ts.filter(function (t) { return (t.k || 0) !== kmax; });
  st.muestra.hecho = st.muestra.hecho || {};
  st.muestra.hecho[quit.mano] = false;
  st.mano = quit.mano;
  st.ptr[quit.mano] = quit.accion_id;
  st.ultimo = null;
  BIM.guardar(st);
  BIM.refrescar();
  DR.toast('Se quitó el último tiempo (' + TOP.ms(quit.ms) + ').', 'info');
};

BIM.cambiarHerr = function (k) {
  var st = BIM.st;
  if (k === st.herr || BIM._conf) return;
  var cerrada = null;
  if (st.corriendo) { st.corriendo = null; BIM._t0 = null; BIM._run = null; BIM.pararTic(); }
  if (st.muestra && st.muestra.tiempos.length) cerrada = BIM.cerrarMuestra(st, 'Cambio de herramienta');
  st.muestra = null;
  st.herr = k; st.ptr = {}; st.ultimo = null;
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
      st.sesion++; st.ptr = {}; st.ultCerrada = null; st.ultimo = null;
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
          st.ultCerrada = null; st.ultimo = null; st.ptr = {};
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

/* ------------------------------------------------ Corregir tiempos (el estudio está en evaluación) */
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

/** Texto de un tiempo: la copia guardada al medir, o el catálogo. */
BIM.descDe = function (t) {
  if (t.descripcion) return t.descripcion;
  var a = t.accion_id ? TOP.accion(t.accion_id) : null;
  if (a) return a.descripcion;
  var p = t.paso_id ? TOP.paso(t.paso_id) : null;
  return p ? (t.mano === 'I' ? p.desc_izq : p.desc_der) : '';
};

/** Cambiar, quitar o agregar tiempos de una muestra. Al guardar se vuelve a subir (reemplaza sus tiempos). */
BIM.corregirMuestra = function (id) {
  if (!BIM.edita()) { DR.toast('No puedes editar esta evaluación.', 'info'); return; }
  var f = BIM.fuenteMuestra(id);
  if (!f) { DR.toast('No se encontró la muestra.', 'error'); return; }
  var herr = f.m.herramienta, fam = BIM.fam(herr), ult = {}, orden = [];
  // Vale la última medición de cada acción y mano (igual que en el servidor).
  f.tiempos.forEach(function (t) { var k = BIM.claveT(t); if (!ult[k]) orden.push(k); ult[k] = t; });
  var filas = orden.map(function (k) {
    var t = ult[k];
    return { accion_id: t.accion_id || null, paso_id: t.paso_id || null, mano: t.mano, ms: t.ms, tipo: t.tipo, descripcion: BIM.descDe(t), orden: t.orden,
      interrumpido: !!t.interrumpido, quitar: false, k: t.k };
  }).sort(function (a, b) { return (a.mano === b.mano ? 0 : (a.mano === 'I' ? -1 : 1)) || ((a.orden || 99) - (b.orden || 99)); });
  var manoAdd = (BIM.st && BIM.st.mano) || 'D';
  var leer = function () {
    DR.$$('[data-corr]').forEach(function (inp) {
      var r = filas[Number(inp.getAttribute('data-corr'))], v = String(inp.value).replace(/,/g, '.').trim();
      r.nuevo = v === '' ? null : Number(v);
    });
  };
  var opsAccion = function (mano) {
    return BIM.lista(fam, mano).map(function (a, i) {
      return '<option value="' + a.id + '">' + (i + 1) + ' · ' + DR.esc(DR.recortar(a.descripcion, 46)) + '</option>';
    }).join('') || '<option value="">(sin lista para esta mano)</option>';
  };
  var pintar = function () {
    var lista = filas.map(function (r, i) {
      var val = r.nuevo !== undefined ? (r.nuevo === null ? '' : r.nuevo) : (r.ms / 1000).toFixed(3);
      return '<div class="bim-corr-fila' + (r.quitar ? ' quitado' : '') + '"><div class="bim-corr-txt"><b>' + BIM.manoCorta(r.mano) + (r.orden ? ' · ' + r.orden : '') + '</b>' +
        '<small>' + DR.esc(r.descripcion) + '</small></div>' +
        '<input type="text" inputmode="decimal" autocomplete="off" data-corr="' + i + '" value="' + val + '"' + (r.quitar ? ' disabled' : '') + ' aria-label="Segundos">' +
        '<button type="button" class="btn mini sec" data-quitar="' + i + '">' + (r.quitar ? 'Volver' : 'Quitar') + '</button></div>';
    }).join('') || '<div class="vacio">Sin tiempos. Agrega uno abajo.</div>';
    UI.abrirHoja('<h2>Corregir tiempos · Muestra ' + f.m.numero + '</h2>' +
      '<div class="sub">' + DR.esc(TOP.herrTxt(herr)) + ' · Toma ' + (f.m.sesion || 1) + (f.donde === 'curso' ? ' · en curso' : '') +
        '. Tiempo en segundos con milésimas (ej. 1.250).</div>' +
      '<div class="bim-corr">' + lista + '</div>' +
      '<div class="top-sub-tit">Agregar un tiempo</div>' +
      '<div class="bim-corr-add"><select id="corrMano">' + BIM.MANOS.map(function (m) { return '<option value="' + m[0] + '"' + (m[0] === manoAdd ? ' selected' : '') + '>' + m[2] + '</option>'; }).join('') + '</select>' +
        '<select id="corrPaso">' + opsAccion(manoAdd) + '</select>' +
        '<input id="corrSeg" type="text" inputmode="decimal" autocomplete="off" placeholder="seg">' +
        '<button type="button" class="btn mini azul" id="corrAgregar">Agregar</button></div>' +
      '<div class="acciones"><button type="button" class="btn sec" id="corrCancelar">Cancelar</button>' +
        '<button type="button" class="btn verde" id="corrGuardar">Guardar cambios</button></div>');
    DR.$$('[data-quitar]').forEach(function (b) {
      b.onclick = function () { leer(); var r = filas[Number(b.getAttribute('data-quitar'))]; r.quitar = !r.quitar; pintar(); };
    });
    DR.$('#corrMano').onchange = function () { leer(); manoAdd = this.value; DR.$('#corrPaso').innerHTML = opsAccion(manoAdd); };
    DR.$('#corrCancelar').onclick = UI.cerrarHoja;
    DR.$('#corrAgregar').onclick = function () {
      leer();
      var aid = Number(DR.$('#corrPaso').value), mano = DR.$('#corrMano').value, s = Number(String(DR.$('#corrSeg').value).replace(/,/g, '.').trim());
      var a = TOP.accion(aid);
      if (!a) { DR.toast('Elige una acción.', 'error'); return; }
      if (!(s > 0) || s * 1000 > BIM.PASO_MAX) { DR.toast('Escribe un tiempo entre 0,001 y 600 s.', 'error'); return; }
      var kNuevo = 1 + Math.max.apply(null, [0].concat(filas.map(function (r) { return r.k || 0; })));
      var i = BIM.indice(BIM.lista(fam, mano), aid);
      filas = filas.filter(function (r) { return !(r.accion_id === aid && r.mano === mano); });
      filas.push({ accion_id: aid, paso_id: null, mano: mano, ms: Math.round(s * 1000), tipo: a.tipo, descripcion: a.descripcion, orden: i < 0 ? null : i + 1,
        interrumpido: false, quitar: false, k: kNuevo });
      pintar();
    };
    DR.$('#corrGuardar').onclick = function () {
      leer();
      var malo = filas.filter(function (r) { return !r.quitar && r.nuevo !== undefined && !(r.nuevo === null || (r.nuevo > 0 && r.nuevo * 1000 <= BIM.PASO_MAX)); });
      if (malo.length) { DR.toast('Hay un tiempo fuera de rango (0,001 a 600 s). Corrígelo o quítalo.', 'error'); return; }
      var kSig = 1 + Math.max.apply(null, [0].concat(filas.map(function (r) { return r.k || 0; })));
      var ts = filas.filter(function (r) { return !r.quitar && r.nuevo !== null; }).map(function (r) {
        return { accion_id: r.accion_id, paso_id: r.paso_id, mano: r.mano, ms: r.nuevo !== undefined ? Math.round(r.nuevo * 1000) : r.ms, tipo: r.tipo, descripcion: r.descripcion,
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

/* ------------------------------------------------ Lista del día */
BIM.pintarListaDia = function (c) {
  BIM.soltarWake();
  var fams = BIM.familias(), edita = BIM.edita(), st = BIM.st;
  if (fams.indexOf(BIM.famLista) < 0) BIM.famLista = BIM.fam(st.herr);
  if (fams.indexOf(BIM.famLista) < 0) BIM.famLista = fams[0];
  var fam = BIM.famLista, vacia = !BIM.filasLista().length;
  var medida = st.muestra && st.muestra.tiempos.length && BIM.fam(st.herr) === fam;
  var col = function (mano) {
    var l = BIM.lista(fam, mano);
    return '<div class="bim-dia-col"><div class="bim-dia-tit">' + DR.esc(BIM.manoTxt(mano)) + ' <small>' + l.length + '</small></div>' +
      (l.map(function (a, i) {
        return '<div class="bim-ped"><span class="bim-paso-n">' + (i + 1) + '</span><div class="bim-ped-txt"><div>' + BIM.sim(a.tipo) + '<span>' + DR.esc(a.descripcion) + '</span></div></div>' +
          (edita ? '<div class="bim-ped-acc"><button type="button" class="btn mini sec" data-lmov="' + mano + '|' + a.id + '|-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="Subir">↑</button>' +
            '<button type="button" class="btn mini sec" data-lmov="' + mano + '|' + a.id + '|1"' + (i === l.length - 1 ? ' disabled' : '') + ' aria-label="Bajar">↓</button>' +
            '<button type="button" class="btn mini sec" data-ledit="' + a.id + '">Editar</button>' +
            '<button type="button" class="btn mini sec btn-peligro" data-lquita="' + mano + '|' + a.id + '" aria-label="Quitar de la lista">✕</button></div>' : '') + '</div>';
      }).join('') || '<div class="vacio">Sin acciones: esta mano no hace nada con ' + DR.esc(fam === 'TIJERA' ? 'tijera' : 'tijerón') + ' (o aún no las agregas).</div>') +
      (edita ? '<button type="button" class="btn sec chico bim-dia-add" data-ladd="' + mano + '">' + DR.ICONOS.mas + 'Agregar a la ' + (mano === 'I' ? 'izquierda' : 'derecha') + '</button>' : '') + '</div>';
  };
  c.innerHTML = '<section class="panel entra"><h2>Lista del día</h2><div class="sub">Qué hace <b>cada mano</b> con cada herramienta y en qué orden, según lo que ves en ' +
      DR.esc(EVAL.ev.podador || 'este podador') + ' hoy. Una mano puede hacer una acción y la otra nada. Esta lista es solo de esta evaluación: otro auxiliar arma la suya.</div>' +
    (fams.length > 1 ? '<div class="bim-herrs" style="margin-top:12px">' + fams.map(function (f) {
      var k = BIM.herrDeFam(f);
      return '<button type="button" class="bim-herr' + (f === fam ? ' activo' : '') + '" data-lfam="' + f + '">' + TOP.icoHerr(k) + '<b>' + DR.esc(f === 'TIJERA' ? 'Tijera' : 'Tijerón') + '</b>' +
        '<small>' + (BIM.hayLista(f) ? BIM.lista(f, 'I').length + ' izq · ' + BIM.lista(f, 'D').length + ' der' : 'sin lista') + '</small></button>';
    }).join('') + '</div>' : '') +
    (edita && vacia ? '<div class="acciones"><button type="button" class="btn sec chico" id="bimCopiarLista">Copiar la lista de mi última evaluación</button></div>' : '') +
    (medida ? '<div class="aviso alerta" style="margin-top:10px">Hay una muestra a medias con esta herramienta: los cambios valen para lo que falta medir.</div>' : '') +
    '<div class="bim-dia">' + col('I') + col('D') + '</div>' +
    (edita && BIM.hayLista(fam) ? '<div class="acciones"><button type="button" class="btn verde" id="bimListaTomar">Ir a tomar tiempos</button></div>' : '') +
    '</section>';
  DR.entrarPaneles('#' + (c.id || 'bimCuerpo'));
  var repintar = function () { if (BIM.cont && document.body.contains(BIM.cont)) BIM.pintar(BIM.cont); };
  DR.$$('[data-lfam]', c).forEach(function (b) { b.onclick = function () { BIM.famLista = b.getAttribute('data-lfam'); repintar(); }; });
  DR.$$('[data-ladd]', c).forEach(function (b) { b.onclick = function () { BIM.agregarAccion(fam, b.getAttribute('data-ladd'), repintar); }; });
  DR.$$('[data-ledit]', c).forEach(function (b) { b.onclick = function () { BIM.editarAccion(TOP.accion(b.getAttribute('data-ledit')), repintar); }; });
  DR.$$('[data-lmov]', c).forEach(function (b) {
    b.onclick = function () {
      var p = b.getAttribute('data-lmov').split('|'), mano = p[0], id = Number(p[1]), dir = Number(p[2]);
      var ids = BIM.lista(fam, mano).map(function (a) { return a.id; }), i = ids.indexOf(id), j = i + dir;
      if (i < 0 || j < 0 || j >= ids.length) return;
      ids[i] = ids[j]; ids[j] = id;
      b.classList.add('cargando');
      BIM.guardarLista(fam, mano, ids).then(repintar).catch(function (e) { b.classList.remove('cargando'); DR.toast(e.message, 'error'); });
    };
  });
  DR.$$('[data-lquita]', c).forEach(function (b) {
    b.onclick = function () {
      var p = b.getAttribute('data-lquita').split('|'), mano = p[0], id = Number(p[1]);
      var ids = BIM.lista(fam, mano).map(function (a) { return a.id; }).filter(function (x) { return x !== id; });
      b.classList.add('cargando');
      BIM.guardarLista(fam, mano, ids).then(function () { DR.toast('Quitada de la lista del día (lo ya medido se conserva).'); repintar(); })
        .catch(function (e) { b.classList.remove('cargando'); DR.toast(e.message, 'error'); });
    };
  });
  if (DR.$('#bimCopiarLista')) DR.$('#bimCopiarLista').onclick = function () {
    var b = this;
    b.classList.add('cargando');
    AT.rpc('rpc_poda_copiar_lista', { p_eval: EVAL.ev.id }).then(function (n) {
      return BIM.cargarLista().then(function () { DR.toast(n + ' acción(es) copiadas. Ajusta lo que este podador hace distinto.'); repintar(); });
    }).catch(function (e) { b.classList.remove('cargando'); DR.toast(e.message, 'error'); });
  };
  if (DR.$('#bimListaTomar')) DR.$('#bimListaTomar').onclick = function () {
    if (BIM.fam(st.herr) !== fam && !st.corriendo && !(st.muestra && st.muestra.tiempos.length)) { st.herr = BIM.herrDeFam(fam); st.ptr = {}; BIM.guardar(st); }
    BIM.seg = 'tomar'; repintar();
  };
};

/** Hoja para agregar una acción a la lista del día de una mano: del catálogo de esa mano o nueva. */
BIM.agregarAccion = function (fam, mano, listo) {
  if (!BIM.edita()) return;
  var enLista = {}, filtro = '';
  BIM.lista(fam, mano).forEach(function (a) { enLista[a.id] = true; });
  var cat = TOP.acciones.filter(function (a) { return a.activo && a.mano === mano && !enLista[a.id]; }).sort(function (a, b) {
    var pa = a.contexto === fam ? 0 : (a.contexto === 'GENERAL' ? 1 : 2), pb = b.contexto === fam ? 0 : (b.contexto === 'GENERAL' ? 1 : 2);
    return pa - pb || a.descripcion.localeCompare(b.descripcion, 'es');
  });
  var agregar = function (id, btn) {
    var ids = BIM.lista(fam, mano).map(function (a) { return a.id; }).concat([id]);
    if (btn) btn.classList.add('cargando');
    return BIM.guardarLista(fam, mano, ids).then(function () {
      UI.cerrarHoja();
      DR.toast('Agregada al final de la ' + BIM.manoTxt(mano).toLowerCase() + '.');
      if (listo) listo();
    }).catch(function (e) { if (btn) btn.classList.remove('cargando'); DR.toast(e.message, 'error'); });
  };
  var tipo = '';
  UI.abrirHoja('<h2>Agregar a la ' + DR.esc(BIM.manoTxt(mano).toLowerCase()) + '</h2><div class="sub">' + DR.esc(fam === 'TIJERA' ? 'Con tijera' : 'Con tijerón') +
      '. Entra al final de la lista; luego la mueves con las flechas en «Lista del día».</div>' +
    '<input type="search" id="accBuscar" class="bim-acc-buscar" placeholder="Buscar en las acciones registradas…" autocomplete="off">' +
    '<div class="bim-acc-cat" id="accCat"></div>' +
    '<div class="top-sub-tit">¿No está? Acción nueva</div>' +
    '<div class="form" id="frmAccion"><div class="campo ancho"><label>Qué hace la ' + DR.esc(BIM.manoTxt(mano).toLowerCase()) + '</label>' +
      '<textarea data-campo="descripcion" rows="2" maxlength="300" placeholder="Ej. Sujeta la rama seleccionada para mantenerla estable."></textarea></div>' +
      '<div class="campo ancho"><label>Tipo <em>obligatorio</em></label><div class="bim-tipos" id="accTipos">' + TOP.ORDEN_TIPOS.map(function (k) {
        return '<button type="button" class="bim-tipo" data-v="' + k + '" style="--c:' + TOP.TIPOS[k].c + '"><span class="bim-sim">' + TOP.TIPOS[k].s + '</span><small>' + DR.esc(TOP.TIPOS[k].t) + '</small></button>';
      }).join('') + '</div></div></div>' +
    '<div class="acciones"><button type="button" class="btn verde" id="accCrear">Crear y agregar</button>' +
      '<button type="button" class="btn sec" onclick="UI.cerrarHoja()">Cancelar</button></div>');
  var pintarCat = function () {
    var q = TOP.norm(filtro), l = cat.filter(function (a) { return !q || TOP.norm(a.descripcion).indexOf(q) > -1; });
    DR.$('#accCat').innerHTML = l.map(function (a) {
      return '<button type="button" class="bim-acc-op" data-addacc="' + a.id + '">' + BIM.sim(a.tipo) + '<span>' + DR.esc(a.descripcion) + '</span>' +
        (a.contexto !== 'GENERAL' ? '<small>' + DR.esc(TOP.CONTEXTOS[a.contexto] || '') + '</small>' : '') + '</button>';
    }).join('') || '<div class="vacio">' + (cat.length ? 'Nada coincide con la búsqueda.' : 'Ya están todas en la lista.') + '</div>';
    DR.$$('[data-addacc]').forEach(function (b) { b.onclick = function () { agregar(Number(b.getAttribute('data-addacc')), b); }; });
  };
  pintarCat();
  DR.$('#accBuscar').oninput = function () { filtro = this.value; pintarCat(); };
  DR.$$('#accTipos [data-v]').forEach(function (b) {
    b.onclick = function () { tipo = b.getAttribute('data-v'); DR.$$('#accTipos [data-v]').forEach(function (o) { o.classList.toggle('activo', o === b); }); };
  });
  DR.$('#accCrear').onclick = function () {
    var btn = this, desc = (UI.leerForm('frmAccion').descripcion || '').trim().replace(/\s+/g, ' ');
    if (desc.length < 3) { DR.toast('Describe lo que hace la mano.', 'error'); return; }
    if (!tipo) { DR.toast('Elige el tipo: operación, transporte, demora o sostener.', 'error'); return; }
    btn.classList.add('cargando');
    AT.rpc('rpc_poda_guardar_accion', { p: { mano: mano, descripcion: desc, tipo: tipo, contexto: fam } }).then(function (a) {
      TOP.ponerAccion(a);
      if (enLista[a.id]) { UI.cerrarHoja(); DR.toast('Esa acción ya está en la lista.', 'info'); return; }
      return agregar(a.id, null);
    }).catch(function (e) { btn.classList.remove('cargando'); DR.toast(e.message, 'error'); });
  };
};

/** Corregir el texto o el tipo de una acción del catálogo (lo ya medido conserva su copia). */
BIM.editarAccion = function (a, listo) {
  if (!a || !BIM.edita()) return;
  var tipo = a.tipo;
  UI.abrirHoja('<h2>Editar acción</h2><div class="sub">' + DR.esc(BIM.manoTxt(a.mano)) + '. Cambia el texto en el catálogo (para todos los auxiliares); lo ya medido conserva el texto de antes.</div>' +
    '<div class="form" id="frmEdAcc" style="margin-top:12px"><div class="campo ancho"><label>Qué hace la mano</label>' +
      '<textarea data-campo="descripcion" rows="2" maxlength="300">' + DR.esc(a.descripcion) + '</textarea></div>' +
      '<div class="campo ancho"><label>Tipo</label><div class="bim-tipos" id="edTipos">' + TOP.ORDEN_TIPOS.map(function (k) {
        return '<button type="button" class="bim-tipo' + (k === tipo ? ' activo' : '') + '" data-v="' + k + '" style="--c:' + TOP.TIPOS[k].c + '"><span class="bim-sim">' + TOP.TIPOS[k].s + '</span><small>' + DR.esc(TOP.TIPOS[k].t) + '</small></button>';
      }).join('') + '</div></div></div>' +
    '<div class="acciones"><button type="button" class="btn verde" id="edAccGuardar">Guardar</button><button type="button" class="btn sec" onclick="UI.cerrarHoja()">Cancelar</button></div>');
  DR.$$('#edTipos [data-v]').forEach(function (b) {
    b.onclick = function () { tipo = b.getAttribute('data-v'); DR.$$('#edTipos [data-v]').forEach(function (o) { o.classList.toggle('activo', o === b); }); };
  });
  DR.$('#edAccGuardar').onclick = function () {
    var btn = this, desc = (UI.leerForm('frmEdAcc').descripcion || '').trim().replace(/\s+/g, ' ');
    if (desc.length < 3) { DR.toast('Describe lo que hace la mano.', 'error'); return; }
    btn.classList.add('cargando');
    AT.rpc('rpc_poda_guardar_accion', { p: { id: a.id, mano: a.mano, descripcion: desc, tipo: tipo, contexto: a.contexto } }).then(function (r) {
      TOP.ponerAccion(r);
      UI.cerrarHoja();
      DR.toast('Acción guardada.');
      if (listo) listo();
    }).catch(function (e) { btn.classList.remove('cargando'); DR.toast(e.message, 'error'); });
  };
};
