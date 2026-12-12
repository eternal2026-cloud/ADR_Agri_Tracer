/* ============================================================================
 * resumen.js — RESUMEN ARÁNDANO CAMPO-PLANTA (las 3 dinámicas del Excel «firmeza de baya»)
 *   Trae los ciclos cerrados de ciclos_cp (volumen bajo) y agrega en el navegador.
 *   Filtros comunes arriba: semana, rango de fechas, fundo, presentación, diseño CS y lote.
 *   Pestañas:
 *     tc        «TC Campo-Planta»: Minutos por tramo, mapa y tabla dinámica Fundo › Presentación
 *               › Lote (opcional: › Diseño CS) › ciclo, con los 22 tramos en min:seg y el T. ciclo
 *               en min:seg y en horas. Copiar para Outlook. El admin puede eliminar un ciclo.
 *     firmeza   «Lote-Firmeza»: solo ciclos con % firmeza; Fundo › Diseño CS › Presentación › Lote.
 *     intervalo «Intervalo T-%Firmeza»: T. ciclo en horas por intervalos de 0.2 h; N° de muestras y
 *               % firmeza promedio, con su gráfico (grafico-firmeza.js).
 *   En vivo: cada 30 s se mira si cambió algo (cantidad y última actualización) y se repinta.
 * ==========================================================================*/
var VISTAS = window.VISTAS || {};

var RES = {
  tab: 'tc', datos: [], cargado: false, porDiseno: false, abiertos: {},
  f: { semana: '', desde: '', hasta: '', fundo: '', presentacion: '', diseno: '', lote: '' },
  _firma: null, _timer: null
};

RES.TABS = [
  { id: 'tc', t: 'TC Campo-Planta', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M10 3h4"/></svg>' },
  { id: 'firmeza', t: 'Lote-Firmeza', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="9" cy="14" r="5.5"/><circle cx="16.5" cy="10" r="4.5"/><path d="M15 4c1.5-1.6 3.6-1.8 5-1"/></svg>' },
  { id: 'intervalo', t: 'Intervalo T-%Firmeza', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 20V12M9 20V7M14 20v-5M19 20V9M3 20h18"/></svg>' }
];

RES.ICONO_BORRAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7"/></svg>';
RES.ICONO_COPIAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/></svg>';

VISTAS.resumen = function (cont) {
  RES.iniciarVivo();
  return RES.cargar().then(function () { RES.pintar(cont); }).catch(function (e) { UI.error(cont, e); });
};

RES.cargar = function () {
  return sb.from('ciclos_cp').select('*').eq('cerrado', true).order('fecha', { ascending: false }).order('codigo', { ascending: false }).limit(10000).then(function (r) {
    if (r.error) throw new Error(r.error.message);
    RES.datos = r.data || [];
    RES.cargado = true;
  });
};

/* ------------------------------------------------ EN VIVO */
RES.firma = function () {
  return sb.from('ciclos_cp').select('actualizado_en', { count: 'exact' }).eq('cerrado', true).order('actualizado_en', { ascending: false }).limit(1)
    .then(function (r) { if (r.error) throw new Error(r.error.message); return r.count + '|' + (r.data && r.data[0] ? r.data[0].actualizado_en : ''); });
};
RES.iniciarVivo = function () {
  RES.firma().then(function (f) { RES._firma = f; }).catch(function () { /* sin señal */ });
  if (RES._timer) return;
  var ocupado = false;
  var tic = function () {
    if (ocupado || DR.vista !== 'resumen' || document.visibilityState !== 'visible' || !RES._firma || DR.$('#hoja:not(.oculto)')) return;
    ocupado = true;
    RES.firma().then(function (f) {
      if (f === RES._firma || DR.vista !== 'resumen') return;
      RES._firma = f;
      return RES.refrescar();
    }).catch(function () { /* sin señal */ }).then(function () { ocupado = false; });
  };
  RES._timer = setInterval(tic, 30000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') tic(); });
};
/** Vuelve a traer y pintar sin animaciones y en la misma posición. */
RES.refrescar = function () {
  var cont = DR.$('#contenido'), y = cont.scrollTop, anima = DR.anima;
  return RES.cargar().then(function () {
    DR.anima = false;
    RES.pintar(cont);
    DR.anima = anima;
    cont.scrollTop = y;
  });
};

/* ------------------------------------------------ utilidades */
RES.fechaTxt = function (d) { return d ? d.substring(8, 10) + '/' + d.substring(5, 7) + '/' + d.substring(0, 4) : ''; };
RES.natural = function (a, b) { return String(a).localeCompare(String(b), 'es', { numeric: true }); };
RES.unicos = function (filas, k) {
  return filas.map(function (f) { return f[k]; }).filter(function (v, i, a) { return v !== null && v !== undefined && v !== '' && a.indexOf(v) === i; }).sort(RES.natural);
};
RES.horas = function (min) { return min === null || min === undefined || isNaN(min) ? '—' : DR.num(Number(min) / 60, 2); };
RES.pct = function (v) { return v === null || v === undefined || isNaN(v) ? '—' : DR.num(v, 1) + '%'; };
RES.num = function (v) { return v === null || v === undefined || v === '' ? null : Number(v); };

/** Filtros comunes; «sin» deja fuera uno (para armar sus opciones con los demás aplicados). */
RES.filtrar = function (filas, sin) {
  var f = RES.f;
  return filas.filter(function (c) {
    if (f.semana && sin !== 'semana' && String(c.semana) !== String(f.semana)) return false;
    if (f.desde && c.fecha < f.desde) return false;
    if (f.hasta && c.fecha > f.hasta) return false;
    if (f.fundo && sin !== 'fundo' && c.fundo !== f.fundo) return false;
    if (f.presentacion && sin !== 'presentacion' && c.presentacion !== f.presentacion) return false;
    if (f.diseno && sin !== 'diseno' && c.diseno_cs !== f.diseno) return false;
    if (f.lote && sin !== 'lote' && c.lote !== f.lote) return false;
    return true;
  });
};
RES.filtroTxt = function () {
  var f = RES.f, p = [];
  if (f.semana) p.push('Semana ' + f.semana);
  if (f.desde || f.hasta) p.push((f.desde ? RES.fechaTxt(f.desde) : '…') + ' a ' + (f.hasta ? RES.fechaTxt(f.hasta) : '…'));
  [f.fundo, f.presentacion, f.diseno, f.lote ? 'Lote ' + f.lote : ''].forEach(function (x) { if (x) p.push(x); });
  return p.length ? p.join(' · ') : 'Todos los ciclos';
};

/** Promedios de un grupo de ciclos: cada tramo con los ciclos que lo tienen (como la dinámica del Excel). */
RES.agregar = function (ciclos) {
  var a = { n: ciclos.length };
  var prom = function (k) {
    var s = 0, n = 0;
    ciclos.forEach(function (c) { var v = RES.num(c[k]); if (v !== null && !isNaN(v)) { s += v; n++; } });
    return n ? s / n : null;
  };
  CAMPOS_CP.forEach(function (c) { a[c.clave] = prom(c.clave); });
  a.t_ciclo_total = prom('t_ciclo_total');
  a.firmeza_pct = prom('firmeza_pct');
  a.nf = ciclos.filter(function (c) { return RES.num(c.firmeza_pct) !== null; }).length;
  return a;
};

/* ============================================================ PINTAR */
RES.pintar = function (cont) {
  GRAFICO.ocultarTip();
  var todos = RES.datos;
  var h = UI.encabezado('Toma de tiempos · Arándano Campo-Planta', 'Resumen campo-planta', 'Ciclos cerrados: de la cosecha hasta que el producto entra al túnel de enfriamiento.') +
    '<div class="segmentos entra" role="tablist" style="grid-template-columns:repeat(' + RES.TABS.length + ',minmax(0,1fr))">' + RES.TABS.map(function (t) {
      return '<button type="button" role="tab" class="segmento' + (t.id === RES.tab ? ' activo' : '') + '" data-tab="' + t.id + '" aria-selected="' + (t.id === RES.tab) + '">' + t.ico + '<span>' + t.t + '</span></button>';
    }).join('') + '</div>' +
    RES.filtrosHtml(todos) + '<div id="resCuerpo"></div>';
  cont.innerHTML = h;
  DR.$$('.segmento', cont).forEach(function (b) {
    b.onclick = function () {
      RES.tab = this.getAttribute('data-tab');
      DR.$$('.segmento', cont).forEach(function (s) { var on = s.getAttribute('data-tab') === RES.tab; s.classList.toggle('activo', on); s.setAttribute('aria-selected', String(on)); });
      RES.pintarTab();
    };
  });
  RES.enlazarFiltros(cont);
  DR.entrarPaneles('#contenido');
  RES.pintarTab();
};

RES.filtrosHtml = function (todos) {
  var f = RES.f;
  var sel = function (id, k, etq, ops, todosTxt, fmt) {
    if (f[k] && ops.map(String).indexOf(String(f[k])) < 0) ops = [f[k]].concat(ops);
    return '<div class="campo"><label for="' + id + '">' + etq + '</label><select id="' + id + '" data-filtro="' + k + '"><option value="">' + todosTxt + '</option>' +
      ops.map(function (o) { return '<option value="' + DR.esc(o) + '"' + (String(o) === String(f[k]) ? ' selected' : '') + '>' + DR.esc(fmt ? fmt(o) : o) + '</option>'; }).join('') + '</select></div>';
  };
  var semanas = RES.unicos(RES.filtrar(todos, 'semana'), 'semana').sort(function (a, b) { return b - a; });
  var hay = f.semana || f.desde || f.hasta || f.fundo || f.presentacion || f.diseno || f.lote;
  return '<section class="panel entra cp-filtros-panel"><div class="cp-filtros">' +
    sel('fSemana', 'semana', 'Semana', semanas, 'Todas', function (s) { return 'Semana ' + s; }) +
    '<div class="campo"><label for="fDesde">Desde</label><input id="fDesde" type="date" data-filtro="desde" value="' + DR.esc(f.desde) + '"></div>' +
    '<div class="campo"><label for="fHasta">Hasta</label><input id="fHasta" type="date" data-filtro="hasta" value="' + DR.esc(f.hasta) + '"></div>' +
    sel('fFundo', 'fundo', 'Fundo', RES.unicos(RES.filtrar(todos, 'fundo'), 'fundo'), 'Todos') +
    sel('fPres', 'presentacion', 'Presentación', RES.unicos(RES.filtrar(todos, 'presentacion'), 'presentacion'), 'Todas') +
    sel('fDiseno', 'diseno', 'Diseño CS', RES.unicos(RES.filtrar(todos, 'diseno'), 'diseno_cs'), 'Todos') +
    sel('fLote', 'lote', 'Lote', RES.unicos(RES.filtrar(todos, 'lote'), 'lote'), 'Todos') +
    '</div><div class="cp-filtros-pie"><span>' + RES.vivoTxt() + ' ' + DR.esc(RES.filtroTxt()) + '</span>' +
    (hay ? '<button type="button" class="btn sec chico" id="fLimpiar">Quitar filtros</button>' : '') + '</div></section>';
};
RES.vivoTxt = function () { return '<span class="en-vivo">EN VIVO</span>'; };

RES.enlazarFiltros = function (cont) {
  DR.$$('[data-filtro]', cont).forEach(function (el) {
    el.onchange = function () {
      var k = this.getAttribute('data-filtro');
      RES.f[k] = this.value;
      if (k === 'fundo') RES.f.lote = ''; // el lote depende del fundo
      RES.abiertos = {};
      RES.repintarFiltros();
    };
  });
  var l = DR.$('#fLimpiar', cont);
  if (l) l.onclick = function () { RES.f = { semana: '', desde: '', hasta: '', fundo: '', presentacion: '', diseno: '', lote: '' }; RES.abiertos = {}; RES.repintarFiltros(); };
};
/** Tras cambiar un filtro: se rearma el panel de filtros (sus opciones dependen de los demás) y la pestaña. */
RES.repintarFiltros = function () {
  var viejo = DR.$('.cp-filtros-panel');
  if (!viejo) return;
  var tmp = document.createElement('div');
  tmp.innerHTML = RES.filtrosHtml(RES.datos);
  var nuevo = tmp.firstChild;
  nuevo.style.opacity = 1;
  viejo.parentNode.replaceChild(nuevo, viejo);
  RES.enlazarFiltros(DR.$('#contenido'));
  RES.pintarTab();
};

RES.pintarTab = function () {
  var c = DR.$('#resCuerpo');
  if (!c) return;
  GRAFICO.ocultarTip();
  var fn = { tc: RES.tabTc, firmeza: RES.tabFirmeza, intervalo: RES.tabIntervalo }[RES.tab] || RES.tabTc;
  fn(c);
  DR.entrarPaneles('#resCuerpo');
};

RES.sinDatos = function (c, txt) {
  c.innerHTML = UI.panel('Sin datos', '', '<div class="vacio">' + txt + '</div>');
};

/* ============================================================ TABLA DINÁMICA GENÉRICA */
RES.NOMBRE_DIM = { fundo: 'Fundo', presentacion: 'Presentación', lote: 'Lote', diseno_cs: 'Diseño CS' };

/** Árbol por dimensiones: [{ etq, clave, nivel, ciclos, a, hijos }]. */
RES.arbol = function (ciclos, dims, nivel, prefijo) {
  nivel = nivel || 1; prefijo = prefijo || '';
  var d = dims[0], grupos = {};
  ciclos.forEach(function (c) { var v = c[d] === null || c[d] === undefined || c[d] === '' ? '(sin dato)' : String(c[d]); (grupos[v] = grupos[v] || []).push(c); });
  return Object.keys(grupos).sort(function (a, b) {
    if (a === '(sin dato)') return 1;
    if (b === '(sin dato)') return -1;
    return RES.natural(a, b);
  }).map(function (k) {
    var clave = prefijo + '|' + k;
    return { etq: (d === 'lote' && k !== '(sin dato)' ? 'Lote ' : '') + k, valor: k, dim: d, clave: clave, nivel: nivel, ciclos: grupos[k], a: RES.agregar(grupos[k]),
      hijos: dims.length > 1 ? RES.arbol(grupos[k], dims.slice(1), nivel + 1, clave) : [] };
  });
};

/** Filas visibles según lo abierto. conCiclos: el último nivel se abre a sus ciclos. */
RES.visibles = function (nodos, conCiclos, total) {
  var vis = [];
  var recorrer = function (lista) {
    lista.forEach(function (n) {
      var tiene = n.hijos.length || conCiclos;
      var k = RES.tab + n.clave, abierto = !!RES.abiertos[k];
      vis.push({ f: n.a, nivel: n.nivel, etq: n.etq, clave: k, hijos: tiene, abierto: abierto });
      if (!abierto) return;
      if (n.hijos.length) recorrer(n.hijos);
      else if (conCiclos) n.ciclos.slice().sort(function (a, b) { return a.fecha < b.fecha ? 1 : (a.fecha > b.fecha ? -1 : RES.natural(b.codigo, a.codigo)); }).forEach(function (c) {
        vis.push({ f: c, nivel: n.nivel + 1, ciclo: true, etq: c.codigo + ' · ' + RES.fechaTxt(c.fecha).substring(0, 5) + (c.placa ? ' · ' + c.placa : '') });
      });
    });
  };
  recorrer(nodos);
  vis.push({ f: total, nivel: 0, etq: 'Total general' });
  return vis;
};

/** Monta la tabla en #id. cols: [{ t, largo, r(f, v), fuerte }]. */
RES.montarPivot = function (id, nodos, total, cols, opc) {
  var caja = DR.$('#' + id), vis;
  var pintar = function () {
    var x = caja.firstChild ? caja.firstChild.scrollLeft : 0;
    vis = RES.visibles(nodos, opc.conCiclos, total);
    var admin = AT.esAdmin();
    var h = '<div class="tabla-cont piv"><table><thead><tr><th>' + DR.esc(opc.cabecera) + '</th>' +
      cols.map(function (c) { return '<th title="' + DR.esc(c.largo || c.t) + '">' + DR.esc(c.t) + '</th>'; }).join('') + '</tr></thead><tbody>';
    vis.forEach(function (v, i) {
      var clase = v.nivel === 0 ? 'fila-total' : 'piv-n' + Math.min(v.nivel, 4) + (v.hijos ? ' clicable' : '') + (v.ciclo ? ' piv-ciclo' : '');
      var flecha = v.hijos ? '<span class="piv-flecha' + (v.abierto ? ' abierta' : '') + '">' + DR.ICONOS.chevron + '</span>' : '<span class="piv-flecha"></span>';
      var accion = v.ciclo && admin && v.f.origen !== 'excel'
        ? '<button type="button" class="piv-borrar" data-borrar="1" title="Eliminar el ciclo ' + DR.esc(v.f.codigo) + '" aria-label="Eliminar el ciclo ' + DR.esc(v.f.codigo) + '">' + RES.ICONO_BORRAR + '</button>' : '';
      h += '<tr class="' + clase + '" data-piv="' + i + '"' + (v.nivel > 4 ? ' style="--sangria:' + v.nivel + '"' : '') + '><td class="piv-etq cp-n' + v.nivel + '">' + (v.nivel ? flecha : '') + DR.esc(v.etq) + accion + '</td>' +
        cols.map(function (c) { var val = c.r(v.f, v); return '<td class="num">' + (c.fuerte ? '<b>' + val + '</b>' : val) + '</td>'; }).join('') + '</tr>';
    });
    caja.innerHTML = h + '</tbody></table></div>';
    caja.firstChild.scrollLeft = x;
    DR.$$('tr[data-piv]', caja).forEach(function (tr) {
      tr.onclick = function (ev) {
        var v = vis[Number(this.getAttribute('data-piv'))];
        if (ev.target.closest('[data-borrar]')) { RES.confirmarEliminar(v.f); return; }
        if (!v.hijos) return;
        RES.abiertos[v.clave] = !RES.abiertos[v.clave];
        pintar();
      };
    });
  };
  pintar();
  var abrirTodo = function (lista) { lista.forEach(function (n) { if (n.hijos.length) { RES.abiertos[RES.tab + n.clave] = true; abrirTodo(n.hijos); } }); };
  DR.$('#' + id + 'Abrir').onclick = function () { abrirTodo(nodos); pintar(); };
  DR.$('#' + id + 'Cerrar').onclick = function () {
    Object.keys(RES.abiertos).forEach(function (k) { if (k.indexOf(RES.tab + '|') === 0) delete RES.abiertos[k]; });
    pintar();
  };
  DR.$('#' + id + 'Copiar').onclick = function () {
    var c = RES.copiaTabla(vis, cols, opc.cabecera, opc.titulo);
    UI.copiarHtml(c.html, c.texto).then(function () { DR.toast('Tabla copiada tal como está abierta. Pégala en el correo de Outlook (Ctrl+V).'); })
      .catch(function () { DR.toast('No se pudo copiar la tabla.', 'error'); });
  };
};

RES.barraPivot = function (id, extra) {
  return '<div class="piv-barra"><button type="button" class="btn sec chico" id="' + id + 'Abrir">Expandir todo</button>' +
    '<button type="button" class="btn sec chico" id="' + id + 'Cerrar">Contraer todo</button>' + (extra || '') +
    '<button type="button" class="btn verde chico" id="' + id + 'Copiar">' + RES.ICONO_COPIAR + '<span>Copiar tabla</span></button></div>' +
    '<div id="' + id + '"></div>';
};

/** Tabla con estilos en línea (Outlook ignora las hojas de estilo). vis: filas {nivel, etq, f}. */
RES.copiaTabla = function (vis, cols, cabecera, titulo) {
  var fuente = 'font-family:Calibri,Arial,sans-serif;font-size:10pt;';
  var celda = 'border:1px solid #D9CFC4;padding:4px 8px;white-space:nowrap;' + fuente;
  var encabezados = [cabecera].concat(cols.map(function (c) { return c.largo || c.t; }));
  titulo = titulo + ' · ' + RES.filtroTxt();
  var h = '<p style="' + fuente + 'font-size:11pt;font-weight:bold;color:#3B3129;margin:0 0 6px">' + DR.esc(titulo) + '</p>' +
    '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;' + fuente + '"><tr>' +
    encabezados.map(function (t, i) {
      return '<th style="' + celda + 'background:#3B3129;color:#FFFFFF;font-weight:bold;text-align:' + (i ? 'right' : 'left') + '">' + DR.esc(t) + '</th>';
    }).join('') + '</tr>';
  var texto = titulo + '\n' + encabezados.join('\t') + '\n';
  var limpio = function (s) { return String(s).replace(/<[^>]+>/g, ''); };
  vis.forEach(function (v) {
    var fondo = v.nivel === 0 ? '#FBEBDD' : (v.nivel === 1 ? '#F3EDE6' : '#FFFFFF');
    var estilo = celda + (v.nivel <= 1 ? 'font-weight:bold;' : '') + (v.nivel === 0 ? 'border-top:2px solid #EF7C3B;' : '') + 'background:' + fondo + ';';
    h += '<tr><td style="' + estilo + 'padding-left:' + (8 + Math.max(v.nivel - 1, 0) * 15) + 'px">' + DR.esc(v.etq) + '</td>' +
      cols.map(function (c) { return '<td style="' + estilo + 'text-align:right;' + (c.fuerte ? 'font-weight:bold;' : '') + '">' + limpio(c.r(v.f, v)) + '</td>'; }).join('') + '</tr>';
    texto += [new Array(Math.max(v.nivel - 1, 0) + 1).join('  ') + v.etq].concat(cols.map(function (c) { return limpio(c.r(v.f, v)); })).join('\t') + '\n';
  });
  return { html: h + '</table>', texto: texto };
};

/* ============================================================ PESTAÑA «TC CAMPO-PLANTA» */
RES.tabTc = function (c) {
  var ciclos = RES.filtrar(RES.datos);
  var guia = CAPTURA.guia([
    'Arriba eliges semana, fechas, fundo, presentación, diseño de C. Sombra o lote; todo lo de abajo se recalcula.',
    'La tabla se abre por niveles: toca un fundo, luego una presentación y un lote para ver sus ciclos.',
    'Cada tramo es el promedio en min:seg; el T. ciclo va en min:seg y en horas. «Copiar tabla» la deja lista para Outlook.'
  ]);
  if (!ciclos.length) { c.innerHTML = guia; c.innerHTML += UI.panel('Sin ciclos', '', '<div class="vacio">No hay ciclos cerrados con estos filtros.</div>'); return; }
  var total = RES.agregar(ciclos), t = total.t_ciclo_total;
  var tramos = CAMPOS_CP.map(function (x) { return { t: x.titulo, espera: x.espera, v: total[x.clave] }; }).filter(function (x) { return x.v !== null; });

  // Mapa: un dato por lote (fundo|lote).
  var porLote = {};
  RES.arbol(ciclos, ['fundo', 'lote']).forEach(function (f) {
    f.hijos.forEach(function (l) { if (l.a.t_ciclo_total !== null) porLote[f.valor + '|' + l.valor] = { n: l.a.n, t: l.a.t_ciclo_total, f: l.a.firmeza_pct }; });
  });

  c.innerHTML = guia +
    '<div class="kpis">' +
      UI.kpi('T. ciclo promedio', t === null ? '—' : UI.mmss(t) + '<small>min:seg</small>', t === null ? '' : RES.horas(t) + ' horas', '#76B729') +
      UI.kpi('Muestras', DR.num(total.n), total.nf ? total.nf + ' con % firmeza · ' + RES.pct(total.firmeza_pct) + ' promedio' : 'Sin % firmeza registrada', '#0097CE') +
    '</div>' +
    '<section class="panel entra res-tramos"><h2>Minutos por tramo</h2><div class="sub">Promedio de cada tramo, de la cosecha hasta el túnel · ' + DR.esc(RES.filtroTxt()) + '. Las filas tenues son esperas.</div>' +
      UI.barrasTramos(tramos, true) + '</section>' +
    MAPA.panelHtml(RES.filtroTxt(), t) +
    UI.panel('TC Campo-Planta', ciclos.length + ' ciclo(s) · tiempos en min:seg · toca una fila para abrirla' + (AT.esAdmin() ? ' (en un ciclo puedes eliminarlo)' : ''),
      RES.barraPivot('pivTc', '<label class="cp-check"><input type="checkbox" id="pivTcDiseno"' + (RES.porDiseno ? ' checked' : '') + '><span>Separar por diseño CS</span></label>'));

  UI.animarBarrasTramos(c);
  MAPA.montar(porLote, t, RES.f.fundo, RES.filtroTxt(), function (fundo, lote) {
    RES.f.fundo = fundo; RES.f.lote = lote; RES.abiertos = {};
    RES.repintarFiltros();
    DR.toast('Filtrado por ' + fundo + ' · Lote ' + lote + '.', 'info');
  });

  var dims = RES.porDiseno ? ['fundo', 'presentacion', 'diseno_cs', 'lote'] : ['fundo', 'presentacion', 'lote'];
  var cols = [{ t: 'N° muestras', r: function (f, v) { return v && v.ciclo ? '' : DR.num(f.n); } }]
    .concat(CAMPOS_CP.map(function (x) { return { t: x.corto, largo: x.titulo, r: function (f) { return UI.mmss(f[x.clave]); } }; }))
    .concat([
      { t: 'T. ciclo', largo: 'T. ciclo (min:seg)', fuerte: true, r: function (f) { return UI.mmss(f.t_ciclo_total); } },
      { t: 'T. ciclo (h)', largo: 'T. ciclo (horas)', r: function (f) { return RES.horas(f.t_ciclo_total); } }
    ]);
  total = Object.assign({}, total);
  RES.montarPivot('pivTc', RES.arbol(ciclos, dims), total, cols, {
    conCiclos: true, cabecera: dims.map(function (d) { return RES.NOMBRE_DIM[d]; }).join(' › ') + ' › ciclo', titulo: 'TC Campo-Planta (promedio en min:seg)' });
  DR.$('#pivTcDiseno').onchange = function () { RES.porDiseno = this.checked; RES.pintarTab(); };
};

/* ============================================================ PESTAÑA «LOTE-FIRMEZA» */
RES.conFirmeza = function () { return RES.filtrar(RES.datos).filter(function (c) { return RES.num(c.firmeza_pct) !== null; }); };

RES.tabFirmeza = function (c) {
  var ciclos = RES.conFirmeza();
  var guia = CAPTURA.guia([
    'Solo cuentan los ciclos que ya tienen <b>% firmeza</b> (se registra desde Captura, en la tarjeta del ciclo).',
    'Toca un fundo para abrir el diseño de C. Sombra, luego la presentación y el lote.',
    'Compara el T. ciclo (min:seg y horas) con el % de firmeza promedio de cada grupo.'
  ]);
  if (!ciclos.length) { c.innerHTML = guia + UI.panel('Sin firmeza', '', '<div class="vacio">Ningún ciclo con estos filtros tiene % firmeza registrada.</div>'); return; }
  var total = RES.agregar(ciclos);
  c.innerHTML = guia +
    '<div class="kpis">' +
      UI.kpi('% firmeza promedio', RES.pct(total.firmeza_pct), total.n + ' muestra(s)', '#0097CE') +
      UI.kpi('T. ciclo promedio', UI.mmss(total.t_ciclo_total) + '<small>min:seg</small>', RES.horas(total.t_ciclo_total) + ' horas', '#76B729') +
    '</div>' +
    UI.panel('Lote-Firmeza', ciclos.length + ' ciclo(s) con % firmeza · Fundo › Diseño CS › Presentación › Lote', RES.barraPivot('pivFz'));
  var cols = [
    { t: 'N° muestras', r: function (f) { return DR.num(f.n); } },
    { t: 'T. ciclo', largo: 'T. ciclo (min:seg)', r: function (f) { return UI.mmss(f.t_ciclo_total); } },
    { t: 'T. ciclo (h)', largo: 'T. ciclo (horas)', r: function (f) { return RES.horas(f.t_ciclo_total); } },
    { t: '% firmeza', largo: '% firmeza promedio', fuerte: true, r: function (f) { return RES.pct(f.firmeza_pct); } }
  ];
  RES.montarPivot('pivFz', RES.arbol(ciclos, ['fundo', 'diseno_cs', 'presentacion', 'lote']), total, cols, {
    conCiclos: false, cabecera: 'Fundo › Diseño CS › Presentación › Lote', titulo: 'Lote-Firmeza' });
};

/* ============================================================ PESTAÑA «INTERVALO T-%FIRMEZA» */
/** Intervalos de T. ciclo en horas: <1.2, [1.2,1.4) … [3.6,3.8), ≥3.8 (en milésimas de hora para no fallar por decimales). */
RES.INTERVALOS = (function () {
  var l = [{ id: 0, etq: '<1.2', desde: null, hasta: 1200 }];
  for (var a = 1200; a < 3800; a += 200) l.push({ id: l.length, etq: (a / 1000).toFixed(1) + '–' + ((a + 200) / 1000).toFixed(1), desde: a, hasta: a + 200 });
  l.push({ id: l.length, etq: '>3.8', desde: 3800, hasta: null });
  return l;
})();
RES.intervaloDe = function (min) {
  var mh = Math.round(Number(min) / 60 * 1000);
  if (mh < 1200) return 0;
  if (mh >= 3800) return RES.INTERVALOS.length - 1;
  return 1 + Math.floor((mh - 1200) / 200);
};

RES.tabIntervalo = function (c) {
  var ciclos = RES.conFirmeza().filter(function (x) { return RES.num(x.t_ciclo_total) !== null; });
  var guia = CAPTURA.guia([
    'Agrupa los ciclos con % firmeza según cuánto duró el ciclo, en tramos de 0.2 horas (12 minutos).',
    'Arriba, cuántas muestras cayeron en cada intervalo; abajo, su % de firmeza promedio.',
    'Toca una columna del gráfico para ver sus números. La tabla tiene el mismo detalle.'
  ]);
  if (!ciclos.length) { c.innerHTML = guia + UI.panel('Sin firmeza', '', '<div class="vacio">Ningún ciclo con estos filtros tiene % firmeza registrada.</div>'); return; }
  var bins = RES.INTERVALOS.map(function (b) { return { b: b, ciclos: [] }; });
  ciclos.forEach(function (x) { bins[RES.intervaloDe(x.t_ciclo_total)].ciclos.push(x); });
  bins.forEach(function (x) { x.a = RES.agregar(x.ciclos); });
  var total = RES.agregar(ciclos);

  var filas = bins.map(function (x) { return { etq: x.b.etq, a: x.a }; });
  var tabla = '<div class="tabla-cont piv"><table><thead><tr><th>T. ciclo (h)</th><th>N° de muestras</th><th>% firmeza promedio</th></tr></thead><tbody>' +
    filas.map(function (x) {
      return '<tr class="piv-n1"><td class="piv-etq">' + DR.esc(x.etq) + '</td><td class="num">' + (x.a.n ? DR.num(x.a.n) : '—') + '</td><td class="num">' + (x.a.n ? RES.pct(x.a.firmeza_pct) : '—') + '</td></tr>';
    }).join('') +
    '<tr class="fila-total"><td class="piv-etq">Total general</td><td class="num">' + DR.num(total.n) + '</td><td class="num"><b>' + RES.pct(total.firmeza_pct) + '</b></td></tr></tbody></table></div>';

  c.innerHTML = guia +
    UI.panel('Muestras y % firmeza por intervalo de T. ciclo', ciclos.length + ' ciclo(s) con % firmeza · ' + RES.filtroTxt(),
      '<div id="grFirmeza" class="cp-grafico"></div>') +
    UI.panel('Intervalo T-%Firmeza', 'Intervalos de 0.2 h: cada uno incluye su inicio y no su final',
      '<div class="piv-barra"><button type="button" class="btn verde chico" id="intCopiar">' + RES.ICONO_COPIAR + '<span>Copiar tabla</span></button></div>' + tabla);

  GRAFICO_FZ.montar(DR.$('#grFirmeza'), bins.map(function (x) {
    return { etq: x.b.etq, n: x.a.n, f: x.a.n ? x.a.firmeza_pct : null, t: x.a.t_ciclo_total };
  }));
  DR.$('#intCopiar').onclick = function () {
    var vis = filas.map(function (x) { return { nivel: 1, etq: x.etq, f: x.a }; }).concat([{ nivel: 0, etq: 'Total general', f: total }]);
    var cols = [{ t: 'N° de muestras', r: function (f) { return f.n ? DR.num(f.n) : '—'; } }, { t: '% firmeza promedio', fuerte: true, r: function (f) { return f.n ? RES.pct(f.firmeza_pct) : '—'; } }];
    var cp = RES.copiaTabla(vis, cols, 'T. ciclo (h)', 'Intervalo T-%Firmeza');
    UI.copiarHtml(cp.html, cp.texto).then(function () { DR.toast('Tabla copiada. Pégala en el correo de Outlook (Ctrl+V).'); })
      .catch(function () { DR.toast('No se pudo copiar la tabla.', 'error'); });
  };
};

/* ============================================================ ELIMINAR UN CICLO (solo admin → papelera) */
RES.confirmarEliminar = function (fila) {
  if (!fila || !AT.esAdmin() || fila.origen === 'excel') return;
  var sub = [fila.fundo, fila.lote ? 'Lote ' + fila.lote : '', RES.fechaTxt(fila.fecha), fila.placa].filter(Boolean).map(DR.esc).join(' · ');
  UI.abrirHoja('<div class="asa"></div>' +
    '<div class="res-estado" style="color:#FFA3A3">' + DR.ICONOS.alerta + '<span>Eliminar ciclo</span></div>' +
    '<div class="res-nombre">' + DR.esc(fila.codigo) + '</div><div class="res-dni">' + sub + '</div>' +
    '<div class="aviso" style="margin-top:14px">T. ciclo: <b>' + UI.mmss(fila.t_ciclo_total) + ' min:seg</b>' + (RES.num(fila.firmeza_pct) !== null ? ' · firmeza ' + RES.pct(fila.firmeza_pct) : '') +
    '. Se mueve a la <b>papelera</b>: deja de contar en el resumen y en Google Sheets.</div>' +
    '<div class="campo" style="margin-top:14px"><label for="inpMotivoRes">Motivo</label><input id="inpMotivoRes" value="Dato de prueba" autocomplete="off"></div>' +
    '<div class="acciones"><button type="button" class="btn sec" id="btnCancelarEliminarRes" style="flex:1">Cancelar</button>' +
    '<button type="button" class="btn btn-rojo" id="btnSiEliminarRes" style="flex:1">Mover a la papelera</button></div>');
  DR.$('#btnCancelarEliminarRes').onclick = UI.cerrarHoja;
  DR.$('#btnSiEliminarRes').onclick = function () {
    var btn = this;
    btn.disabled = true;
    AT.rpc('rpc_eliminar_ciclo_cp', { p_codigo: fila.codigo, p_motivo: DR.$('#inpMotivoRes').value }).then(function () {
      UI.cerrarHoja();
      DR.toast('Ciclo ' + fila.codigo + ' movido a la papelera. Promedios actualizados.');
      return RES.refrescar();
    }).catch(function (e) { btn.disabled = false; DR.toast(e.message, 'error'); });
  };
};
