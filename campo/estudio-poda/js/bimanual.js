/* ============================================================================
 * bimanual.js — PESTAÑA BIMANUAL DE LA EVALUACIÓN (objeto BIM)
 * Cuatro segmentos: Tomar | Avance | Lista del día | Resumen.
 * Desde 0083 los pasos van SEPARADOS POR MANO: cada evaluación (un podador en un día)
 * tiene su propia lista por herramienta (Tijera / Tijerón) y por mano, que arma el
 * auxiliar en el orden que ve (poda_bim_lista, catálogo poda_bim_acciones). Una mano
 * puede hacer una acción y la otra nada.
 * Tomar soporta dos modos de captura:
 *  · Por secuencia (flujo 1 → 2 → …): avanza en la lista de la mano y cierra al completar
 *    las manos (o con «Guardar lo medido»). Si se vuelve a medir un paso que ya tenía tiempo
 *    en la muestra abierta, cierra y guarda sola la anterior para no sobrescribir nada.
 *  · Por paso (repetir): se queda fijo en el paso elegido y cada FIN guarda ese tiempo al
 *    instante (sin rellenar vacíos ni ceros en los demás pasos).
 * Avance: muestra cuántos tiempos lleva cada paso de cada mano y herramienta en tiempo real
 * (servidor + cola sin señal + muestra en curso), con promedio y salto directo a medir.
 * ==========================================================================*/
var BIM = { sucio: false, seg: 'tomar', st: null, cont: null, famLista: null, herrAvance: null, _raf: 0, _wake: null, _quiereWake: false, _t0: null, _run: null, _ult: -1e9, _conf: false, _subiendo: null };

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
BIM.nTxt = function (n) { n = n || 0; return n + (n === 1 ? ' tiempo' : ' tiempos'); };
BIM.modoPaso = function () { return TOP.leer('bim.modo', 'secuencia') === 'paso'; };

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
  var segs = (edita ? [['tomar', 'Tomar']] : []).concat([['avance', 'Avance'], ['lista', 'Lista del día'], ['resumen', 'Resumen']]);
  if (!segs.some(function (s) { return s[0] === BIM.seg; })) BIM.seg = edita ? 'tomar' : 'avance';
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
  else if (BIM.seg === 'avance') BIM.pintarAvance(c);
  else if (BIM.seg === 'lista') BIM.pintarListaDia(c);
  else BIM.pintarResumen(c);
};

BIM.pintarResumen = function (c) {
  BIM.soltarWake();
  var n = BIM.pendientes();
  c.innerHTML = (n ? '<div class="aviso alerta" style="margin-bottom:12px">' + n + ' registro(s) aún no suben y no cuentan en este resumen (sí se ven en «Avance»).</div>' : '') + '<div id="bimRes"></div>';
  BIMRES.pintar(DR.$('#bimRes', c), { muestras: EVAL.d.bimMuestras || [], bimt: EVAL.d.bimTiempos || [], evals: [EVAL.ev],
    lista: EVAL.d.bimLista || [], edita: BIM.edita(), alCambiar: function () { BIM.pintar(BIM.cont); } });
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
      '<div class="bim-fila" style="margin-top:8px"><span class="bim-etq">Modo</span><div class="opciones bim-modos">' +
        '<button type="button" class="opcion" data-bimmodo="secuencia">Por secuencia</button>' +
        '<button type="button" class="opcion" data-bimmodo="paso">Por paso (repetir)</button>' +
      '</div></div>' +
      '<div class="bim-modo-nota" id="bimModoNota"></div>' +
      '<div id="bimConfirma"></div>' +
    '</section>' +
    '<section class="panel bim-actual" id="bimActual"></section>' +
    '<section class="panel"><div class="bim-lista-cab"><h2 id="bimListaTit"></h2><div class="bim-lista-acc">' +
      '<button type="button" class="btn mini sec" id="bimVerAvance">Conteos ›</button>' +
      '<button type="button" class="btn mini sec" id="bimAgregar">' + DR.ICONOS.mas + 'Actividad</button></div></div>' +
      '<div class="sub">Toca una acción para medirla. Al costado ves cuántos tiempos llevas en cada paso y su promedio.</div><div id="bimLista" class="bim-lista"></div></section>' +
    '<div class="bim-opc"><button type="button" class="opcion" id="bimEnc">Encadenar</button>' +
      '<button type="button" class="btn sec chico" id="bimCerrarM">Guardar lo medido</button>' +
      '<button type="button" class="btn sec chico" id="bimCorregir">Corregir tiempos</button>' +
      '<button type="button" class="btn sec chico btn-peligro" id="bimDescartar">Descartar último</button></div>' +
    '<div class="ayuda-campo bim-ayuda"><b>¿Cómo se guardan los tiempos?</b> Solo se guarda el paso cronometrado: los demás pasos <b>no se guardan vacíos ni en cero</b>, y el ciclo total suma el promedio de cada paso. ' +
      'Usa <b>Por paso (repetir)</b> si te enfocas en medir varias veces un mismo paso (cada FIN lo guarda solo), o <b>Por secuencia</b> si sigues toda la lista 1 → 2 → …</div>' +
    '<div class="bim-espacio"></div>' +
    '<div class="bim-barra" id="bimBarra"><button type="button" class="btn sec bim-lado" id="bimDeshacer">↶ Deshacer</button>' +
      '<button type="button" class="bim-main bim-ini" id="bimMain">INICIO</button>' +
      '<button type="button" class="btn sec bim-lado" id="bimSaltar">Saltar ›</button></div>';

  DR.$$('[data-herr]', c).forEach(function (b) { b.onclick = function () { BIM.cambiarHerr(b.getAttribute('data-herr')); }; });
  DR.$$('[data-mano]', c).forEach(function (b) {
    b.onclick = function () { BIM.elegirMano(b.getAttribute('data-mano')); };
  });
  DR.$$('[data-bimmodo]', c).forEach(function (b) {
    b.onclick = function () { BIM.cambiarModo(b.getAttribute('data-bimmodo')); };
  });
  DR.$('#bimTerminar').onclick = BIM.terminarToma;
  DR.$('#bimEnc').onclick = function () { TOP.escribir('bim.encadenar', !BIM.encadenar()); BIM.pintarCab(); };
  DR.$('#bimDescartar').onclick = BIM.descartarUltima;
  DR.$('#bimCerrarM').onclick = BIM.cerrarAMano;
  DR.$('#bimVerAvance').onclick = function () {
    if (BIM._conf) return;
    BIM.herrAvance = st.herr; BIM.seg = 'avance'; BIM.pintar(BIM.cont);
  };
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
  DR.$('#bimSaltar').onclick = function () { if (BIM.modoPaso()) BIM.siguientePaso(); else BIM.saltar(); };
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
  var porPaso = BIM.modoPaso(), s = BIM.stats(st), fam = BIM.fam(st.herr);
  var totTiempos = Object.keys(s).reduce(function (ac, id) { return ac + (s[id].n || 0); }, 0);
  var hechas = BIM.enToma(st.sesion, st.muestra && st.muestra.id).length;
  el.textContent = porPaso ? ('Toma ' + st.sesion + ' · Por paso') : ('Toma ' + st.sesion + ' · Muestra ' + (hechas + 1));
  var total = BIM.todas().filter(function (m) { return !m.descartada; }).length;
  DR.$('#bimTomaSub').textContent = BIM.nTxt(totTiempos) + ' con ' + TOP.herrTxt(st.herr) + ' · ' + total + ' registro(s) en la evaluación' +
    (!porPaso && st.muestra && st.muestra.tiempos.length ? ' · muestra en curso (' + st.muestra.tiempos.length + ')' : '');
  DR.$$('[data-mano]').forEach(function (b) { b.classList.toggle('activa', b.getAttribute('data-mano') === st.mano); });
  BIM.MANOS.forEach(function (m) {
    var sp = DR.$('[data-manoav="' + m[0] + '"]');
    if (!sp) return;
    var l = BIM.lista(fam, m[0]);
    if (!l.length) { sp.textContent = 'sin lista'; return; }
    if (porPaso) {
      var nMano = l.reduce(function (ac, a) { return ac + ((s[a.id] && s[a.id].n) || 0); }, 0);
      sp.textContent = l.length + 'p · ' + nMano + 't';
    } else {
      var h = BIM.hechas(st, m[0]), n = l.filter(function (a) { return h[a.id]; }).length;
      sp.textContent = n + '/' + l.length + ((st.muestra && st.muestra.hecho && st.muestra.hecho[m[0]]) ? ' ✓' : '');
    }
  });
  DR.$$('[data-bimmodo]').forEach(function (b) {
    var activo = (b.getAttribute('data-bimmodo') === 'paso') === porPaso;
    b.classList.toggle('activa', activo);
  });
  var notaModo = DR.$('#bimModoNota');
  if (notaModo) {
    notaModo.textContent = porPaso ? 'Fijo en el paso elegido: cada FIN guarda ese tiempo al instante (sin vacíos en los demás pasos).' :
      'Avanza paso a paso en la lista; guarda al completar las manos o con «Guardar lo medido».';
  }
  var btnCerrar = DR.$('#bimCerrarM');
  if (btnCerrar) btnCerrar.classList.toggle('oculto', porPaso && !(st.muestra && st.muestra.tiempos.length));
  var btnSaltar = DR.$('#bimSaltar');
  if (btnSaltar) btnSaltar.textContent = porPaso ? 'Sig. paso ›' : 'Saltar ›';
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
  var est = BIM.stats(st)[q.id], nT = est ? est.n : 0;
  var ult = st.ultimo ? TOP.accion(st.ultimo.accion_id) : null;
  el.classList.toggle('corriendo', !!c);
  el.innerHTML = '<div class="bim-actual-cab"><span class="bim-n">' + DR.esc(BIM.manoTxt(mano)) + ' · ' + (i < 0 ? 'fuera de la lista' : 'paso ' + (i + 1) + ' de ' + l.length) + '</span>' +
    '<div class="bim-actual-pills"><span class="pill ' + (nT >= 5 ? 'verde' : (nT ? 'azul' : 'naranja')) + '">Llevas ' + BIM.nTxt(nT) + (nT ? ' · prom. ' + TOP.ms(est.prom) : '') + '</span>' +
    (c ? '<span class="pill ' + (c.interrumpido ? 'naranja' : 'verde') + '">' + (c.interrumpido ? 'Recuperado' : 'Midiendo') + '</span>' : '') + '</div></div>' +
    '<div class="bim-accion-actual">' + BIM.sim(q.tipo, 'grande') + '<p>' + DR.esc(q.descripcion) + '</p></div>' +
    '<div class="bim-crono" id="bimCrono">' + TOP.crono(c ? BIM.transcurrido(st) : 0) + '</div>' +
    '<div class="bim-ultimo">' + (st.ultimo ? 'Último: ' + DR.esc(BIM.manoCorta(st.ultimo.mano)) + ' · «' + DR.esc(DR.recortar(ult ? ult.descripcion : '', 40)) + '» · <b>' + TOP.ms(st.ultimo.ms) + '</b>' :
      (BIM.modoPaso() ? 'Modo por paso: toca INICIO y FIN para guardar este paso.' : 'Toca INICIO cuando empiece la acción.')) + '</div>';
};

/** Estadística en vivo de cada acción con una herramienta exacta (servidor + cola + muestra en curso). */
BIM.statsPorHerr = function (herr) {
  var r = {};
  if (!EVAL.ev || !herr) return r;
  var poner = function (aid, ms, curso) {
    if (!aid || typeof ms !== 'number' || !isFinite(ms)) return;
    var x = r[aid];
    if (!x) x = r[aid] = { n: 0, suma: 0, prom: 0, min: ms, max: ms, ult: ms, enCurso: false };
    x.n++; x.suma += ms; x.prom = x.suma / x.n;
    if (ms < x.min) x.min = ms;
    if (ms > x.max) x.max = ms;
    x.ult = ms;
    if (curso) x.enCurso = true;
  };
  var cola = BIM.cola(EVAL.ev.id), enCola = {};
  cola.forEach(function (m) { enCola[m.id] = true; });
  var enCurso = BIM.st && BIM.st.ev === EVAL.ev.id ? BIM.st.muestra : null, idCurso = enCurso ? enCurso.id : null;
  var ms = {}, porMuestra = {};
  ((EVAL.d && EVAL.d.bimMuestras) || []).forEach(function (m) {
    if (!enCola[m.id] && m.id !== idCurso && !m.descartada && m.herramienta === herr) ms[m.id] = m;
  });
  ((EVAL.d && EVAL.d.bimTiempos) || []).forEach(function (t) {
    if (!ms[t.muestra_id] || !t.accion_id) return;
    var k = t.muestra_id + '|' + t.accion_id + '|' + t.mano;
    porMuestra[k] = t;
  });
  Object.keys(porMuestra).map(function (k) { return porMuestra[k]; })
    .sort(function (a, b) { return ((ms[a.muestra_id].numero || 0) - (ms[b.muestra_id].numero || 0)) || ((a.id || 0) - (b.id || 0)); })
    .forEach(function (t) { poner(t.accion_id, t.ms, false); });
  var deMuestra = function (m, curso) {
    var ult = {}, orden = [];
    (m.tiempos || []).forEach(function (t) {
      if (!t.accion_id) return;
      var kk = t.accion_id + '|' + t.mano;
      if (!ult[kk]) orden.push(kk);
      ult[kk] = t;
    });
    orden.forEach(function (kk) { poner(ult[kk].accion_id, ult[kk].ms, curso); });
  };
  cola.filter(function (m) { return m.id !== idCurso && m.herramienta === herr && m._descartar !== true; }).forEach(function (m) { deMuestra(m, false); });
  if (enCurso && enCurso.herramienta === herr) deMuestra(enCurso, true);
  return r;
};

/** Estadística sumando todas las herramientas de una familia (TIJERA o TIJERON), para «Lista del día». */
BIM.statsPorFam = function (fam) {
  var hs = {}, r = {};
  ((EVAL.ev && EVAL.ev.herramientas) || []).forEach(function (k) { if (BIM.fam(k) === fam) hs[k] = true; });
  BIM.todas().forEach(function (m) { if (m.herramienta && BIM.fam(m.herramienta) === fam) hs[m.herramienta] = true; });
  Object.keys(hs).forEach(function (hk) {
    var s = BIM.statsPorHerr(hk);
    Object.keys(s).forEach(function (aid) {
      var o = s[aid], x = r[aid];
      if (!x) r[aid] = { n: o.n, suma: o.suma, prom: o.prom, min: o.min, max: o.max, ult: o.ult };
      else { x.n += o.n; x.suma += o.suma; x.prom = x.suma / x.n; x.min = Math.min(x.min, o.min); x.max = Math.max(x.max, o.max); x.ult = o.ult; }
    });
  });
  return r;
};

BIM.stats = function (st) {
  return BIM.statsPorHerr(((st || BIM.st) || {}).herr);
};

BIM.pintarLista = function () {
  var st = BIM.st, el = DR.$('#bimLista');
  if (!el) return;
  var fam = BIM.fam(st.herr), l = BIM.lista(fam, st.mano), s = BIM.stats(st), act = BIM.actual(st, st.mano);
  var corre = st.corriendo && st.corriendo.mano === st.mano ? st.corriendo.accion_id : null;
  var h = BIM.modoPaso() ? {} : BIM.hechas(st, st.mano);
  DR.$('#bimListaTit').textContent = BIM.manoTxt(st.mano) + ' · ' + TOP.herrTxt(st.herr);
  el.innerHTML = l.map(function (a, i) {
    var x = s[a.id];
    var clsPill = x ? (x.n >= 5 ? 'ok' : 'con') : 'cero';
    return '<button type="button" class="bim-paso' + (act && act.id === a.id ? ' actual' : '') + (corre === a.id ? ' corriendo' : '') + (h[a.id] ? ' hecho' : '') + '" data-accion="' + a.id + '">' +
      '<span class="bim-paso-n">' + (h[a.id] ? '✓' : i + 1) + '</span><span class="bim-paso-txt"><span>' + BIM.sim(a.tipo) + '<em>' + DR.esc(a.descripcion) + '</em></span></span>' +
      '<span class="bim-paso-dato"><span class="bim-n-pill ' + clsPill + '">' + BIM.nTxt(x ? x.n : 0) + '</span>' +
      (x ? '<small>Prom. ' + TOP.ms(x.prom) + (x.n > 1 ? ' · últ. ' + TOP.ms(x.ult) : '') + '</small>' : '<small>pendiente</small>') + '</span></button>';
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

BIM.cambiarModo = function (modo) {
  var st = BIM.st, aPaso = modo === 'paso';
  if (BIM._conf || aPaso === BIM.modoPaso()) return;
  if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) antes de cambiar el modo.', 'info'); return; }
  var previa = null;
  if (aPaso && st.muestra && st.muestra.tiempos.length) {
    previa = BIM.cerrarMuestra(st, 'Guardada al pasar a modo por paso');
    BIM.guardar(st);
  }
  TOP.escribir('bim.modo', aPaso ? 'paso' : 'secuencia');
  BIM.refrescar();
  if (previa) {
    DR.toast('Muestra ' + previa.numero + ' guardada. Modo por paso activo.');
    BIM.subirPendientes(true).then(function () { BIM.pintarCab(); BIM.pintarActual(); BIM.pintarLista(); });
  } else {
    DR.toast(aPaso ? 'Modo por paso: cada FIN guarda ese paso y se queda en él.' : 'Modo por secuencia: avanza paso a paso en la lista.', 'info');
  }
};

BIM.iniciar = function (st, t) {
  var a = BIM.actual(st, st.mano);
  if (!a) { DR.toast('La ' + BIM.manoTxt(st.mano).toLowerCase() + ' no tiene acciones: agrégalas con «+ Actividad».', 'error'); return false; }
  // Si este mismo paso ya tenía un tiempo en la muestra abierta, se cierra y guarda la anterior para no sobrescribirlo nunca.
  if (st.muestra && (st.muestra.tiempos || []).some(function (x) { return x.accion_id === a.id && x.mano === st.mano; })) {
    BIM.cerrarMuestra(st, BIM.modoPaso() ? 'Por paso' : 'Paso repetido');
    BIM.subirPendientes(true);
  }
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
    if (r.porPaso) {
      var estP = BIM.stats(st)[r.accion.id], nP = estP ? estP.n : 1;
      DR.toast('Paso guardado (' + TOP.ms(ms) + ') · llevas ' + BIM.nTxt(nP) + '.');
    } else DR.toast('Muestra ' + r.cerrada.numero + ' guardada. Sigue la siguiente.');
    BIM.subirPendientes(true).then(function () { BIM.pintarCab(); BIM.pintarActual(); BIM.pintarLista(); });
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

/** Guarda el tiempo de la acción corriendo y avanza esa mano (o guarda al instante si está en modo Por paso). */
BIM.registrar = function (st, ms) {
  var c = st.corriendo, a = TOP.accion(c.accion_id) || { id: c.accion_id, tipo: 'O', descripcion: '' };
  if (!st.muestra) st.muestra = BIM.nuevaMuestra(st);
  var l = BIM.lista(BIM.fam(st.herr), c.mano), i = BIM.indice(l, a.id);
  st.k = (st.k || 0) + 1;
  st.muestra.tiempos.push({ accion_id: a.id, mano: c.mano, ms: ms, tipo: a.tipo, descripcion: a.descripcion, orden: i < 0 ? null : i + 1, interrumpido: !!c.interrumpido, k: st.k });
  st.ultimo = { accion_id: a.id, ms: ms, mano: c.mano };
  st.ultCerrada = null;
  st.corriendo = null; BIM._t0 = null; BIM._run = null;
  if (BIM.modoPaso()) {
    st.ptr[c.mano] = a.id;
    return { cerrada: BIM.cerrarMuestra(st, 'Por paso'), cambioMano: false, termino: null, accion: a, porPaso: true };
  }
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

/** En modo Por paso: pasa al siguiente paso de la lista sin cerrar nada ni medir (y si termina la mano, ofrece la otra). */
BIM.siguientePaso = function () {
  var st = BIM.st;
  if (BIM._conf) return;
  if (st.corriendo) { DR.toast('Toca FIN (o Deshacer) antes de cambiar de paso.', 'info'); return; }
  var fam = BIM.fam(st.herr), l = BIM.lista(fam, st.mano), a = BIM.actual(st, st.mano);
  if (!a || !l.length) return;
  var i = BIM.indice(l, a.id);
  if (i >= 0 && i < l.length - 1) {
    st.ptr[st.mano] = l[i + 1].id;
  } else {
    var otra = BIM.otra(st.mano), lo = BIM.lista(fam, otra);
    if (lo.length) { st.mano = otra; st.ptr[otra] = lo[0].id; }
    else st.ptr[st.mano] = l[0].id;
  }
  DR.vibrar(10);
  BIM.guardar(st);
  BIM.refrescar();
  var sig = BIM.actual(st, st.mano), est = sig ? BIM.stats(st)[sig.id] : null;
  if (sig) DR.toast(BIM.manoCorta(st.mano) + ' · Paso ' + (BIM.indice(BIM.lista(fam, st.mano), sig.id) + 1) + ' (' + BIM.nTxt(est ? est.n : 0) + ').', 'info');
};

/** Deshacer: cancela la acción en curso; si no, quita el último tiempo (aunque la muestra se haya cerrado o subido). */
BIM.deshacer = function () {
  var st = BIM.st;
  if (BIM._conf) return;
  if (st.corriendo) { BIM.cancelarPaso(st); DR.toast('Acción cancelada: no se guardó.', 'info'); return; }
  var idReabierta = null;
  if (!(st.muestra && st.muestra.tiempos.length)) {
    var m = st.ultCerrada;
    if (!m || m.herramienta !== st.herr || (m.tiempos || []).some(function (t) { return !t.accion_id; })) {
      DR.toast('Nada que deshacer. Si un registro anterior estuvo mal, usa «Descartar último» o «Corregir tiempos».', 'info'); return;
    }
    idReabierta = m.id;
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
  // Si el registro quedó sin ningún tiempo (p. ej. en modo Por paso), se limpia y si ya había subido al servidor se descarta.
  if (!st.muestra.tiempos.length) {
    var idBorrar = idReabierta || st.muestra.id;
    st.muestra = null;
    BIM.guardar(st);
    var yaSubida = ((EVAL.d && EVAL.d.bimMuestras) || []).some(function (x) { return x.id === idBorrar && !x.descartada; });
    if (yaSubida) {
      BIM.descartar(idBorrar, true, function () { BIM.refrescar(); });
      return;
    }
    // Si justo se estaba subiendo, al terminar la subida se descarta en el servidor (no queda guardado lo deshecho).
    if (BIM._subiendo) {
      BIM._subiendo.then(function () {
        var subio = ((EVAL.d && EVAL.d.bimMuestras) || []).some(function (x) { return x.id === idBorrar && !x.descartada; });
        if (subio) BIM.descartar(idBorrar, true, function () { BIM.refrescar(); });
      });
    }
  } else {
    BIM.guardar(st);
  }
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

/* ------------------------------------------------ Avance (conteo de tiempos por paso) */
BIM.herramientasAvance = function () {
  var hs = [], vistos = {};
  var poner = function (k) { if (k && !vistos[k]) { vistos[k] = true; hs.push(k); } };
  ((EVAL.ev && EVAL.ev.herramientas) || []).forEach(poner);
  BIM.todas().forEach(function (m) { if (!m.descartada) poner(m.herramienta); });
  if (!hs.length) poner(BIM.st ? BIM.st.herr : 'TIJERA');
  return hs;
};

BIM.pintarAvance = function (c) {
  BIM.soltarWake();
  var st = BIM.st, edita = BIM.edita(), hs = BIM.herramientasAvance();
  if (!BIM.herrAvance || hs.indexOf(BIM.herrAvance) < 0) BIM.herrAvance = (st && hs.indexOf(st.herr) > -1) ? st.herr : hs[0];
  var herr = BIM.herrAvance, fam = BIM.fam(herr), s = BIM.statsPorHerr(herr);
  var lI = BIM.lista(fam, 'I'), lD = BIM.lista(fam, 'D'), todos = lI.concat(lD);
  var enLista = {};
  todos.forEach(function (a) { enLista[a.id] = true; });
  var fueraIds = Object.keys(s).filter(function (id) { return !enLista[id]; });
  var totTiempos = Object.keys(s).reduce(function (ac, id) { return ac + (s[id].n || 0); }, 0);
  var conTiempo = todos.filter(function (a) { return s[a.id] && s[a.id].n > 0; }).length;
  var ns = todos.map(function (a) { return (s[a.id] && s[a.id].n) || 0; });
  var minN = ns.length ? Math.min.apply(null, ns) : 0, maxN = ns.length ? Math.max.apply(null, ns) : 0;
  var topeBarra = Math.max(maxN, 5), pend = BIM.pendientes();

  var cabHerr = hs.length > 1 ? '<div class="bim-herrs" style="margin-top:10px">' + hs.map(function (k) {
    var sk = BIM.statsPorHerr(k), nk = Object.keys(sk).reduce(function (ac, id) { return ac + (sk[id].n || 0); }, 0);
    return '<button type="button" class="bim-herr' + (k === herr ? ' activo' : '') + '" data-avherr="' + DR.esc(k) + '">' + TOP.icoHerr(k) +
      '<b>' + DR.esc(TOP.herrTxt(k)) + '</b><small>' + BIM.nTxt(nk) + '</small></button>';
  }).join('') + '</div>' : '<div class="bim-herr-uno" style="margin-top:8px">' + TOP.icoHerr(herr) + '<b>' + DR.esc(TOP.herrTxt(herr)) + '</b></div>';

  if (!todos.length && !fueraIds.length) {
    c.innerHTML = '<section class="panel entra"><h2>Avance por paso</h2>' + cabHerr +
      '<div class="vacio">Aún no hay pasos en la Lista del día para ' + DR.esc(TOP.herrTxt(herr)) + '.</div>' +
      (edita ? '<div class="acciones"><button type="button" class="btn verde" id="avIrLista">Armar lista del día</button></div>' : '') + '</section>';
    DR.entrarPaneles('#' + (c.id || 'bimCuerpo'));
    DR.$$('[data-avherr]', c).forEach(function (b) { b.onclick = function () { BIM.herrAvance = b.getAttribute('data-avherr'); BIM.pintarAvance(c); }; });
    if (DR.$('#avIrLista')) DR.$('#avIrLista').onclick = function () { BIM.famLista = fam; BIM.seg = 'lista'; BIM.pintar(BIM.cont); };
    return;
  }

  var pintarCol = function (mano) {
    var l = mano === 'I' ? lI : lD;
    var nMano = l.reduce(function (ac, a) { return ac + ((s[a.id] && s[a.id].n) || 0); }, 0);
    return '<div class="bim-dia-col"><div class="bim-dia-tit">' + DR.esc(BIM.manoTxt(mano)) + ' <small>' + l.length + ' pasos · ' + BIM.nTxt(nMano) + '</small></div>' +
      (l.length ? l.map(function (a, i) {
        var x = s[a.id], n = x ? x.n : 0, pct = Math.min(100, Math.round(n / topeBarra * 100));
        var cls = n >= 5 ? 'ok' : (n > 0 ? 'con' : 'cero');
        return '<div class="bim-av-item ' + cls + '"' + (edita ? ' data-avmedir="' + mano + '|' + a.id + '" role="button" tabindex="0"' : '') + '>' +
          '<div class="bim-av-top"><span class="bim-paso-n' + (n ? ' ok' : '') + '">' + (i + 1) + '</span>' +
          '<div class="bim-av-desc">' + BIM.sim(a.tipo) + '<span>' + DR.esc(a.descripcion) + '</span></div>' +
          '<span class="bim-n-pill ' + cls + '">' + BIM.nTxt(n) + '</span></div>' +
          '<div class="bim-av-pista"><span style="width:' + pct + '%"></span></div>' +
          '<div class="bim-av-meta">' + (x ? '<span>Prom. <b>' + TOP.ms(x.prom) + '</b> · últ. ' + TOP.ms(x.ult) +
            (n > 1 ? ' · ' + TOP.ms(x.min) + '–' + TOP.ms(x.max) : '') + '</span>' : '<span>Sin tiempos registrados aún</span>') +
            (edita ? '<em class="bim-av-ir">Medir ›</em>' : '') + '</div></div>';
      }).join('') : '<div class="vacio">Sin pasos configurados en esta mano.</div>') + '</div>';
  };

  var htmlFuera = '';
  if (fueraIds.length) {
    htmlFuera = '<div class="top-sub-tit" style="margin-top:14px">Acciones medidas fuera de la lista actual</div><div class="bim-lista">' +
      fueraIds.map(function (id) {
        var acc = TOP.accion(Number(id)) || { id: Number(id), mano: 'D', tipo: 'O', descripcion: 'Acción ' + id }, x = s[id];
        return '<div class="bim-av-item con"><div class="bim-av-top"><span class="pill gris">' + BIM.manoCorta(acc.mano) + '</span>' +
          '<div class="bim-av-desc">' + BIM.sim(acc.tipo) + '<span>' + DR.esc(acc.descripcion) + '</span></div>' +
          '<span class="bim-n-pill con">' + BIM.nTxt(x.n) + '</span></div>' +
          '<div class="bim-av-meta"><span>Prom. <b>' + TOP.ms(x.prom) + '</b> · últ. ' + TOP.ms(x.ult) + '</span></div></div>';
      }).join('') + '</div>';
  }

  var faltan = todos.length - conTiempo;
  c.innerHTML = '<section class="panel entra"><h2>¿Cuántos tiempos llevo por paso?</h2>' +
    '<div class="sub">Conteo en tiempo real de ' + DR.esc(EVAL.ev.podador || 'este podador') + ' (incluye lo ya subido' +
      (pend ? ' y ' + pend + ' pendiente(s) de señal' : '') + ').' + (edita ? ' Toca cualquier paso para ir directo a cronometrarlo.' : '') + '</div>' +
    cabHerr +
    '<div class="kpis" style="margin-top:10px">' +
      UI.kpi('Tiempos tomados', totTiempos, 'con ' + TOP.herrTxt(herr), '#76B729') +
      UI.kpi('Pasos medidos', conTiempo + ' / ' + todos.length, faltan ? faltan + (faltan === 1 ? ' paso en 0 tiempos' : ' pasos en 0 tiempos') : 'todos tienen tiempos', '#0097CE') +
      UI.kpi('Rango por paso', todos.length ? (minN === maxN ? String(minN) : minN + ' – ' + maxN) : '—', 'mín. y máx. de tiempos', '#EF7C3B') +
    '</div>' +
    '<div class="bim-dia">' + pintarCol('I') + pintarCol('D') + '</div>' +
    htmlFuera +
    '</section>';
  DR.entrarPaneles('#' + (c.id || 'bimCuerpo'));

  DR.$$('[data-avherr]', c).forEach(function (b) { b.onclick = function () { BIM.herrAvance = b.getAttribute('data-avherr'); BIM.pintarAvance(c); }; });
  if (edita) {
    DR.$$('[data-avmedir]', c).forEach(function (el) {
      el.onclick = function () {
        if (st.corriendo) { DR.toast('Hay un cronómetro corriendo en Tomar: termínalo primero.', 'info'); BIM.seg = 'tomar'; BIM.pintar(BIM.cont); return; }
        var p = el.getAttribute('data-avmedir').split('|'), mano = p[0], id = Number(p[1]);
        if (st.herr !== herr) {
          if (st.muestra && st.muestra.tiempos.length) { BIM.cerrarMuestra(st, 'Cambio de herramienta'); BIM.subirPendientes(true); }
          st.muestra = null; st.herr = herr; st.ptr = {};
        }
        st.mano = mano;
        st.ptr[mano] = id;
        BIM.guardar(st);
        BIM.seg = 'tomar';
        BIM.pintar(BIM.cont);
      };
    });
  }
};

/* ------------------------------------------------ Lista del día */
BIM.pintarListaDia = function (c) {
  BIM.soltarWake();
  var fams = BIM.familias(), edita = BIM.edita(), st = BIM.st;
  if (fams.indexOf(BIM.famLista) < 0) BIM.famLista = BIM.fam(st.herr);
  if (fams.indexOf(BIM.famLista) < 0) BIM.famLista = fams[0];
  var fam = BIM.famLista, vacia = !BIM.filasLista().length, sFam = BIM.statsPorFam(fam);
  var medida = st.muestra && st.muestra.tiempos.length && BIM.fam(st.herr) === fam;
  var col = function (mano) {
    var l = BIM.lista(fam, mano);
    return '<div class="bim-dia-col"><div class="bim-dia-tit">' + DR.esc(BIM.manoTxt(mano)) + ' <small>' + l.length + '</small></div>' +
      (l.map(function (a, i) {
        var nA = (sFam[a.id] && sFam[a.id].n) || 0;
        return '<div class="bim-ped"><span class="bim-paso-n">' + (i + 1) + '</span><div class="bim-ped-txt"><div>' + BIM.sim(a.tipo) + '<span>' + DR.esc(a.descripcion) + '</span></div>' +
          '<small>' + (nA ? BIM.nTxt(nA) + ' registrados · prom. ' + TOP.ms(sFam[a.id].prom) : '0 tiempos aún') + '</small></div>' +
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
