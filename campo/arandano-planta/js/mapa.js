/* ============================================================================
 * mapa.js — LOTES DE ARÁNDANO (geojson de ciclos/) Y MAPA DEL RESUMEN CAMPO-PLANTA
 *   LOTES_GEO: polígonos de Agritracer (../../ciclos/data/lotes_arandano.geojson). La captura elige
 *   el fundo y el lote de aquí (lote = lote_clave, ya normalizado) y sugiere la variedad.
 *   MAPA: copia de ciclos/js/mapa.js. Como los lotes salen del mismo geojson, todos cruzan.
 *     verde = T. ciclo del lote ≤ promedio del filtro · naranja = sobre el promedio · gris = sin ciclos
 * ==========================================================================*/
var LOTES_GEO = { geo: null, _carga: null, RUTA: '../../ciclos/data/lotes_arandano.geojson' };

LOTES_GEO.cargar = function () {
  if (!LOTES_GEO._carga) {
    LOTES_GEO._carga = fetch(LOTES_GEO.RUTA, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('No se pudo leer la lista de lotes (' + r.status + ')');
      return r.json();
    }).then(function (g) { LOTES_GEO.geo = g; return g; }).catch(function (e) { LOTES_GEO._carga = null; throw e; });
  }
  return LOTES_GEO._carga;
};
LOTES_GEO.props = function () { return LOTES_GEO.geo ? LOTES_GEO.geo.features.map(function (f) { return f.properties; }) : []; };
LOTES_GEO.fundos = function () {
  return LOTES_GEO.props().map(function (p) { return p.fundo; })
    .filter(function (f, i, a) { return f && a.indexOf(f) === i; }).sort(function (a, b) { return a.localeCompare(b, 'es'); });
};
/** Lotes de un fundo, en orden natural (MA1, MA2 … MA10). */
LOTES_GEO.lotes = function (fundo) {
  return LOTES_GEO.props().filter(function (p) { return p.fundo === fundo && p.lote_clave; })
    .map(function (p) { return p.lote_clave; })
    .filter(function (l, i, a) { return a.indexOf(l) === i; })
    .sort(function (a, b) { return a.localeCompare(b, 'es', { numeric: true }); });
};
LOTES_GEO.variedadDe = function (fundo, lote) {
  var p = LOTES_GEO.props().filter(function (x) { return x.fundo === fundo && x.lote_clave === lote; })[0];
  return p && p.variedades ? String(p.variedades).split(/[,/;]/)[0].trim() : '';
};

var MAPA = { mapa: null, nodo: null, capa: null, clave: null };
MAPA.COLORES = { bajo: '#76B729', sobre: '#EF7C3B', vacio: '#8A7D70' };

MAPA.panelHtml = function (titulo, ref) {
  var c = MAPA.COLORES, ley = function (color, txt) { return '<span class="mapa-ley"><i style="background:' + color + '"></i>' + txt + '</span>'; };
  // Sin «entra»: el transform de la animación hace que Leaflet calcule mal su tamaño.
  return '<section class="panel panel-mapa"><h2>Mapa de lotes · ' + DR.esc(titulo) + '</h2>' +
    '<div class="sub">T. ciclo promedio de cada lote frente al promedio del filtro (' + UI.mmss(ref) + ' min:seg). Toca un lote para filtrar por él.</div>' +
    '<div class="mapa-leyenda">' + ley(c.bajo, 'Igual o bajo el promedio') + ley(c.sobre, 'Sobre el promedio') + ley(c.vacio, 'Sin ciclos') + '</div>' +
    '<div id="mapaSlot" class="mapa-slot"></div></section>';
};

MAPA.estilo = function (d, ref, fuera) {
  var c = MAPA.COLORES, color = !d ? c.vacio : (ref === null || d.t <= ref ? c.bajo : c.sobre);
  return { color: '#1B1511', weight: 1, fillColor: color, fillOpacity: fuera ? 0.12 : (d ? 0.72 : 0.35), opacity: fuera ? 0.35 : 1 };
};

MAPA.tip = function (p, d, ref) {
  var h = '<b>Lote ' + DR.esc(p.lote_clave || p.lote_nombre) + '</b> · ' + DR.esc(p.fundo) +
    (p.area_ha ? '<br>' + DR.num(p.area_ha, 2) + ' ha' : '') + (p.variedades ? ' · ' + DR.esc(p.variedades) : '');
  if (!d) return h + '<br><i>Sin ciclos en el filtro</i>';
  return h + '<br>T. ciclo: <b>' + UI.mmss(d.t) + ' min:seg</b> (' + DR.num(d.t / 60, 2) + ' h)' +
    (ref !== null ? (d.t <= ref ? ' · igual o bajo el promedio' : ' · <b>' + UI.mmss(d.t - ref) + ' sobre el promedio</b>') : '') +
    '<br>' + d.n + ' muestra(s)' + (d.f !== null ? ' · firmeza ' + DR.num(d.f, 1) + '%' : '');
};

MAPA.crear = function () {
  MAPA.nodo = document.createElement('div');
  MAPA.nodo.className = 'mapa-lotes';
  DR.$('#mapaSlot').appendChild(MAPA.nodo);
  MAPA.mapa = L.map(MAPA.nodo, { zoomControl: true, scrollWheelZoom: false, renderer: L.svg({ padding: 0.5 }), attributionControl: true });
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxNativeZoom: 17, maxZoom: 19, attribution: 'Imágenes © Esri'
  }).addTo(MAPA.mapa);
  MAPA.mapa.on('click focus', function () { MAPA.mapa.scrollWheelZoom.enable(); });
  MAPA.mapa.on('mouseout', function () { MAPA.mapa.scrollWheelZoom.disable(); });
  MAPA.capa = L.geoJSON(LOTES_GEO.geo, { style: function () { return MAPA.estilo(null, null); } }).addTo(MAPA.mapa);
  MAPA.mapa.fitBounds(MAPA.capa.getBounds(), { padding: [12, 12], animate: false });
  window.addEventListener('resize', function () { if (MAPA.nodo.isConnected) MAPA.mapa.invalidateSize(); });
};

/** porLote: { 'FUNDO|LOTE': { n, t (min), f (% o null) } } · ref: promedio del filtro · fundo: el filtrado ('' = todos) · alTocar(fundo, lote). */
MAPA.montar = function (porLote, ref, fundo, claveVista, alTocar) {
  var slot = DR.$('#mapaSlot');
  if (!slot) return;
  if (typeof L === 'undefined') { slot.innerHTML = '<div class="aviso">No cargó la librería del mapa.</div>'; return; }
  LOTES_GEO.cargar().then(function () {
    if (!slot.isConnected) return;
    if (!MAPA.mapa) MAPA.crear(); else slot.appendChild(MAPA.nodo);
    MAPA.mapa.invalidateSize(false);
    var activos = [];
    MAPA.capa.eachLayer(function (capa) {
      var p = capa.feature.properties, k = p.fundo + '|' + p.lote_clave, d = porLote[k], fuera = !!fundo && p.fundo !== fundo;
      capa.setStyle(MAPA.estilo(d, ref, fuera));
      if (capa.getTooltip()) capa.setTooltipContent(MAPA.tip(p, d, ref));
      else capa.bindTooltip(MAPA.tip(p, d, ref), { sticky: true, className: 'mapa-tip' });
      capa.off('click').on('click', function () { if (porLote[k] && alTocar) alTocar(p.fundo, p.lote_clave); });
      if (!fuera && d) activos.push(capa);
    });
    // Solo se encuadra al cambiar el filtro; el refresco en vivo respeta el zoom.
    if (claveVista !== MAPA.clave) {
      MAPA.clave = claveVista;
      var b = L.featureGroup(activos.length ? activos : MAPA.capa.getLayers()).getBounds();
      if (b.isValid()) MAPA.mapa.fitBounds(b, { padding: [12, 12] });
    }
  }).catch(function (e) { slot.innerHTML = '<div class="aviso">' + DR.esc(e.message) + '</div>'; });
};
