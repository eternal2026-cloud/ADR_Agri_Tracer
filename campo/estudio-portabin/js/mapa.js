/* ============================================================================
 * mapa.js — MEDIR TRAMO (objeto MEDIR) · ruta #medir/<recorridoId>/<tramo>
 * Leaflet local (vendor/leaflet) con la foto satelital de Esri (igual que ciclos/js/mapa.js);
 * sin señal se ven al menos los polígonos de uva (geojson guardado en el celular).
 * Tres formas de medir los metros del tramo:
 *   GPS   · camina el recorrido; se descartan lecturas con precisión > 15 m y avances < 2 m.
 *           Empezar / Pausar / Seguir / Terminar. Pantalla despierta con Wake Lock.
 *   REGLA · toca el mapa para poner puntos (como la regla de Google Earth); se arrastran,
 *           Deshacer quita el último, Borrar todo.
 *   A MANO· escribe los metros.
 * El avance se guarda en el celular (integra.portabin.medir): si la página se recarga a mitad
 * de la caminata, se retoma. Guardar → m_<tramo>, ruta.<tramo>, metodo.<tramo> vía la cola.
 * navigator.geolocation se lee en cada llamada (se puede simular en pruebas).
 * ==========================================================================*/
var MEDIR = { mapa: null, capa: null, linea: null, ref: null, marcas: [], yo: null, yoPrec: null, watch: null, wake: null, st: null, rec: null, reg: null, ultPos: null, errTiles: 0 };

MEDIR.CLAVE = 'medir';
MEDIR.PREC_MAX = 15;   // m: lecturas menos precisas no suman
MEDIR.PASO_MIN = 2;    // m: avances menores se ignoran (ruido del GPS parado)
MEDIR.KMH_AVISO = 85;
MEDIR.MODOS = [['GPS', 'Caminando con GPS'], ['REGLA', 'Regla en el mapa'], ['MANUAL', 'A mano']];

/* ------------------------------------------------ cálculo */
MEDIR.metros = function (pts) {
  if (!pts || pts.length < 2) return 0;
  var m = window.PBC && PBC.distancia ? PBC.distancia(pts) : MEDIR.haversine(pts);
  return Math.round(m * 10) / 10;
};
/** Solo por si calculo.js no cargó (el cálculo oficial es PBC.distancia). */
MEDIR.haversine = function (pts) {
  var R = 6371008.8, rad = Math.PI / 180, s = 0;
  for (var i = 1; i < pts.length; i++) {
    var a = pts[i - 1], b = pts[i], dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    s += 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  return s;
};
/**
 * ¿Suma esta lectura del GPS? Devuelve { ok, motivo, d }. Lógica pura (se prueba sin mapa).
 * pos: { coords: { latitude, longitude, accuracy } }.
 */
MEDIR.filtrar = function (pts, pos) {
  var c = pos && pos.coords;
  if (!c || !isFinite(c.latitude) || !isFinite(c.longitude)) return { ok: false, motivo: 'sin-dato' };
  if (!(c.accuracy <= MEDIR.PREC_MAX)) return { ok: false, motivo: 'precision', prec: c.accuracy };
  var p = [c.latitude, c.longitude];
  if (pts.length) {
    var d = MEDIR.metros([pts[pts.length - 1], p]);
    if (d < MEDIR.PASO_MIN) return { ok: false, motivo: 'quieto', d: d };
    return { ok: true, p: p, d: d };
  }
  return { ok: true, p: p, d: 0 };
};
MEDIR.redondear = function (p) { return [Math.round(p[0] * 1e7) / 1e7, Math.round(p[1] * 1e7) / 1e7]; };

/* ------------------------------------------------ estado (borrador en el celular) */
MEDIR.guardarBorrador = function () { if (MEDIR.st) PB.escribir(MEDIR.CLAVE, MEDIR.st); };
MEDIR.borrarBorrador = function () { PB.escribir(MEDIR.CLAVE, null); };
/** ¿Está en pantalla una caminata con GPS sin guardar? */
MEDIR.ocupado = function () { var s = MEDIR.st; return !!(s && s.modo === 'GPS' && (s.gps === 'grabando' || s.gps === 'pausa')); };

/* ------------------------------------------------ pantalla */
MEDIR.pintar = function (cont, recId, tramo, opc) {
  MEDIR.cerrar();
  // opc.embebido: dentro de la pestaña «Medición» del cronómetro (opc.stub si el recorrido aún no se guardó).
  var emb = MEDIR.emb = opc && opc.embebido ? opc : null;
  var rec = PB.recorrido(recId) || (emb && emb.stub) || null;
  if (!rec || PB.tramos().indexOf(tramo) < 0) {
    cont.innerHTML = '<div class="vista angosta"><div class="panel"><div class="vacio">Este tramo ya no está en el celular.</div>' +
      '<div class="acciones"><a class="btn sec" href="#registrar">Volver a la lista</a></div></div></div>';
    return;
  }
  var g = PB.registro(rec.registro_id), edita = PB.puedeEditar(g);
  MEDIR.rec = rec; MEDIR.reg = g;
  var previa = (rec.ruta && rec.ruta[tramo]) || [], metodo = (rec.metodo && rec.metodo[tramo]) || null;
  var b = PB.leer(MEDIR.CLAVE, null);
  if (b && b.recId === recId && b.tramo === tramo) {
    MEDIR.st = b;
    if (b.gps === 'grabando') { b.gps = 'pausa'; DR.toast('Quedó en pausa una caminata sin guardar. Toca «Seguir» para continuar.', 'info'); }
  } else {
    MEDIR.st = { recId: recId, tramo: tramo, modo: metodo || 'GPS', puntos: previa.slice(), gps: previa.length ? 'fin' : 'listo',
      manual: rec['m_' + tramo] ? String(rec['m_' + tramo]) : '' };
  }
  var tr = window.PBC && PBC.tramo ? PBC.tramo(rec, tramo) : { s: rec['s_' + tramo] };
  MEDIR.seg = tr && tr.s;

  cont.innerHTML = (emb ? '<div class="pb-medir pb-medir-emb">' +
      '<div class="pb-med-cab"><b>Medir ' + DR.esc(PB.tramoTxt(tramo).toLowerCase()) + '</b><span>Tiempo del tramo: <b>' +
      (MEDIR.seg === null || MEDIR.seg === undefined ? 'aún sin tiempo' : PB.mmss(MEDIR.seg)) + '</b></span></div>'
    : '<div class="vista angosta pb-medir">' +
    '<a class="pb-volver" href="#registro/' + DR.esc(rec.registro_id) + '">' + DR.ICONOS.atras + 'Volver al registro</a>' +
    '<div class="pb-crono-cab"><div><small>Recorrido ' + rec.numero + (g && g.codigo ? ' · ' + DR.esc(g.codigo) : '') + '</small>' +
      '<b>Medir ' + DR.esc(PB.tramoTxt(tramo).toLowerCase()) + '</b></div><span>' + DR.esc(g ? [g.fundo, g.lote].filter(Boolean).join(' · ') : '') +
      '<br>Tiempo del tramo: <b>' + PB.mmss(MEDIR.seg) + '</b></span></div>') +
    (edita ? '<div class="opciones pb-modos" id="mdModos">' + MEDIR.MODOS.map(function (m) {
      return '<button type="button" class="opcion" data-modo="' + m[0] + '">' + m[1] + '</button>';
    }).join('') + '</div>' : '') +
    '<div class="pb-medida"><div><small>Metros del tramo</small><b id="mdMetros">0</b></div><div><small>Velocidad</small><b id="mdKmh">—</b></div></div>' +
    '<div class="pb-gps-estado" id="mdGps"></div>' +
    '<section class="panel pb-mapa-panel"><div class="pb-mapa" id="mdMapa"></div><div class="pb-mapa-aviso" id="mdAvisoMapa"></div></section>' +
    '<div id="mdControles"></div>' +
    (edita ? '<div class="pb-medir-fin">' + (emb ? '' : '<a class="btn sec" href="#registro/' + DR.esc(rec.registro_id) + '">Cancelar</a>') +
      '<button type="button" class="btn verde grande" id="mdGuardar">Guardar metros</button></div>' : '') +
    '</div>';

  if (edita) {
    DR.$$('[data-modo]').forEach(function (bt) { bt.onclick = function () { MEDIR.cambiarModo(bt.getAttribute('data-modo')); }; });
    DR.$('#mdGuardar').onclick = MEDIR.guardar;
  }
  MEDIR.edita = edita;
  MEDIR.crearMapa(g, previa);
  MEDIR.vigilarGps();
  MEDIR.cambiarModo(MEDIR.st.modo, true);
};

MEDIR.cambiarModo = function (modo, inicial) {
  var st = MEDIR.st;
  if (!st) return;
  if (!inicial && st.modo === 'GPS' && st.gps === 'grabando') MEDIR.pausar();
  st.modo = modo;
  if (modo === 'GPS' && !inicial) st.gps = st.puntos.length ? 'fin' : 'listo';
  DR.$$('[data-modo]').forEach(function (b) { b.classList.toggle('activa', b.getAttribute('data-modo') === modo); });
  MEDIR.guardarBorrador();
  MEDIR.pintarControles();
  MEDIR.dibujar();
};

MEDIR.pintarControles = function () {
  var st = MEDIR.st, c = DR.$('#mdControles');
  if (!c || !st) return;
  if (!MEDIR.edita) { c.innerHTML = ''; return; }
  var h = '';
  if (st.modo === 'GPS') {
    var bot = {
      listo: '<button type="button" class="pb-main pb-b-verde" id="mdEmpezar"><b>Empezar a caminar</b><small>Párate donde empezó el tramo</small></button>',
      grabando: '<div class="pb-dos"><button type="button" class="btn sec grande" id="mdPausar">Pausar</button><button type="button" class="btn grande pb-btn-rojo" id="mdTerminar">Terminar</button></div>',
      pausa: '<div class="pb-dos"><button type="button" class="btn verde grande" id="mdSeguir">Seguir</button><button type="button" class="btn grande pb-btn-rojo" id="mdTerminar">Terminar</button></div>',
      fin: '<button type="button" class="btn sec" id="mdOtraVez">Caminar de nuevo</button>'
    }[st.gps] || '';
    h = '<div class="pb-controles">' + bot + '</div><p class="ayuda-campo pb-ayuda">' +
      ({ listo: 'Camina por donde pasó el portabin. Solo suman las lecturas con precisión de 15 m o mejor.',
        grabando: 'Midiendo… Mantén el celular en la mano. «Pausar» deja de sumar; al seguir, se une con el último punto.',
        pausa: 'En pausa: no suma mientras no toques «Seguir».',
        fin: 'Revisa la línea en el mapa. Para corregir un punto, cambia a «Regla en el mapa».' })[st.gps] + '</p>';
  } else if (st.modo === 'REGLA') {
    h = '<div class="pb-controles pb-dos"><button type="button" class="btn sec" id="mdDeshacer">↶ Deshacer punto</button>' +
      '<button type="button" class="btn sec" id="mdBorrar">Borrar todo</button></div>' +
      '<p class="ayuda-campo pb-ayuda">Toca el mapa en cada punto por donde pasó el portabin. Arrastra un punto para moverlo.</p>';
  } else {
    h = '<div class="panel"><div class="campo"><label>Metros del tramo</label><input type="text" inputmode="decimal" autocomplete="off" id="mdManual" value="' +
      DR.esc(st.manual || '') + '" placeholder="Ej. 245"></div><p class="ayuda-campo" style="margin-top:8px">Úsalo si mediste con wincha u otro equipo.</p></div>';
  }
  c.innerHTML = h;
  var on = function (id, fn) { var el = DR.$('#' + id); if (el) el.onclick = fn; };
  on('mdEmpezar', MEDIR.empezar);
  on('mdPausar', MEDIR.pausar);
  on('mdSeguir', MEDIR.seguir);
  on('mdTerminar', MEDIR.terminarGps);
  on('mdOtraVez', function () {
    PB.confirmar('¿Caminar de nuevo?', 'Se borra la línea actual de este tramo y empiezas desde cero.', 'Sí, de nuevo', true).then(function (si) {
      if (!si) return;
      st.puntos = []; st.gps = 'listo';
      MEDIR.guardarBorrador(); MEDIR.pintarControles(); MEDIR.dibujar();
    });
  });
  on('mdDeshacer', function () { if (!st.puntos.length) return; st.puntos.pop(); MEDIR.guardarBorrador(); MEDIR.dibujar(); });
  on('mdBorrar', function () {
    if (!st.puntos.length) return;
    PB.confirmar('¿Borrar todos los puntos?', 'Se quita la línea de este tramo.', 'Borrar', true).then(function (si) {
      if (!si) return;
      st.puntos = []; MEDIR.guardarBorrador(); MEDIR.dibujar();
    });
  });
  var man = DR.$('#mdManual');
  if (man) man.oninput = function () { st.manual = man.value; MEDIR.guardarBorrador(); MEDIR.pintarMetros(); };
  MEDIR.pintarMetros();
};

MEDIR.metrosActuales = function () {
  var st = MEDIR.st;
  if (!st) return 0;
  if (st.modo === 'MANUAL') { var n = Number(String(st.manual || '').replace(',', '.')); return isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : 0; }
  return MEDIR.metros(st.puntos);
};
MEDIR.kmh = function (m, s) {
  if (!(m > 0) || !(s > 0)) return null;
  return window.PBC && PBC.kmh ? PBC.kmh(m, s) : m / s * 3.6;
};
MEDIR.pintarMetros = function () {
  var m = MEDIR.metrosActuales(), el = DR.$('#mdMetros');
  if (!el) return;
  el.textContent = DR.num(m, m < 100 ? 1 : 0) + ' m';
  var k = MEDIR.kmh(m, MEDIR.seg);
  DR.$('#mdKmh').textContent = k === null ? '—' : DR.num(k, 1) + ' km/h';
};

/* ------------------------------------------------ mapa */
MEDIR.crearMapa = function (g, previa) {
  var slot = DR.$('#mdMapa');
  if (!slot) return;
  if (typeof L === 'undefined') { slot.innerHTML = '<div class="aviso">No cargó la librería del mapa. Puedes medir «A mano».</div>'; return; }
  var mapa = MEDIR.mapa = L.map(slot, { zoomControl: true, attributionControl: true, renderer: L.svg({ padding: 0.5 }) });
  MEDIR.errTiles = 0;
  var tiles = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxNativeZoom: 17, maxZoom: 20, attribution: 'Imágenes © Esri'
  }).addTo(mapa);
  tiles.on('tileerror', function () {
    MEDIR.errTiles++;
    var a = DR.$('#mdAvisoMapa');
    if (a && MEDIR.errTiles === 3) a.textContent = 'Sin señal para la foto satelital: se ven solo los lotes.';
  });
  tiles.on('tileload', function () { var a = DR.$('#mdAvisoMapa'); if (a && MEDIR.errTiles) { MEDIR.errTiles = 0; a.textContent = ''; } });
  mapa.setView([-14.03, -75.7], 13);
  MEDIR.linea = L.polyline([], { color: '#FFD23F', weight: 5, opacity: 0.95 }).addTo(mapa);
  MEDIR.ref = L.polyline([], { color: '#FFFFFF', weight: 3, opacity: 0.7, dashArray: '6 8' }).addTo(mapa);
  mapa.on('click', function (e) {
    var st = MEDIR.st;
    if (!st || st.modo !== 'REGLA' || !MEDIR.edita) return;
    st.puntos.push(MEDIR.redondear([e.latlng.lat, e.latlng.lng]));
    MEDIR.guardarBorrador();
    MEDIR.dibujar();
    DR.vibrar(15);
  });
  PB.cargarGeo().then(function (geo) {
    if (MEDIR.mapa !== mapa) return;
    var sel = [];
    MEDIR.capa = L.geoJSON(geo, {
      interactive: false,
      style: function (f) {
        var p = f.properties || {}, es = g && p.fundo === g.fundo && p.lote_nombre === g.lote;
        return es ? { color: '#EF7C3B', weight: 3, fillColor: '#EF7C3B', fillOpacity: 0.18, opacity: 1 }
          : { color: '#FFFFFF', weight: 1, fillColor: '#76B729', fillOpacity: 0.08, opacity: 0.6 };
      },
      onEachFeature: function (f, capa) {
        var p = f.properties || {};
        if (g && p.fundo === g.fundo && p.lote_nombre === g.lote) {
          sel.push(capa);
          capa.bindTooltip('Lote ' + DR.esc(p.lote_nombre), { permanent: true, direction: 'center', className: 'pb-mapa-etq' });
        }
      }
    }).addTo(mapa);
    MEDIR.capa.bringToBack();
    var pts = MEDIR.st && MEDIR.st.puntos.length ? MEDIR.st.puntos : previa;
    var b = pts && pts.length > 1 ? L.latLngBounds(pts) : (sel.length ? L.featureGroup(sel).getBounds() : MEDIR.capa.getBounds());
    if (b.isValid()) mapa.fitBounds(b, { padding: [24, 24], maxZoom: 18, animate: false });
  }).catch(function () {
    var a = DR.$('#mdAvisoMapa');
    if (a) a.textContent = 'No se pudo leer el mapa de lotes.';
    var pts = MEDIR.st && MEDIR.st.puntos;
    if (pts && pts.length > 1) mapa.fitBounds(L.latLngBounds(pts), { padding: [24, 24], maxZoom: 18 });
  });
  setTimeout(function () { if (MEDIR.mapa === mapa) mapa.invalidateSize(false); }, 60);
  MEDIR._resize = function () { if (MEDIR.mapa) MEDIR.mapa.invalidateSize(false); };
  window.addEventListener('resize', MEDIR._resize);
};

/** Línea, puntos arrastrables (regla) y referencia de la ruta anterior. */
MEDIR.dibujar = function () {
  var st = MEDIR.st;
  if (!st) return;
  MEDIR.pintarMetros();
  if (!MEDIR.mapa) return;
  MEDIR.linea.setLatLngs(st.puntos);
  var previa = (MEDIR.rec && MEDIR.rec.ruta && MEDIR.rec.ruta[st.tramo]) || [];
  MEDIR.ref.setLatLngs(st.modo !== 'MANUAL' && previa.length > 1 && JSON.stringify(previa) !== JSON.stringify(st.puntos) ? previa : []);
  MEDIR.marcas.forEach(function (m) { MEDIR.mapa.removeLayer(m); });
  MEDIR.marcas = [];
  var regla = st.modo === 'REGLA' && MEDIR.edita;
  st.puntos.forEach(function (p, i) {
    var extremo = i === 0 || i === st.puntos.length - 1;
    if (!regla && !extremo) return;
    var m = L.marker(p, {
      draggable: regla, autoPan: true,
      icon: L.divIcon({ className: 'pb-punto' + (i === 0 ? ' ini' : (i === st.puntos.length - 1 ? ' fin' : '')), iconSize: regla ? [22, 22] : [14, 14] })
    }).addTo(MEDIR.mapa);
    if (regla) {
      m.on('drag', function (e) {
        var ll = e.target.getLatLng();
        st.puntos[i] = MEDIR.redondear([ll.lat, ll.lng]);
        MEDIR.linea.setLatLngs(st.puntos);
        MEDIR.pintarMetros();
      });
      m.on('dragend', function () { MEDIR.guardarBorrador(); });
    }
    MEDIR.marcas.push(m);
  });
};

/* ------------------------------------------------ GPS */
MEDIR.geo = function () { return navigator.geolocation || null; };   // se lee siempre en el momento (pruebas)
MEDIR.vigilarGps = function () {
  var geo = MEDIR.geo(), el = DR.$('#mdGps');
  if (!geo) { if (el) el.innerHTML = '<span class="pb-gps malo"></span>Este celular no tiene GPS disponible. Usa la regla o escribe los metros.'; return; }
  if (el) el.innerHTML = '<span class="pb-gps"></span>Buscando GPS…';
  try {
    MEDIR.watch = geo.watchPosition(MEDIR.alPosicion, MEDIR.alErrorGps, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  } catch (e) { MEDIR.alErrorGps(e); }
};
MEDIR.alPosicion = function (pos) {
  var st = MEDIR.st;
  if (!st || !pos || !pos.coords) return;
  var c = pos.coords, ll = [c.latitude, c.longitude], prec = Math.round(c.accuracy);
  MEDIR.ultPos = pos;
  if (MEDIR.mapa) {
    if (!MEDIR.yo) {
      MEDIR.yoPrec = L.circle(ll, { radius: c.accuracy || 0, color: '#0097CE', weight: 1, fillColor: '#0097CE', fillOpacity: 0.12, interactive: false }).addTo(MEDIR.mapa);
      MEDIR.yo = L.circleMarker(ll, { radius: 8, color: '#FFFFFF', weight: 3, fillColor: '#0097CE', fillOpacity: 1, interactive: false }).addTo(MEDIR.mapa);
    } else { MEDIR.yo.setLatLng(ll); MEDIR.yoPrec.setLatLng(ll).setRadius(c.accuracy || 0); }
  }
  var el = DR.$('#mdGps'), bueno = c.accuracy <= MEDIR.PREC_MAX;
  if (st.modo === 'GPS' && st.gps === 'grabando') {
    var r = MEDIR.filtrar(st.puntos, pos);
    if (r.ok) {
      st.puntos.push(MEDIR.redondear(r.p));
      MEDIR.guardarBorrador();
      MEDIR.dibujar();
      if (MEDIR.mapa) MEDIR.mapa.panTo(ll, { animate: true });
    }
    if (el) el.innerHTML = '<span class="pb-gps ' + (bueno ? 'ok' : 'malo') + '"></span>' +
      (bueno ? 'Midiendo · precisión ±' + prec + ' m · ' + st.puntos.length + ' puntos' : 'GPS débil (±' + prec + ' m): esta lectura no suma. Espera a cielo abierto.');
  } else if (el) {
    el.innerHTML = '<span class="pb-gps ' + (bueno ? 'ok' : 'malo') + '"></span>' + (bueno ? 'GPS listo · precisión ±' + prec + ' m' : 'GPS débil (±' + prec + ' m)');
  }
};
MEDIR.alErrorGps = function (e) {
  var el = DR.$('#mdGps');
  if (!el) return;
  var txt = e && e.code === 1 ? 'Sin permiso de ubicación: actívalo en el navegador o usa la regla.' :
    (e && e.code === 3 ? 'El GPS tarda en responder… sal a cielo abierto.' : 'No se pudo leer el GPS.');
  el.innerHTML = '<span class="pb-gps malo"></span>' + txt;
};
MEDIR.empezar = function () {
  var st = MEDIR.st;
  if (!MEDIR.geo()) { DR.toast('Este celular no tiene GPS disponible.', 'error'); return; }
  st.puntos = []; st.gps = 'grabando';
  // Si ya hay una lectura buena reciente, es el punto de partida.
  if (MEDIR.ultPos && Date.now() - (MEDIR.ultPos.timestamp || 0) < 10000) {
    var r = MEDIR.filtrar(st.puntos, MEDIR.ultPos);
    if (r.ok) st.puntos.push(MEDIR.redondear(r.p));
  }
  MEDIR.guardarBorrador();
  MEDIR.pedirWake();
  DR.vibrar(40);
  MEDIR.pintarControles(); MEDIR.dibujar();
};
MEDIR.pausar = function () {
  var st = MEDIR.st;
  if (!st || st.gps !== 'grabando') return;
  st.gps = 'pausa'; MEDIR.guardarBorrador(); MEDIR.soltarWake(); MEDIR.pintarControles();
};
MEDIR.seguir = function () {
  var st = MEDIR.st;
  if (!st) return;
  st.gps = 'grabando'; MEDIR.guardarBorrador(); MEDIR.pedirWake(); MEDIR.pintarControles();
};
MEDIR.terminarGps = function () {
  var st = MEDIR.st;
  if (!st) return;
  st.gps = 'fin'; MEDIR.guardarBorrador(); MEDIR.soltarWake();
  DR.vibrar([40, 40, 40]);
  MEDIR.pintarControles(); MEDIR.dibujar();
  if (st.puntos.length < 2) DR.toast('No se juntaron puntos suficientes. Camina de nuevo o usa la regla.', 'error');
};

/* ------------------------------------------------ guardar */
MEDIR.guardar = function () {
  var st = MEDIR.st, rec = MEDIR.rec;
  if (!st || !rec) return;
  if (st.modo === 'GPS' && st.gps === 'grabando') { DR.toast('Primero toca «Terminar» la caminata.', 'error'); return; }
  var m = MEDIR.metrosActuales();
  if (!(m > 0)) {
    DR.toast(st.modo === 'MANUAL' ? 'Escribe los metros del tramo.' : 'Falta la línea: necesita al menos 2 puntos.', 'error');
    return;
  }
  var actual = PB.recorrido(rec.id);
  if (actual && window.PBC && PBC.tramo) MEDIR.seg = PBC.tramo(actual, st.tramo).s;
  var k = MEDIR.kmh(m, MEDIR.seg);
  var seguir = k !== null && k > MEDIR.KMH_AVISO
    ? PB.confirmar('La velocidad sale muy alta', 'Con ' + DR.num(m, 0) + ' m en ' + PB.mmss(MEDIR.seg) + ' sale ' + DR.num(k, 1) + ' km/h. ¿Guardar igual?', 'Guardar igual')
    : Promise.resolve(true);
  seguir.then(function (si) {
    if (!si) return;
    var t = st.tramo, ruta = {}, metodo = {}, p = { id: rec.id, registro_id: rec.registro_id };
    if (rec.numero) p.numero = rec.numero;
    ruta[t] = st.modo === 'MANUAL' ? null : st.puntos.map(MEDIR.redondear);
    metodo[t] = st.modo;
    p['m_' + t] = m;
    p.ruta = ruta;
    p.metodo = metodo;
    try { PB.guardarRecorrido(p); } catch (e) { DR.toast(e.message, 'error'); return; }
    MEDIR.borrarBorrador();
    MEDIR.st = null;
    DR.toast(PB.tramoTxt(t) + ': ' + DR.num(m, m < 100 ? 1 : 0) + ' m guardados.');
    var emb = MEDIR.emb;
    if (emb && typeof emb.alGuardar === 'function') { emb.alGuardar(t); return; }
    location.hash = '#registro/' + rec.registro_id;
  });
};

/* ------------------------------------------------ salir de la pantalla */
MEDIR.cerrar = function () {
  var geo = MEDIR.geo();
  if (MEDIR.watch !== null && geo) { try { geo.clearWatch(MEDIR.watch); } catch (e) { /* ya parado */ } }
  MEDIR.watch = null;
  MEDIR.soltarWake();
  if (MEDIR._resize) window.removeEventListener('resize', MEDIR._resize);
  if (MEDIR.mapa) { try { MEDIR.mapa.remove(); } catch (e) { /* ya quitado */ } }
  MEDIR.mapa = null; MEDIR.capa = null; MEDIR.linea = null; MEDIR.ref = null; MEDIR.marcas = []; MEDIR.yo = null; MEDIR.yoPrec = null; MEDIR.ultPos = null;
  // El borrador queda en el celular (si salió a mitad de una caminata, se retoma en pausa).
  if (MEDIR.st && MEDIR.st.gps === 'grabando') { MEDIR.st.gps = 'pausa'; MEDIR.guardarBorrador(); }
  MEDIR.st = null; MEDIR.rec = null; MEDIR.reg = null; MEDIR.emb = null;
};

/* ------------------------------------------------ pantalla despierta */
MEDIR.pedirWake = function () {
  try {
    if (!navigator.wakeLock || MEDIR.wake) return;
    navigator.wakeLock.request('screen').then(function (w) {
      MEDIR.wake = w;
      w.addEventListener('release', function () { MEDIR.wake = null; });
    }).catch(function () { /* sin permiso */ });
  } catch (e) { /* sin Wake Lock */ }
};
MEDIR.soltarWake = function () {
  try { if (MEDIR.wake) MEDIR.wake.release(); } catch (e) { /* ya liberado */ }
  MEDIR.wake = null;
};
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible' && MEDIR.st && MEDIR.st.modo === 'GPS' && MEDIR.st.gps === 'grabando') MEDIR.pedirWake();
});
