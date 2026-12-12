/* ============================================================================
 * grafico-firmeza.js — «Intervalo T-%Firmeza»: SVG hecho a mano (sin librerías, como ciclos/js/grafico.js)
 *   Dos paneles con el mismo eje X (intervalos de T. ciclo en horas), cada uno con su propio eje Y:
 *     arriba  barras = N° de muestras por intervalo
 *     abajo   línea con puntos = % firmeza promedio del intervalo
 *   Se usan dos paneles alineados en lugar de un segundo eje Y en el mismo gráfico: así ninguna
 *   escala se lee contra la otra. Al tocar (o pasar el mouse por) una columna se ven sus números.
 *   Se dibuja al ancho real de la pantalla; si no entra, el recuadro se desplaza de lado.
 * ==========================================================================*/
var GRAFICO_FZ = { COLOR_N: '#0097CE', COLOR_F: '#EF7C3B' };

GRAFICO_FZ.esc = function (s) { return DR.esc(String(s)); };

/** Escala «bonita» de 0 a ≥ max con unas 4 divisiones. */
GRAFICO_FZ.pasos = function (max) {
  if (max <= 0) return [0, 1];
  var crudo = max / 4, mag = Math.pow(10, Math.floor(Math.log(crudo) / Math.LN10)), paso;
  paso = [1, 2, 5, 10].map(function (m) { return m * mag; }).filter(function (p) { return p >= crudo; })[0];
  paso = Math.max(1, paso);
  var l = [];
  for (var v = 0; v < max + paso * 0.001; v += paso) l.push(v);
  if (l[l.length - 1] < max) l.push(l[l.length - 1] + paso);
  return l;
};

/** bins: [{ etq, n, f (% o null), t (min) }] en orden. */
GRAFICO_FZ.svg = function (bins, ancho) {
  var nb = bins.length, izq = 44, der = 14;
  var bw = Math.max(30, (ancho - izq - der) / nb), W = izq + der + bw * nb;
  var y1 = 34, h1 = 150, y2 = y1 + h1 + 56, h2 = 120, H = y2 + h2 + 46;
  var x = function (i) { return izq + i * bw; };
  var maxN = Math.max.apply(null, bins.map(function (b) { return b.n; }).concat([1]));
  var tN = GRAFICO_FZ.pasos(maxN), topN = tN[tN.length - 1];
  var yN = function (v) { return y1 + h1 - v / topN * h1; };
  var fs = bins.filter(function (b) { return b.f !== null; }).map(function (b) { return b.f; });
  var lo = fs.length ? Math.floor((Math.min.apply(null, fs) - 2) / 5) * 5 : 0;
  var hi = fs.length ? Math.min(100, Math.ceil((Math.max.apply(null, fs) + 2) / 5) * 5) : 100;
  if (hi - lo < 10) { lo = Math.max(0, hi - 10); if (hi - lo < 10) hi = lo + 10; }
  var yF = function (v) { return y2 + h2 - (v - lo) / (hi - lo) * h2; };
  var tF = [lo, lo + (hi - lo) / 2, hi];

  var s = '<svg class="cp-gf" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="N° de muestras y % de firmeza promedio por intervalo de T. ciclo en horas">';
  // Títulos de cada panel (texto, no color de serie).
  s += '<text class="cp-gf-tit" x="' + izq + '" y="' + (y1 - 14) + '"><tspan class="cp-gf-cuadro" fill="' + GRAFICO_FZ.COLOR_N + '">■</tspan> N° de muestras</text>';
  s += '<text class="cp-gf-tit" x="' + izq + '" y="' + (y2 - 14) + '"><tspan class="cp-gf-cuadro" fill="' + GRAFICO_FZ.COLOR_F + '">●</tspan> % firmeza promedio</text>';
  // Rejilla y ejes Y (recesivos).
  tN.forEach(function (v) {
    s += '<line class="cp-gf-rej" x1="' + izq + '" x2="' + (W - der) + '" y1="' + yN(v) + '" y2="' + yN(v) + '"/>' +
      '<text class="cp-gf-txt" x="' + (izq - 6) + '" y="' + (yN(v) + 4) + '" text-anchor="end">' + v + '</text>';
  });
  tF.forEach(function (v) {
    s += '<line class="cp-gf-rej" x1="' + izq + '" x2="' + (W - der) + '" y1="' + yF(v) + '" y2="' + yF(v) + '"/>' +
      '<text class="cp-gf-txt" x="' + (izq - 6) + '" y="' + (yF(v) + 4) + '" text-anchor="end">' + Math.round(v) + '%</text>';
  });
  // Foco de la columna tocada (debajo de las marcas).
  s += '<rect class="cp-gf-foco" id="cpGfFoco" x="0" y="' + (y1 - 6) + '" width="' + bw + '" height="' + (y2 + h2 - y1 + 12) + '" rx="6" opacity="0"/>';
  // Barras: 4 px redondeadas arriba, apoyadas en la base, con aire entre columnas.
  var hueco = Math.max(3, bw * 0.18), iMax = -1;
  bins.forEach(function (b, i) { if (b.n && (iMax < 0 || b.n > bins[iMax].n)) iMax = i; });
  bins.forEach(function (b, i) {
    if (!b.n) return;
    var x0 = x(i) + hueco, w = bw - 2 * hueco, yt = yN(b.n), r = Math.min(4, w / 2, (y1 + h1 - yt));
    s += '<path fill="' + GRAFICO_FZ.COLOR_N + '" d="M' + x0 + ',' + (y1 + h1) + 'V' + (yt + r) + 'Q' + x0 + ',' + yt + ' ' + (x0 + r) + ',' + yt +
      'H' + (x0 + w - r) + 'Q' + (x0 + w) + ',' + yt + ' ' + (x0 + w) + ',' + (yt + r) + 'V' + (y1 + h1) + 'Z"/>';
  });
  if (iMax > -1) s += '<text class="cp-gf-val" x="' + (x(iMax) + bw / 2) + '" y="' + (yN(bins[iMax].n) - 6) + '" text-anchor="middle">' + bins[iMax].n + '</text>';
  s += '<line class="cp-gf-base" x1="' + izq + '" x2="' + (W - der) + '" y1="' + (y1 + h1) + '" y2="' + (y1 + h1) + '"/>';
  // Línea de firmeza (se corta donde un intervalo no tiene muestras) y puntos con anillo del fondo.
  var tramo = [], lineas = [];
  bins.forEach(function (b, i) {
    if (b.f === null) { if (tramo.length) lineas.push(tramo); tramo = []; return; }
    tramo.push([x(i) + bw / 2, yF(b.f)]);
  });
  if (tramo.length) lineas.push(tramo);
  lineas.forEach(function (l) {
    if (l.length > 1) s += '<polyline fill="none" stroke="' + GRAFICO_FZ.COLOR_F + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="' + l.map(function (p) { return p.join(','); }).join(' ') + '"/>';
  });
  var iAlto = -1, iBajo = -1;
  bins.forEach(function (b, i) {
    if (b.f === null) return;
    if (iAlto < 0 || b.f > bins[iAlto].f) iAlto = i;
    if (iBajo < 0 || b.f < bins[iBajo].f) iBajo = i;
    s += '<circle class="cp-gf-punto" cx="' + (x(i) + bw / 2) + '" cy="' + yF(b.f) + '" r="4.5" fill="' + GRAFICO_FZ.COLOR_F + '"/>';
  });
  // Solo se rotulan el % más alto y el más bajo (el resto, al tocar).
  [iAlto, iBajo].filter(function (i, k, a) { return i > -1 && a.indexOf(i) === k; }).forEach(function (i) {
    var yy = yF(bins[i].f), arriba = yy - y2 > 16;
    s += '<text class="cp-gf-val" x="' + (x(i) + bw / 2) + '" y="' + (arriba ? yy - 10 : yy + 18) + '" text-anchor="middle">' + DR.num(bins[i].f, 1) + '%</text>';
  });
  s += '<line class="cp-gf-base" x1="' + izq + '" x2="' + (W - der) + '" y1="' + (y2 + h2) + '" y2="' + (y2 + h2) + '"/>';
  // Eje X compartido: límites de los intervalos (1.2 … 3.8) entre columnas; los extremos, al centro.
  var yx = y2 + h2 + 16;
  bins.forEach(function (b, i) {
    if (i > 0) s += '<text class="cp-gf-txt" x="' + x(i) + '" y="' + yx + '" text-anchor="middle">' + (b.etq.charAt(0) === '>' ? b.etq.substring(1) : b.etq.split('–')[0]) + '</text>';
    s += '<line class="cp-gf-rej" x1="' + x(i) + '" x2="' + x(i) + '" y1="' + (y2 + h2) + '" y2="' + (y2 + h2 + 4) + '"/>';
  });
  s += '<text class="cp-gf-txt" x="' + (x(0) + bw / 2) + '" y="' + (yx + 14) + '" text-anchor="middle">menos</text>' +
    '<text class="cp-gf-txt" x="' + (x(nb - 1) + bw / 2) + '" y="' + (yx + 14) + '" text-anchor="middle">más</text>' +
    '<text class="cp-gf-tit" x="' + (izq + (W - izq - der) / 2) + '" y="' + (yx + 26) + '" text-anchor="middle">T. ciclo (horas)</text>';
  // Zonas de toque: toda la columna, más grande que la marca.
  bins.forEach(function (b, i) {
    s += '<rect class="cp-gf-zona" data-bin="' + i + '" x="' + x(i) + '" y="' + (y1 - 6) + '" width="' + bw + '" height="' + (y2 + h2 - y1 + 30) + '" fill="transparent"/>';
  });
  return s + '</svg>';
};

GRAFICO_FZ.tipHtml = function (b) {
  var rango = b.etq.charAt(0) === '<' ? 'Menos de ' + b.etq.substring(1) + ' h' : (b.etq.charAt(0) === '>' ? b.etq.substring(1) + ' h o más' : b.etq.replace('–', ' a ') + ' h');
  if (!b.n) return '<b>' + GRAFICO_FZ.esc(rango) + '</b><br>Sin muestras';
  return '<b>' + GRAFICO_FZ.esc(rango) + '</b><br>N° de muestras: <b>' + b.n + '</b><br>% firmeza promedio: <b>' + DR.num(b.f, 1) + '%</b>' +
    (b.t !== null && b.t !== undefined ? '<br>T. ciclo promedio: ' + UI.mmss(b.t) + ' min:seg' : '');
};

GRAFICO_FZ.montar = function (caja, bins) {
  if (!caja) return;
  var dibujar = function () {
    var ancho = caja.clientWidth || 340;
    caja.innerHTML = GRAFICO_FZ.svg(bins, ancho);
    var foco = DR.$('#cpGfFoco', caja), activo = -1;
    var mostrar = function (i, ev) {
      var z = DR.$('[data-bin="' + i + '"]', caja);
      foco.setAttribute('x', z.getAttribute('x'));
      foco.setAttribute('opacity', '1');
      activo = i;
      GRAFICO.tip(GRAFICO_FZ.tipHtml(bins[i]), ev);
    };
    var ocultar = function () { foco.setAttribute('opacity', '0'); activo = -1; GRAFICO.ocultarTip(); };
    DR.$$('.cp-gf-zona', caja).forEach(function (z) {
      var i = Number(z.getAttribute('data-bin'));
      z.addEventListener('pointermove', function (ev) { if (ev.pointerType === 'mouse') mostrar(i, ev); });
      z.addEventListener('pointerleave', function (ev) { if (ev.pointerType === 'mouse') ocultar(); });
      z.addEventListener('click', function (ev) { if (activo === i && ev.pointerType !== 'mouse') ocultar(); else mostrar(i, ev); });
    });
  };
  dibujar();
  if (!GRAFICO_FZ._resize) {
    var t = null;
    GRAFICO_FZ._resize = true;
    window.addEventListener('resize', function () {
      clearTimeout(t);
      t = setTimeout(function () { var c = DR.$('#grFirmeza'); if (c && c._bins) GRAFICO_FZ.montar(c, c._bins); }, 200);
    });
  }
  caja._bins = bins;
};
