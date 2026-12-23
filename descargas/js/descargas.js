/* ============================================================================
 * descargas.js — MÓDULO «DESCARGAS» (solo administradores)
 * Reemplaza al Google Sheet: el admin elige pestañas de uno o varios módulos (o «Todo», igual al
 * Sheet) y un rango de fechas, y baja UN Excel con una hoja por pestaña.
 * Variantes estilo SAP (tabla descarga_variantes, 0085): se guardan pestañas + fechas (fijas o
 * relativas, p. ej. «mes actual») + filtros de fundo y planta, y se descargan con un clic desde
 * «Mis descargables». config = { todo, pestanas, fechas, filtros: { fundos: [], plantas: [] } }
 * (vacío = todos; las variantes guardadas antes de los filtros siguen valiendo: sin filtros).
 * Datos: Edge Function `descargas` (JSON gzip) → excel.js arma el XLSX en el navegador.
 * ==========================================================================*/
var DS = {
  variantes: [],
  form: null,          // { todo, pestanas: [], fechas: { modo, desde, hasta, relativo }, filtros: { fundos, plantas } }
  opciones: null,      // { fundos: [{ v, t, n, modulos }], plantas: [...] } de la Edge Function (modo opciones)
  opcionesError: '',
  editando: null,      // id de la variante cargada en el formulario
  ocupado: false,
  confirmarBorrar: null,
  resultado: null
};

DS.formVacio = function () { return { todo: false, pestanas: [], fechas: { modo: 'relativo', relativo: 'mes_actual', desde: '', hasta: '' }, filtros: { fundos: [], plantas: [] } }; };

/* ------------------------------------------------------------ filtros de fundo y planta */
/** Dimensiones de filtro: clave en config.filtros, clave en la respuesta, pestañas que la tienen
 *  (igual que CON_FUNDO / CON_PLANTA de supabase/functions/descargas/filtros.ts). */
DS.DIMS = [
  { id: 'fundo', lista: 'fundos', t: 'Fundo', pestanas: ['Ciclos_BD', 'Resumen_Semanal', 'ACP_BD', 'UVA_Registros', 'UVA_CasaChica', 'UVA_Etapas',
    'TOP_Evaluaciones', 'TOP_Tiempos', 'TOP_Estandares', 'TOP_REBA', 'TOP_Ergonomia', 'TOP_Encuesta'] },
  { id: 'planta', lista: 'plantas', t: 'Planta', pestanas: ['UVA_Registros', 'UVA_CasaChica', 'UVA_Etapas', '5S_BD', '5S_Observaciones', '5S_Resumen',
    'PM_Hallazgos', 'PM_Resultados', 'SCI_BD', 'SCI_Resultados'] }
];
/** Igual que ALIAS de filtros.ts: el mismo lugar escrito distinto en cada módulo es una sola opción. */
DS.ALIAS = { 'PDC': 'DON CARLOS', 'PDC-U': 'DON CARLOS', 'PDC-A': 'DON CARLOS', 'PLANTA DON CARLOS': 'DON CARLOS',
  'PLM': 'LOS MOLINOS', 'PLANTA LOS MOLINOS': 'LOS MOLINOS', 'CCH': 'CASA CHICA', 'PCCH': 'CASA CHICA', 'PLANTA CASA CHICA': 'CASA CHICA',
  'PY': 'YANCAY', 'PYA': 'YANCAY', 'PLANTA YANCAY': 'YANCAY', 'FUNDO SANTA ROSA': 'SANTA ROSA', 'FUNDO': '' };
/** Igual que claveF() de filtros.ts: sin tildes, espacios simples, MAYÚSCULAS y variantes unidas. */
DS.clave = function (v) { var k = DS.claveBase(v); return Object.prototype.hasOwnProperty.call(DS.ALIAS, k) ? DS.ALIAS[k] : k; };
DS.claveBase = function (v) { return String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase(); };
DS.txtValor = function (v) { return v === '' ? '(sin dato)' : v; };
DS.MOD_T = { arandano: 'Arándano', acp: 'Campo-Planta', uva: 'Uva', top: 'TOP', s5: '5S', mp: 'Plan de mantenimiento', sci: 'Cliente interno' };
DS.CACHE = 'ds_opciones_v2';

/** Opciones de los selectores (se guardan 12 h en el navegador: no se consulta en cada visita). */
DS.cargarOpciones = function (forzar) {
  if (!forzar) {
    try {
      var c = JSON.parse(localStorage.getItem(DS.CACHE) || 'null');
      if (c && c.t && Date.now() - c.t < 12 * 3600e3 && c.d) { DS.opciones = c.d; return Promise.resolve(); }
    } catch (e) { /* caché dañada: se consulta */ }
  }
  DS.opcionesError = '';
  return AT.llamarFuncion('descargas', { opciones: true }).then(function (r) {
    var d = r.detalle || {};
    var aOps = function (lista, det) { return det || (lista || []).map(function (v) { return { v: DS.clave(v), t: v === '' ? '(sin dato)' : v, n: 0, modulos: [] }; }); };
    DS.opciones = { fundos: aOps(r.fundos, d.fundos), plantas: aOps(r.plantas, d.plantas) };
    try { localStorage.setItem(DS.CACHE, JSON.stringify({ t: Date.now(), d: DS.opciones })); } catch (e) { /* sin espacio */ }
  }).catch(function (e) {
    DS.opcionesError = (e && e.message) || 'No se pudo cargar la lista.';
  });
};

/** Valor que se manda/guarda por opción: el texto mostrado, o '' para «(sin dato)». */
DS.valorOp = function (o) { return o.v ? o.t : ''; };

/** Pestañas marcadas que no tienen la dimensión (no se filtran por ella). */
DS.noAplica = function (dimId, pestanas) {
  var d = DS.DIMS.filter(function (x) { return x.id === dimId; })[0];
  return pestanas.filter(function (p) { return d.pestanas.indexOf(p) < 0; });
};

DS.textoFiltros = function (cfg) {
  var f = (cfg && cfg.filtros) || {}, partes = [];
  DS.DIMS.forEach(function (d) {
    var l = f[d.lista] || [];
    if (l.length) partes.push(d.t + ': ' + l.map(DS.txtValor).join(', '));
  });
  return partes.join(' · ');
};
DS.copia = function (o) { return JSON.parse(JSON.stringify(o)); };

/* ------------------------------------------------------------ datos */
DS.cargarVariantes = function () {
  return AT.tabla('descarga_variantes').select('*').order('por_defecto', { ascending: false }).order('nombre').then(function (r) {
    if (r.error) throw new Error(r.error.message);
    DS.variantes = r.data || [];
  });
};

DS.variante = function (id) { return DS.variantes.filter(function (v) { return v.id === id; })[0] || null; };

DS.normalizar = function (cfg) {
  var c = DS.copia(cfg || {});
  c.todo = !!c.todo;
  c.pestanas = CAT.pestanasDe({ pestanas: c.pestanas || [] });
  c.fechas = c.fechas || { modo: 'todo' };
  if (['todo', 'rango', 'relativo'].indexOf(c.fechas.modo) < 0) c.fechas.modo = 'todo';
  // Variantes de antes de los filtros: sin filtros (= todos los fundos y plantas).
  var fl = c.filtros || {};
  var limpia = function (l) {
    var vistos = {};
    return (Array.isArray(l) ? l : []).map(function (v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); })
      .filter(function (v) { var k = DS.clave(v); if (vistos[k]) return false; vistos[k] = 1; return true; });
  };
  c.filtros = { fundos: limpia(fl.fundos), plantas: limpia(fl.plantas) };
  return c;
};

/* ------------------------------------------------------------ descarga */
DS.descargar = function (cfg, nombreVariante, idVariante) {
  if (DS.ocupado) return;
  var pestanas = CAT.pestanasDe(cfg);
  if (!pestanas.length) { DR.toast('Elige al menos una pestaña.', 'error'); return; }
  var r = CAT.rango(cfg.fechas);
  if (cfg.fechas && cfg.fechas.modo === 'rango' && r.desde && r.hasta && r.desde > r.hasta) { DR.toast('La fecha «desde» es posterior a «hasta».', 'error'); return; }
  DS.ocupado = true;
  var t0 = Date.now();
  DS.estado('Consultando ' + pestanas.length + ' pestaña' + (pestanas.length === 1 ? '' : 's') + '…');
  var R;
  var fl = cfg.filtros || {};
  AT.llamarFuncion('descargas', { pestanas: cfg.todo ? 'todo' : pestanas, desde: r.desde, hasta: r.hasta,
    fundos: fl.fundos || [], plantas: fl.plantas || [] }).then(function (resp) {
    R = resp;
    DS.estado('Armando el Excel (' + DR.num(R.total || 0) + ' filas)…');
    // Deja pintar el aviso antes de ocupar el navegador con el Excel.
    return new Promise(function (ok) { setTimeout(ok, 30); });
  }).then(function () {
    return XL.libro(R, { variante: nombreVariante, rangoTexto: r.texto, filtros: fl });
  }).then(function (blob) {
    XL.guardar(blob, XL.nombre(nombreVariante));
    DS.resultado = { R: R, rango: r.texto, filtros: DS.textoFiltros(cfg), variante: nombreVariante, kb: Math.round(blob.size / 1024), s: Math.round((Date.now() - t0) / 100) / 10 };
    if (idVariante) AT.tabla('descarga_variantes').update({ usado_en: new Date().toISOString() }).eq('id', idVariante).then(function () {
      var v = DS.variante(idVariante); if (v) v.usado_en = new Date().toISOString();
      DS.pintarVariantes();
    });
    DS.ocupado = false;
    DS.estado('');
    DS.pintarResultado();
    DR.toast((R.avisos && R.avisos.length) ? 'Excel descargado con avisos: revisa el resultado.' : 'Excel descargado.', (R.avisos && R.avisos.length) ? 'error' : undefined);
  }).catch(function (e) {
    DS.ocupado = false;
    DS.estado('');
    DR.toast(e.message || 'No se pudo descargar.', 'error');
  });
};

DS.estado = function (txt) {
  var el = DR.$('#dsEstado');
  if (!el) return;
  el.textContent = txt;
  el.classList.toggle('oculto', !txt);
  DR.$$('[data-accion="descargar"],[data-accion="bajar-variante"]').forEach(function (b) { b.classList.toggle('cargando', !!txt); });
};

/* ------------------------------------------------------------ variantes */
DS.guardarVariante = function (comoNueva) {
  var nombre = (DR.$('#dsNombre').value || '').replace(/\s+/g, ' ').trim();
  if (nombre.length < 2) { DR.toast('Escribe un nombre para la variante.', 'error'); DR.$('#dsNombre').focus(); return; }
  var cfg = DS.normalizar(DS.form);
  if (!CAT.pestanasDe(cfg).length) { DR.toast('Elige al menos una pestaña.', 'error'); return; }
  var id = comoNueva ? null : DS.editando;
  var q = id ? AT.tabla('descarga_variantes').update({ nombre: nombre, config: cfg }).eq('id', id).select().single()
    : AT.tabla('descarga_variantes').insert({ nombre: nombre, config: cfg }).select().single();
  q.then(function (r) {
    if (r.error) throw new Error(/descarga_variantes_nombre|duplicate/i.test(r.error.message) ? 'Ya hay una variante con ese nombre.' : r.error.message);
    DS.editando = r.data.id;
    return DS.cargarVariantes();
  }).then(function () {
    DR.toast(id ? 'Variante actualizada.' : 'Variante guardada en «Mis descargables».');
    DS.pintar();
  }).catch(function (e) { DR.toast(e.message, 'error'); });
};

DS.cargarEnForm = function (id) {
  var v = DS.variante(id);
  if (!v) return;
  DS.form = DS.normalizar(v.config);
  DS.editando = v.id;
  DS.pintarForm();
  DR.$('#dsNombre').value = v.nombre;
  DR.$('#panelForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

DS.porDefecto = function (id) {
  var v = DS.variante(id);
  if (!v) return;
  var quitar = v.por_defecto;
  // Primero se quita la actual (índice único: solo una por defecto).
  var paso = AT.tabla('descarga_variantes').update({ por_defecto: false }).eq('por_defecto', true);
  paso.then(function (r) {
    if (r.error) throw new Error(r.error.message);
    return quitar ? null : AT.tabla('descarga_variantes').update({ por_defecto: true }).eq('id', id);
  }).then(function (r) {
    if (r && r.error) throw new Error(r.error.message);
    return DS.cargarVariantes();
  }).then(function () {
    DR.toast(quitar ? 'Ya no hay variante por defecto.' : '«' + v.nombre + '» se carga al abrir Descargas.');
    DS.pintarVariantes();
  }).catch(function (e) { DR.toast(e.message, 'error'); });
};

DS.duplicar = function (id) {
  var v = DS.variante(id);
  if (!v) return;
  var base = v.nombre + ' (copia)', nombre = base, n = 2;
  var usados = DS.variantes.map(function (x) { return x.nombre.toLowerCase(); });
  while (usados.indexOf(nombre.toLowerCase()) >= 0) nombre = base + ' ' + (n++);
  AT.tabla('descarga_variantes').insert({ nombre: nombre, config: v.config }).select().single().then(function (r) {
    if (r.error) throw new Error(r.error.message);
    return DS.cargarVariantes().then(function () { DS.pintarVariantes(); DS.cargarEnForm(r.data.id); DR.toast('Copia creada: cámbiale el nombre y guarda.'); });
  }).catch(function (e) { DR.toast(e.message, 'error'); });
};

DS.borrar = function (id) {
  if (DS.confirmarBorrar !== id) { DS.confirmarBorrar = id; DS.pintarVariantes(); return; }
  DS.confirmarBorrar = null;
  AT.tabla('descarga_variantes').delete().eq('id', id).then(function (r) {
    if (r.error) throw new Error(r.error.message);
    if (DS.editando === id) DS.editando = null;
    return DS.cargarVariantes();
  }).then(function () { DR.toast('Variante eliminada.'); DS.pintar(); }).catch(function (e) { DR.toast(e.message, 'error'); });
};

/* ------------------------------------------------------------ pintado */
DS.resumenCfg = function (cfg) {
  var n = CAT.pestanasDe(cfg).length, fl = DS.textoFiltros(cfg);
  return (cfg.todo ? 'Todo (' + n + ' pestañas, igual al Sheet)' : n + ' pestaña' + (n === 1 ? '' : 's')) + ' · ' + CAT.rango(cfg.fechas).texto + (fl ? ' · ' + fl : '');
};

/** Bloque de un filtro (Fundo o Planta): chips con casilla; ninguno marcado = todos. */
DS.bloqueFiltro = function (d, marcadas) {
  var elegidos = (DS.form.filtros || {})[d.lista] || [];
  var claves = elegidos.map(DS.clave);
  var ops = (DS.opciones && DS.opciones[d.lista]) ? DS.opciones[d.lista].slice() : [];
  // Solo los fundos y plantas de los módulos marcados (los elegidos se muestran siempre).
  var mods = CAT.MODULOS.filter(function (m) { return m.pestanas.some(function (p) { return marcadas.indexOf(p.id) >= 0 && d.pestanas.indexOf(p.id) >= 0; }); }).map(function (m) { return m.id; });
  var total = ops.length;
  if (mods.length) ops = ops.filter(function (o) { return claves.indexOf(o.v) >= 0 || !o.modulos.length || o.modulos.some(function (m) { return mods.indexOf(m) >= 0; }); });
  var ocultos = total - ops.length;
  // Valores guardados que ya no salen en la lista: se muestran igual (no se pierden al guardar).
  elegidos.forEach(function (v) {
    var k = DS.clave(v);
    if (!ops.some(function (o) { return o.v === k; })) ops.push({ v: k, t: v === '' ? '(sin dato)' : v, n: 0, modulos: [], fuera: true });
  });
  var fuera = DS.noAplica(d.id, marcadas), usan = marcadas.length - fuera.length;
  var chips = ops.map(function (o) {
    var on = claves.indexOf(o.v) >= 0;
    var tit = (o.modulos || []).map(function (m) { return DS.MOD_T[m] || m; }).join(', ');
    return '<label class="ds-chip' + (on ? ' on' : '') + (o.fuera ? ' fuera' : '') + '" title="' + DR.esc((tit ? 'En: ' + tit : '') + (o.n ? ' · ' + o.n + ' filas' : '') + (o.fuera ? 'Ya no aparece en los datos' : '')) + '">' +
      '<input type="checkbox" data-accion="filtro" data-dim="' + d.lista + '" data-valor="' + DR.esc(DS.valorOp(o)) + '"' + (on ? ' checked' : '') + '>' +
      '<span>' + DR.esc(o.t) + '</span></label>';
  }).join('');
  var nota = !marcadas.length ? '' : !usan ? 'Ninguna pestaña elegida tiene ' + d.t.toLowerCase() + ': este filtro no cambia nada.'
    : fuera.length ? 'No aplica a ' + fuera.length + ' pestaña' + (fuera.length === 1 ? '' : 's') + ' (salen completas): ' + fuera.join(', ') : 'Aplica a todas las pestañas elegidas.';
  return '<div class="ds-filtro"><div class="ds-filtro-cab"><label>' + d.t + ' <em>' + (elegidos.length ? elegidos.length + ' elegido' + (elegidos.length === 1 ? '' : 's') : 'todos') + '</em></label>' +
      (elegidos.length ? '<button type="button" class="ds-link" data-accion="filtro-todos" data-dim="' + d.lista + '">Todos</button>' : '') + '</div>' +
    (ops.length ? '<div class="ds-chips">' + chips + '</div>' : '<div class="ayuda-campo">' + (DS.opcionesError ? 'No se pudo cargar la lista: ' + DR.esc(DS.opcionesError) : DS.opciones ? 'Sin valores.' : 'Cargando…') + '</div>') +
    (ocultos ? '<div class="ayuda-campo">' + ocultos + (ocultos === 1 ? ' opción' : ' opciones') + ' de otros módulos no se muestra' + (ocultos === 1 ? '' : 'n') + '.</div>' : '') +
    (nota ? '<div class="ayuda-campo">' + DR.esc(nota) + '</div>' : '') + '</div>';
};

DS.pintarVariantes = function () {
  var cont = DR.$('#dsVariantes');
  if (!cont) return;
  if (!DS.variantes.length) { cont.innerHTML = '<div class="vacio">Aún no hay variantes. Arma una descarga abajo y pulsa «Guardar variante».</div>'; return; }
  cont.innerHTML = DS.variantes.map(function (v) {
    var cfg = DS.normalizar(v.config), borrar = DS.confirmarBorrar === v.id;
    return '<div class="ds-var' + (DS.editando === v.id ? ' activa' : '') + '">' +
      '<button type="button" class="ds-var-txt" data-accion="bajar-variante" data-id="' + v.id + '" title="Descargar con esta configuración">' +
        '<b>' + DR.esc(v.nombre) + (v.por_defecto ? ' <span class="pill verde">Por defecto</span>' : '') + '</b>' +
        '<span>' + DR.esc(DS.resumenCfg(cfg)) + (v.usado_en ? ' · usada ' + DR.esc(DR.hace ? DR.hace(v.usado_en) : DR.fechaHora(v.usado_en)) : '') + '</span></button>' +
      '<div class="ds-var-acc">' +
        '<button type="button" class="btn verde chico" data-accion="bajar-variante" data-id="' + v.id + '">Descargar</button>' +
        '<button type="button" class="btn sec chico" data-accion="editar" data-id="' + v.id + '">Editar</button>' +
        '<button type="button" class="btn sec mini" data-accion="defecto" data-id="' + v.id + '" title="Cargar al abrir Descargas">' + (v.por_defecto ? 'Quitar defecto' : 'Por defecto') + '</button>' +
        '<button type="button" class="btn sec mini" data-accion="duplicar" data-id="' + v.id + '">Duplicar</button>' +
        '<button type="button" class="btn sec mini' + (borrar ? ' ds-peligro' : '') + '" data-accion="borrar" data-id="' + v.id + '">' + (borrar ? '¿Eliminar? Sí' : 'Eliminar') + '</button>' +
      '</div></div>';
  }).join('');
};

DS.pintarForm = function () {
  var f = DS.form, cont = DR.$('#dsForm');
  if (!cont) return;
  var marcadas = CAT.pestanasDe(f);
  var fm = f.fechas.modo;
  var seg = function (id, t) { return '<button type="button" class="ds-seg' + (fm === id ? ' activo' : '') + '" data-accion="modo" data-modo="' + id + '">' + t + '</button>'; };
  var r = CAT.rango(f.fechas);
  var editada = DS.editando && DS.variante(DS.editando);
  DR.$('#dsFormTitulo').textContent = editada ? 'Editando «' + editada.nombre + '»' : 'Nueva descarga';

  cont.innerHTML =
    '<div class="ds-bloque"><label>Fechas</label>' +
      '<div class="ds-segs">' + seg('todo', 'Todo') + seg('relativo', 'Relativo') + seg('rango', 'Rango fijo') + '</div>' +
      (fm === 'rango' ? '<div class="grid-2 ds-fechas"><div class="campo"><label for="dsDesde">Desde</label><input type="date" id="dsDesde" value="' + DR.esc(f.fechas.desde || '') + '"></div>' +
        '<div class="campo"><label for="dsHasta">Hasta</label><input type="date" id="dsHasta" value="' + DR.esc(f.fechas.hasta || '') + '"></div></div>' : '') +
      (fm === 'relativo' ? '<div class="campo ds-fechas"><select id="dsRelativo">' + CAT.RELATIVOS.map(function (o) {
        return '<option value="' + o.id + '"' + (f.fechas.relativo === o.id ? ' selected' : '') + '>' + DR.esc(o.t) + '</option>'; }).join('') + '</select></div>' : '') +
      '<div class="ayuda-campo">' + DR.esc(r.texto) + (fm === 'relativo' ? ' · se recalcula el día que descargas' : '') + '</div>' +
    '</div>' +
    '<div class="ds-bloque"><div class="ds-filtro-cab"><label>Fundo y planta <em>vacío = todos</em></label>' +
      '<button type="button" class="ds-link" data-accion="recargar-opciones" title="Volver a leer los fundos y plantas de la base">Actualizar lista</button></div>' +
      '<div class="ds-filtros">' + DS.DIMS.map(function (d) { return DS.bloqueFiltro(d, marcadas); }).join('') + '</div></div>' +
    '<div class="ds-bloque"><div class="ds-cab-pest"><label>Pestañas <em>' + marcadas.length + ' de ' + CAT.TODAS.length + '</em></label>' +
      '<label class="ds-check ds-todo"><input type="checkbox" data-accion="todo"' + (f.todo ? ' checked' : '') + '><span>Todo (igual al Sheet actual)</span></label></div>' +
      '<div class="ds-modulos">' + CAT.MODULOS.map(function (m) {
        var n = m.pestanas.filter(function (p) { return marcadas.indexOf(p.id) >= 0; }).length;
        return '<fieldset class="ds-mod' + (f.todo ? ' bloqueado' : '') + '" style="--c:' + m.color + '">' +
          '<label class="ds-check ds-mod-cab"><input type="checkbox" data-accion="modulo" data-mod="' + m.id + '"' + (n === m.pestanas.length ? ' checked' : '') +
            (f.todo ? ' disabled' : '') + '><span>' + DR.esc(m.t) + '</span><small>' + n + '/' + m.pestanas.length + '</small></label>' +
          m.pestanas.map(function (p) {
            return '<label class="ds-check"><input type="checkbox" data-accion="pestana" data-pest="' + p.id + '"' + (marcadas.indexOf(p.id) >= 0 ? ' checked' : '') +
              (f.todo ? ' disabled' : '') + '><span>' + DR.esc(p.t) + ' <code>' + DR.esc(p.id) + '</code>' + (p.sinFecha ? ' <i class="ds-sf" title="No se filtra por fecha">sin filtro de fecha</i>' : '') + '</span></label>';
          }).join('') + '</fieldset>';
      }).join('') + '</div></div>' +
    '<div class="acciones">' +
      '<button type="button" class="btn verde" data-accion="descargar"' + (marcadas.length ? '' : ' disabled') + '><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 15.5v2.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2.5"/></svg>Descargar Excel</button>' +
      '<button type="button" class="btn sec chico" data-accion="limpiar">Limpiar</button>' +
    '</div>' +
    '<div class="ds-guardar">' +
      '<div class="campo"><label for="dsNombre">Guardar como variante</label><input id="dsNombre" maxlength="80" placeholder="ej. Uva · semana anterior" value="' + DR.esc(editada ? editada.nombre : '') + '"></div>' +
      '<div class="acciones">' +
        '<button type="button" class="btn azul chico" data-accion="guardar">' + (editada ? 'Guardar cambios' : 'Guardar variante') + '</button>' +
        (editada ? '<button type="button" class="btn sec chico" data-accion="guardar-nueva">Guardar como nueva</button><button type="button" class="btn sec chico" data-accion="nueva">Nueva descarga</button>' : '') +
      '</div></div>';
};

DS.pintarResultado = function () {
  var cont = DR.$('#dsResultado'), x = DS.resultado;
  if (!cont) return;
  if (!x) { cont.classList.add('oculto'); return; }
  var R = x.R;
  cont.classList.remove('oculto');
  cont.innerHTML = '<div class="panel-cab"><div><h2>Última descarga</h2><div class="sub">' + DR.esc((x.variante ? x.variante + ' · ' : '') + x.rango + (x.filtros ? ' · ' + x.filtros : '')) +
    ' · ' + DR.num(R.total || 0) + ' filas · ' + DR.num(x.kb) + ' kB · ' + x.s + ' s</div></div></div>' +
    ((R.avisos || []).length ? '<div class="aviso alerta" style="margin-bottom:10px"><b>Avisos</b><ul>' + R.avisos.map(function (a) { return '<li>' + DR.esc(a) + '</li>'; }).join('') + '</ul></div>' : '') +
    '<div class="ds-filas">' + (R.hojas || []).map(function (h) {
      var na = DS.filtrosNoAplicados(R, h);
      return '<div><span>' + DR.esc(h.titulo) + (na.length ? ' <i class="ds-sf" title="Filtros que no se aplicaron a esta pestaña">sin filtro de ' + DR.esc(na.join(', ')) + '</i>' : '') +
        '</span><b>' + DR.num((R.filas || {})[h.titulo] || 0) + '</b></div>';
    }).join('') + '</div>';
};

/** Filtros pedidos que no se aplicaron a una hoja (la pestaña no tiene esa columna). */
DS.filtrosNoAplicados = function (R, h) {
  var na = [], fx = h.filtros;
  if ((R.desde || R.hasta) && (fx ? !fx.fecha : h.sinFecha)) na.push('fecha');
  if ((R.fundos || []).length && !(fx && fx.fundo)) na.push('fundo');
  if ((R.plantas || []).length && !(fx && fx.planta)) na.push('planta');
  return na;
};

DS.pintar = function () {
  DR.$('#contenido').innerHTML = '<div class="vista">' +
    '<div class="encabezado"><div><div class="ruta">Usuarios y configuración · Solo administradores</div><h1>Descargas</h1>' +
      '<p>Un Excel con las mismas pestañas y columnas que el Google Sheet, de uno o varios módulos. Guarda tus configuraciones como variantes y bájalas con un clic.</p></div>' +
      '<div><a class="btn sec chico" href="../">' + DR.ICONOS.atras + 'Inicio</a></div></div>' +
    '<section class="panel"><div class="panel-cab"><div><h2>Mis descargables</h2><div class="sub">Variantes guardadas (compartidas entre administradores). Clic en el nombre para descargar.</div></div></div>' +
      '<div id="dsVariantes"></div></section>' +
    '<section class="panel" id="panelForm"><div class="panel-cab"><div><h2 id="dsFormTitulo">Nueva descarga</h2><div class="sub">Elige fechas, fundo/planta y pestañas. Cada pestaña sale en su propia hoja.</div></div></div>' +
      '<div id="dsForm"></div><div id="dsEstado" class="aviso oculto" style="margin-top:12px"></div></section>' +
    '<section class="panel oculto" id="dsResultado"></section>' +
    '</div>';
  DS.pintarVariantes();
  DS.pintarForm();
  DS.pintarResultado();
};

/* ------------------------------------------------------------ eventos */
DS.alClic = function (e) {
  var b = e.target.closest('[data-accion]');
  if (!b || b.tagName === 'INPUT') return;
  var a = b.getAttribute('data-accion'), id = b.getAttribute('data-id');
  if (a !== 'borrar' && DS.confirmarBorrar) { DS.confirmarBorrar = null; DS.pintarVariantes(); }
  if (a === 'bajar-variante') { var v = DS.variante(id); if (v) DS.descargar(DS.normalizar(v.config), v.nombre, v.id); }
  else if (a === 'editar') DS.cargarEnForm(id);
  else if (a === 'defecto') DS.porDefecto(id);
  else if (a === 'duplicar') DS.duplicar(id);
  else if (a === 'borrar') DS.borrar(id);
  else if (a === 'modo') { DS.form.fechas.modo = b.getAttribute('data-modo'); if (DS.form.fechas.modo === 'relativo' && !DS.form.fechas.relativo) DS.form.fechas.relativo = 'mes_actual'; DS.pintarForm(); }
  else if (a === 'descargar') { var ed = DS.editando && DS.variante(DS.editando); DS.descargar(DS.normalizar(DS.form), ed ? ed.nombre : '', ed ? ed.id : null); }
  else if (a === 'limpiar') { DS.form.todo = false; DS.form.pestanas = []; DS.pintarForm(); }
  else if (a === 'guardar') DS.guardarVariante(false);
  else if (a === 'guardar-nueva') DS.guardarVariante(true);
  else if (a === 'nueva') { DS.editando = null; DS.form = DS.formVacio(); DS.pintarForm(); DS.pintarVariantes(); }
  else if (a === 'filtro-todos') { DS.form.filtros[b.getAttribute('data-dim')] = []; DS.repintarForm(); }
  else if (a === 'recargar-opciones') { DS.opciones = null; DS.pintarForm(); DS.cargarOpciones(true).then(function () { DS.repintarForm(); }); }
};

DS.alCambiar = function (e) {
  var t = e.target, a = t.getAttribute('data-accion'), f = DS.form;
  if (a === 'todo') f.todo = t.checked;
  else if (a === 'modulo') {
    var m = CAT.MODULOS.filter(function (x) { return x.id === t.getAttribute('data-mod'); })[0];
    var ids = m.pestanas.map(function (p) { return p.id; });
    f.pestanas = f.pestanas.filter(function (p) { return ids.indexOf(p) < 0; });
    if (t.checked) f.pestanas = f.pestanas.concat(ids);
  } else if (a === 'pestana') {
    var p = t.getAttribute('data-pest');
    f.pestanas = f.pestanas.filter(function (x) { return x !== p; });
    if (t.checked) f.pestanas.push(p);
  } else if (a === 'filtro') {
    var lista = t.getAttribute('data-dim'), val = t.getAttribute('data-valor'), k = DS.clave(val);
    f.filtros[lista] = (f.filtros[lista] || []).filter(function (x) { return DS.clave(x) !== k; });
    if (t.checked) f.filtros[lista].push(val);
  } else if (t.id === 'dsDesde') f.fechas.desde = t.value;
  else if (t.id === 'dsHasta') f.fechas.hasta = t.value;
  else if (t.id === 'dsRelativo') f.fechas.relativo = t.value;
  else return;
  f.pestanas = CAT.pestanasDe({ pestanas: f.pestanas });
  DS.repintarForm();
};

/** Repinta el formulario sin mover el scroll (ni el nombre que se está escribiendo). */
DS.repintarForm = function () {
  var y = DR.$('#contenido').scrollTop, nom = DR.$('#dsNombre'), txt = nom ? nom.value : null;
  DS.pintarForm();
  if (txt !== null && DR.$('#dsNombre')) DR.$('#dsNombre').value = txt;
  DR.$('#contenido').scrollTop = y;
};

/* ------------------------------------------------------------ arranque */
document.addEventListener('DOMContentLoaded', function () {
  DR.$('#slotLogo').innerHTML = '<div class="logo">' + DR.marcaSvg(40) + '<div class="texto">DON RICARDO</div></div>';
  AT.requiereSesion('../').then(function (perfil) {
    DR.$('#chipUsuario').textContent = perfil.nombre || perfil.usuario || '—';
    if (!AT.esAdmin()) {
      DR.$('#contenido').innerHTML = '<div class="vista angosta"><div class="panel"><div class="vacio">Descargas es solo para administradores.<br><a href="../">Volver al inicio</a></div></div></div>';
      return;
    }
    DS.form = DS.formVacio();
    return DS.cargarVariantes().then(function () {
      var def = DS.variantes.filter(function (v) { return v.por_defecto; })[0];
      if (def) { DS.form = DS.normalizar(def.config); DS.editando = def.id; }
      DS.pintar();
      // Los selectores de fundo/planta se llenan aparte (no frenan la pantalla).
      DS.cargarOpciones(false).then(function () { if (DR.$('#dsForm')) DS.repintarForm(); });
    });
  }).catch(function (e) {
    if (e && e.message === 'Sin sesión') return;
    DR.$('#contenido').innerHTML = '<div class="vista angosta"><div class="aviso alerta">' + DR.esc((e && e.message) || 'No se pudo cargar Descargas.') +
      (/descarga_variantes/.test((e && e.message) || '') ? ' Falta aplicar la migración 0085.' : '') + '</div></div>';
  });
  DR.$('#contenido').addEventListener('click', DS.alClic);
  DR.$('#contenido').addEventListener('change', DS.alCambiar);
});
