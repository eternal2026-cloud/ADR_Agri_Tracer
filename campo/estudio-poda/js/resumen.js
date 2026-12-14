/* ============================================================================
 * resumen.js — RESUMEN DEL ESTUDIO DE PODADOR
 * Resultados por podador (cada persona pesa igual): tiempo productivo,
 * distribución de la jornada, diagrama bimanual por herramienta (bim-resumen.js),
 * REBA con tarjetas por podador (filtro al tocar, como en Power BI) y la encuesta.
 * Desde aquí se exportan el Excel, el PDF y los Excel del bimanual (bim-reporte.js).
 * Copia de campo/estudio-top/js/resumen.js sin estándares, ergonomía ni envases.
 * ==========================================================================*/
var RES = { D: null, A: null, base: null, claveBase: '', rebaSel: '', rebaNivel: null };

/** «Exigencia por segmento corporal» oculta, como en TOP (el cálculo se conserva). */
RES.MOSTRAR_SEGMENTOS = false;
/** Tarjetas REBA que se ven sin filtro (las de mayor riesgo). */
RES.REBA_TOP = 6;

RES.filtro = function () {
  var f = TOP.leer('filtro', null);
  if (!f) f = { desde: TOP.localDe(new Date(Date.now() - 90 * 86400000)).substring(0, 10), hasta: '', fundo: '' };
  return f;
};

RES.opcion = function (v, t, sel) { return '<option value="' + DR.esc(v) + '"' + (sel === v ? ' selected' : '') + '>' + DR.esc(t) + '</option>'; };

RES.pintar = function (cont) {
  var f = RES.filtro();
  TOP.cargarCatalogos().then(function () {
    cont.innerHTML = '<div class="vista">' + UI.encabezado('Ingeniería · Campo › Estudio Poda', 'Resumen del estudio',
      'Tiempos, diagrama bimanual, REBA y encuesta del podador de arándano.',
      '<div class="acciones" style="margin-top:0"><button type="button" class="btn sec chico" id="btnExcel">Excel</button>' +
      '<button type="button" class="btn azul chico" id="btnPdf">Informe PDF</button></div>') +
      '<section class="panel entra"><div class="form" id="frmFiltro">' +
      '<div class="campo"><label>Desde</label><input type="date" data-campo="desde" value="' + DR.esc(f.desde) + '"></div>' +
      '<div class="campo"><label>Hasta</label><input type="date" data-campo="hasta" value="' + DR.esc(f.hasta) + '"></div>' +
      '<div class="campo"><label>Fundo</label><select data-campo="fundo">' + RES.opcion('', 'Todos', f.fundo) +
        TOP.misFundos().map(function (x) { return RES.opcion(x, x, f.fundo); }).join('') + '</select></div>' +
      '<div class="campo"><label>Herramienta</label><select data-campo="herramienta">' + RES.opcion('', 'Todas', f.herramienta || '') +
        TOP.HERRAMIENTAS.map(function (h) { return RES.opcion(h.k, h.n + '.- ' + h.t, f.herramienta); }).join('') + '</select></div>' +
      '<div class="campo"><label>Rendimiento</label><select data-campo="rendimiento">' + RES.opcion('', 'Todos', f.rendimiento || '') +
        TOP.RENDIMIENTO.map(function (r) { return RES.opcion(r[0], r[1] + ' · ' + r[2], f.rendimiento); }).join('') + '</select></div>' +
      '<div class="campo"><label>Semana</label><select data-campo="semana" data-dinamico><option value="">Todas</option></select></div>' +
      '<div class="campo"><label>SUPERVISOR</label><select data-campo="supervisor" data-dinamico><option value="">Todos</option></select></div>' +
      '<div class="campo"><label>Podador</label><select data-campo="podador" data-dinamico><option value="">Todos</option></select></div>' +
      '</div></section><div id="resCuerpo"><div class="vacio">Cargando información…</div></div></div>';
    DR.entrarPaneles('#contenido');
    DR.$$('#frmFiltro [data-campo]').forEach(function (el) {
      el.onchange = function () {
        var nf = UI.leerForm('frmFiltro');
        f = nf;
        TOP.escribir('filtro', nf);
        RES.rebaSel = ''; RES.rebaNivel = null;
        RES.cargar(nf);
      };
    });
    DR.$('#btnExcel').onclick = function () { RES.exportar('excel', this); };
    DR.$('#btnPdf').onclick = function () { RES.exportar('pdf', this); };
    RES.cargar(f);
  }).catch(function (e) { UI.error(cont, e); });
};

RES.exportar = function (tipo, btn) {
  if (!RES.D) return;
  btn.classList.add('cargando');
  var pr = tipo === 'excel' ? REPORTE.excel(RES.D, RES.A) : (tipo === 'pdf' ? REPORTE.pdf(RES.D, RES.A) : Promise.resolve(BIMREP.descargar(tipo, RES.D)));
  pr.catch(function (e) { DR.toast(e.message, 'error'); })
    .then(function () { btn.classList.remove('cargando'); });
};

/** Desde, Hasta y Fundo van al servidor; Semana, Supervisor, Podador, Herramienta y Rendimiento se filtran aquí. */
RES.cargar = function (f) {
  var c = DR.$('#resCuerpo');
  var clave = [f.desde, f.hasta, f.fundo].join('|');
  var enCache = RES.base && RES.claveBase === clave;
  if (!enCache) c.innerHTML = '<div class="vacio">Cargando información…</div>';
  var pr = enCache ? Promise.resolve(RES.base) : TOP.cargarDatos(f);
  pr.then(function (base) {
    RES.base = base; RES.claveBase = clave;
    RES.llenarOpciones(base, f);
    RES.D = TOP.filtrarDatos(base, f);
    RES.D.filtro = f;
    RES.A = TOP.analizar(RES.D);
    RES.dibujar(c, RES.D, RES.A, f);
  }).catch(function (e) { UI.error(c, e); });
};

/** Semanas, supervisores y podadores que existen en el rango cargado. */
RES.llenarOpciones = function (base, f) {
  var sem = {}, sup = {}, cos = {};
  base.evals.forEach(function (e) {
    sem[TOP.semanaDe(e.fecha)] = true;
    if (e.supervisor) sup[e.supervisor] = true;
    cos[TOP.claveCos(e)] = e.podador || '—';
  });
  var llenar = function (campo, todos, ops) {
    var sel = DR.$('#frmFiltro [data-campo="' + campo + '"]');
    if (!sel) return;
    var actual = f[campo] || '';
    if (actual && !ops.some(function (o) { return o[0] === actual; })) ops.unshift([actual, actual]);
    sel.innerHTML = RES.opcion('', todos, actual) + ops.map(function (o) { return RES.opcion(o[0], o[1], actual); }).join('');
  };
  llenar('semana', 'Todas', Object.keys(sem).filter(Boolean).sort().reverse().map(function (s) { return [s, TOP.semanaTxt(s)]; }));
  llenar('supervisor', 'Todos', Object.keys(sup).sort(function (a, b) { return a.localeCompare(b, 'es'); }).map(function (l) { return [l, l]; }));
  llenar('podador', 'Todos', Object.keys(cos).sort(function (a, b) { return cos[a].localeCompare(cos[b], 'es'); }).map(function (k) { return [k, cos[k]]; }));
};

/** Barras horizontales (segundos o %) con el estilo de ciclos/js/grafico.js. */
RES.barras = function (items) {
  var max = items.reduce(function (m, i) { return Math.max(m, i.valor || 0, i.marca || 0); }, 0) * 1.05 || 1;
  if (items.some(function (i) { return i.max; })) max = items[0].max;
  return '<div class="gf-barras">' + items.map(function (it) {
    return '<div class="gf-fila' + (it.clic ? ' res-clic' : '') + '"' + (it.clic ? ' ' + it.clic : '') + '><div class="gf-nombre">' + DR.esc(it.etq) + (it.sub ? '<small>' + DR.esc(it.sub) + '</small>' : '') + '</div>' +
      '<div class="gf-pista">' + (it.marca ? '<span class="gf-meta" style="left:' + (it.marca / max * 100).toFixed(1) + '%"></span>' : '') +
      '<span class="gf-barra" style="width:' + Math.min(100, (it.valor || 0) / max * 100).toFixed(1) + '%;background:' + (it.color || 'linear-gradient(90deg,#0097CE,#76B729)') + '"></span></div>' +
      '<div class="gf-cifra">' + (it.texto || TOP.seg(it.valor)) + '</div></div>';
  }).join('') + '</div>';
};

RES.pct = function (v) { return v === null || v === undefined ? '—' : DR.num(v, 0) + '%'; };

RES.dibujar = function (c, D, A, f) {
  if (!D.evals.length) { c.innerHTML = '<div class="panel entra"><div class="vacio">No hay evaluaciones de poda para este filtro.</div></div>'; DR.entrarPaneles('#resCuerpo'); return; }
  var K = A.kpi, nvReba = K.reba === null ? null : TOP.rebaNivel(K.reba);
  var nMuestras = (D.muestras || []).filter(function (m) { return !m.descartada; }).length;
  var h = '<div class="kpis entra">' +
    UI.kpi('Podadores', DR.num(A.porCos.length), D.evals.length + ' evaluaciones', '#0097CE') +
    UI.kpi('Tiempo productivo', K.prod === null ? '—' : DR.num(K.prod, 0) + '<small>%</small>',
      K.prod === null ? 'sin jornadas medidas' : 'promedio de ' + K.nProd + ' podadores' + (K.espera ? ' · ' + DR.num(K.espera, 0) + '% en esperas' : ''), '#76B729') +
    UI.kpi('Muestras bimanuales', DR.num(nMuestras), nMuestras ? 'sin contar las descartadas' : 'aún no hay muestras', '#A27BD6') +
    UI.kpi('REBA promedio', K.reba === null ? '—' : DR.num(K.reba, 1),
      K.reba === null ? 'sin evaluaciones' : '<b style="color:' + TOP.RIESGOS[nvReba].c + '">' + TOP.RIESGOS[nvReba].t + '</b> · ' + DR.esc(TOP.RIESGOS[nvReba].accion), '#E5484D') +
    '</div>';

  // 1. Tiempo por actividad: promedio del tiempo acumulado por jornada.
  var acts = A.actividades.filter(function (x) { return x.n; });
  h += UI.panel('Tiempo por actividad', 'Promedio del tiempo acumulado por jornada en cada actividad (suma de todos sus registros del día).',
    acts.length ? RES.barras(acts.map(function (x) {
      return { etq: x.actividad.nombre, sub: x.n + ' registros · ' + x.nJornadas + ' jornada' + (x.nJornadas === 1 ? '' : 's') + ' · ' + TOP.CLASES[x.actividad.clase].t +
          (x.nMac ? ' · ' + x.macetas + ' macetas · ' + TOP.seg(x.segMaceta) + ' por maceta' : ''),
        valor: x.acum, color: TOP.CLASES[x.actividad.clase].c, texto: TOP.seg(x.acum) + ' <small>prom.</small>' };
    })) : '<div class="vacio">Aún no hay registros de tiempo cerrados.</div>');

  // 2. Distribución de la jornada.
  h += UI.panel('¿En qué se va la jornada del podador?', 'Promedio por jornada evaluada. Lo naranja es tiempo que se debería eliminar o reducir.',
    A.jornadas.length ? '<div class="top-apilada">' + A.clases.filter(function (x) { return x.pct; }).map(function (x) {
      return '<span style="width:' + x.pct.toFixed(2) + '%;background:' + TOP.CLASES[x.clase].c + '" title="' + DR.esc(TOP.CLASES[x.clase].t) + '">' + (x.pct >= 9 ? DR.num(x.pct, 0) + '%' : '') + '</span>';
    }).join('') + '</div><div class="top-leyenda">' + A.clases.map(function (x) {
      return '<div><span class="top-punto" style="background:' + TOP.CLASES[x.clase].c + '"></span><b>' + DR.esc(TOP.CLASES[x.clase].t) + '</b> ' +
        DR.num(x.pct, 1) + '% · ' + TOP.segTexto(x.promJornada) + ' por jornada<small>' + DR.esc(TOP.CLASES[x.clase].d) + '</small></div>';
    }).join('') + '</div>' : '<div class="vacio">Sin jornadas medidas.</div>');

  // 3. Diagrama bimanual por herramienta (bim-resumen.js) y sus descargas (bim-reporte.js).
  h += '<section class="panel entra"><div class="panel-cab"><h2>Diagrama bimanual</h2>' +
    '<div class="acciones" style="margin-top:0"><button type="button" class="btn sec chico" data-bimrep="muestra">Excel por muestra</button>' +
    '<button type="button" class="btn sec chico" data-bimrep="general">Excel general</button></div></div><div id="resBim"></div></section>';

  // 4. REBA por podador.
  if (A.reba.n) h += '<section class="panel entra" id="panelReba">' + RES.rebaHtml(A, f) + '</section>';

  if (A.enc.n || A.enc.noAcepto) h += RES.panelEncuesta(A.enc);

  h += UI.panel('Evaluaciones incluidas', '', UI.tabla([
    { t: 'Código', k: 'codigo' }, { t: 'Fecha', r: function (e) { return TOP.fecha(e.fecha); } },
    { t: 'Semana', r: function (e) { return Number(TOP.semanaDe(e.fecha).substring(6)) || '—'; } }, { t: 'Podador', k: 'podador' },
    { t: 'Fundo', k: 'fundo' }, { t: 'Lote', k: 'lote' }, { t: 'Herramienta', r: function (e) { return DR.esc(TOP.herrLista(e.herramientas)); } },
    { t: 'Campañas', r: function (e) { return e.campana === null || e.campana === undefined ? '—' : e.campana; } },
    { t: 'Rend.', r: function (e) { return DR.esc(e.rendimiento || '—'); } }, { t: 'Supervisor', k: 'supervisor' }
  ], D.evals.map(function (e) { e._clic = true; return e; })));
  c.innerHTML = h;
  DR.entrarPaneles('#resCuerpo');
  BIMRES.pintar(DR.$('#resBim'), D);
  DR.$$('[data-bimrep]', c).forEach(function (b) { b.onclick = function () { RES.exportar(b.getAttribute('data-bimrep'), b); }; });
  FOTOS.pintar(c);
  RES.enlazarReba();
  DR.$$('tr[data-clic]', c).forEach(function (tr, i) { tr.onclick = function () { location.hash = '#evaluar/' + D.evals[i].id; }; });
};

RES.contar = function (l) {
  var n = {};
  l.forEach(function (t) { t = String(t).trim(); if (t) n[t] = (n[t] || 0) + 1; });
  return Object.keys(n).map(function (t) { return { t: t, n: n[t] }; }).sort(function (a, b) { return b.n - a.n; });
};

/* ------------------------------------------------ REBA por podador (filtro al tocar) */
RES.figSeg = function (s) {
  return '<div class="res-reba-fig">' + (s.seg.img ? '<img src="' + s.seg.img + '" alt="' + DR.esc(s.t) + '">' : (s.seg.svg === 'brazo' ? TOP.svgBrazo() : '')) + '</div>';
};
RES.chipReba = function (v) {
  if (v === null || v === undefined) return '';
  var nv = TOP.rebaNivel(v);
  return '<span class="top-reba-chip" style="background:' + TOP.RIESGOS[nv].c + '">' + DR.num(v, 1) + ' · ' + TOP.RIESGOS[nv].t + '</span>';
};

/** Promedio REBA de los podadores con una familia de herramienta (TIJERA / TIJERON) en su evaluación. */
RES.rebaFamilia = function (cos, fam) {
  var porC = [];
  cos.forEach(function (c) {
    var v = c.reba.filter(function (r) {
      var e = c.evals.filter(function (x) { return x.id === r.evaluacion_id; })[0];
      return e && (e.herramientas || []).map(TOP.familia).indexOf(fam) > -1;
    }).map(function (r) { return r.puntaje_final; });
    if (v.length) porC.push(TOP.prom(v));
  });
  return TOP.prom(porC);
};

RES.rebaHtml = function (A, f) {
  var cos = A.porCos.filter(function (c) { return c.rebaProm !== null; }), n = cos.length;
  var h = '<h2>Riesgo ergonómico REBA</h2><div class="sub">' + n + ' podadores · ' + A.reba.n + ' posturas. Cada podador cuenta con el promedio de sus posturas.</div>' +
    '<div class="res-reba-prom"><div><span class="res-mini">Promedio' + (f.herramienta ? ' · ' + DR.esc(TOP.herrTxt(f.herramienta)) : '') + '</span>' + RES.chipReba(A.kpi.reba) + '</div>' +
    (!f.herramienta ? [['TIJERA', 'Con tijera'], ['TIJERON', 'Con tijerón']].map(function (p) {
      var v = RES.rebaFamilia(cos, p[0]); return v === null ? '' : '<div><span class="res-mini">' + p[1] + '</span>' + RES.chipReba(v) + '</div>';
    }).join('') : '') + '</div>' +
    RES.barras(TOP.RIESGOS.map(function (r, i) {
      var v = A.reba.nivelesCos[i];
      return { etq: r.t, sub: r.accion + (v ? ' · ' + (RES.rebaNivel === i ? 'ocultar' : 'ver') + ' podadores ' + (RES.rebaNivel === i ? '▲' : '▼') : ''), valor: v, color: r.c,
        clic: v ? 'data-nivel="' + i + '"' : '', texto: v + ' <small>(' + DR.num(n ? v / n * 100 : 0, 0) + '%)</small>' };
    }));
  if (RES.rebaNivel !== null) {
    var delNivel = cos.filter(function (c) { return c.rebaNivel === RES.rebaNivel; });
    h += '<div class="res-nivel-lista"><div class="res-mini">Podadores en riesgo ' + TOP.RIESGOS[RES.rebaNivel].t.toLowerCase() + '</div>' +
      delNivel.map(function (c) {
        return '<button type="button" class="res-nombre' + (RES.rebaSel === c.clave ? ' activo' : '') + '" data-cos="' + DR.esc(c.clave) + '">' + DR.esc(c.nombre) +
          ' <small>' + DR.num(c.rebaProm, 1) + '</small></button>';
      }).join('') + '</div>';
  }

  // Selector de nombres (como un segmentador de Power BI) y tarjetas.
  var sel = cos.filter(function (c) { return c.clave === RES.rebaSel; })[0];
  h += '<div class="sep-titulo">Postura con mayor riesgo por podador</div><div class="res-nombres">' + cos.map(function (c) {
    return '<button type="button" class="res-nombre' + (sel === c ? ' activo' : '') + '" data-cos="' + DR.esc(c.clave) + '">' + DR.esc(c.nombre) + '</button>';
  }).join('') + (sel ? '<button type="button" class="res-nombre res-limpiar" data-cos="">✕ Ver todos</button>' : '') + '</div>';
  if (sel) {
    // Una tarjeta por cada parte del cuerpo en riesgo de la persona elegida.
    h += '<div class="res-reba-grid">' + sel.segmentos.slice(0, 4).map(function (s, i) {
      return '<div class="res-reba-card' + (i === 0 ? ' peor' : '') + '"><div class="res-reba-cab"><b>' + DR.esc(sel.nombre) + '</b>' + RES.chipReba(sel.rebaProm) + '</div>' +
        '<div class="res-reba-cuerpo">' + RES.figSeg(s) + '<div><div class="res-reba-parte">' + (i + 1) + '. ' + DR.esc(s.t) + '</div>' +
        '<div class="res-reba-desc">' + DR.esc(s.desc) + '</div><div class="res-mini">Exigencia ' + DR.num(s.relProm * 100, 0) + '% del máximo · ' +
        sel.reba.length + ' postura' + (sel.reba.length === 1 ? '' : 's') + '</div></div></div></div>';
    }).join('') + '</div>' + (sel.reba.some(function (r) { return (r.fotos || []).length; }) ?
      '<div class="res-mini" style="margin-top:10px">Fotos de las posturas</div>' + FOTOS.galeriaHtml(sel.reba.reduce(function (l, r) { return l.concat(r.fotos || []); }, []).slice(0, 9)) : '');
  } else {
    // Sin filtro: solo los de mayor riesgo; el resto se ve tocando su nombre.
    var top = cos.slice().sort(function (a, b) { return b.rebaProm - a.rebaProm; }).slice(0, RES.REBA_TOP);
    if (cos.length > RES.REBA_TOP) h += '<div class="res-mini" style="text-transform:none;letter-spacing:0">Se muestran los ' + RES.REBA_TOP + ' de mayor riesgo de ' + cos.length + '. Toca un nombre para ver a cualquier podador.</div>';
    h += '<div class="res-reba-grid">' + top.map(function (c) {
      var s = c.segmentos[0];
      return '<button type="button" class="res-reba-card" data-cos="' + DR.esc(c.clave) + '"><div class="res-reba-cab"><b>' + DR.esc(c.nombre) + '</b>' + RES.chipReba(c.rebaProm) + '</div>' +
        (s ? '<div class="res-reba-cuerpo">' + RES.figSeg(s) + '<div><div class="res-reba-parte">' + DR.esc(s.t) + '</div><div class="res-reba-desc">' + DR.esc(s.desc) + '</div>' +
          (c.segmentos[1] ? '<div class="res-mini">Luego: ' + DR.esc(c.segmentos[1].t) + (c.segmentos[2] ? ', ' + DR.esc(c.segmentos[2].t) : '') + '</div>' : '') + '</div></div>' : '') + '</button>';
    }).join('') + '</div>';
  }
  return h;
};

RES.enlazarReba = function () {
  var p = DR.$('#panelReba');
  if (!p) return;
  DR.$$('[data-cos]', p).forEach(function (b) {
    b.onclick = function () {
      var k = b.getAttribute('data-cos');
      RES.rebaSel = RES.rebaSel === k ? '' : k;
      RES.repintarReba();
    };
  });
  DR.$$('[data-nivel]', p).forEach(function (b) {
    b.onclick = function () {
      var i = Number(b.getAttribute('data-nivel'));
      RES.rebaNivel = RES.rebaNivel === i ? null : i;
      RES.repintarReba();
    };
  });
};
RES.repintarReba = function () {
  var p = DR.$('#panelReba');
  p.innerHTML = RES.rebaHtml(RES.A, RES.D.filtro || {});
  FOTOS.pintar(p);
  RES.enlazarReba();
};

/** Encuesta al podador: distribuciones, situaciones que quitan tiempo y respuestas abiertas. */
RES.panelEncuesta = function (E) {
  var barrasDist = function (l) {
    return RES.barras(l.map(function (o) { return { etq: o.t, valor: o.n, color: '#0097CE', texto: o.n + ' <small>(' + (E.n ? DR.num(o.n / E.n * 100, 0) : 0) + '%)</small>' }; }));
  };
  var lista = function (titulo, l) {
    if (!l.length) return '';
    return '<div class="sep-titulo">' + titulo + ' <small>(' + l.length + ')</small></div><div class="top-voces">' + l.map(function (x) {
      return '<div>«' + DR.esc(x.t) + '»<small>' + DR.esc(x.quien) + '</small></div>';
    }).join('') + '</div>';
  };
  return UI.panel('Encuesta al podador', E.n + ' encuestas respondidas' + (E.noAcepto ? ' · ' + E.noAcepto + ' no aceptaron' : '') +
    '. Lo que dicen los propios podadores sobre su método, sus herramientas, el tiempo perdido y sus trucos.',
    (E.factores.length ? '<div class="sep-titulo">¿Qué les quita más tiempo?</div>' +
      RES.barras(E.factores.map(function (f) {
        return { etq: f.t, sub: '1º ' + f.pos[0] + ' · 2º ' + f.pos[1] + ' · 3º ' + f.pos[2], valor: f.puntos, color: '#EF7C3B', texto: f.puntos + ' <small>pts</small>' };
      })) : '') +
    '<div class="grid-2"><div><div class="sep-titulo">Herramienta que utiliza</div>' + barrasDist(E.herramienta) + '</div>' +
    '<div><div class="sep-titulo">Experiencia</div>' + barrasDist(E.p1) + '</div>' +
    '<div><div class="sep-titulo">¿Hace algo distinto a la capacitación?</div>' + barrasDist(E.p4) + '</div>' +
    '<div><div class="sep-titulo">¿Con qué poda más fácil y rápido?</div>' + barrasDist(E.p5) + '</div>' +
    '<div><div class="sep-titulo">¿Cómo aprendió?</div>' + barrasDist(E.p9) + '</div></div>' +
    lista('Trucos para podar más rápido o con menos esfuerzo', E.trucos) +
    lista('Qué cambiarían en las herramientas o las indicaciones', E.mejoras) +
    lista('Qué hacen distinto a lo enseñado', E.distinto) +
    lista('Cañas delgadas o gruesas: cómo empiezan', E.canas) +
    lista('Macetas por tramo', E.tramo) +
    lista('Tijera: qué facilita o complica', E.tijera) +
    lista('Tijerón: qué facilita o complica', E.tijeron) +
    lista('Cómo resuelven el tiempo perdido', E.resuelve) +
    lista('Otras situaciones de tiempo perdido', E.otros));
};
