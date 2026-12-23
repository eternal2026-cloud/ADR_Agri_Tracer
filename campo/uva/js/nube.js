/* ============================================================================
 * nube.js — LOS REGISTROS DE INTEGRA (uva_ciclos), NO SOLO LOS DEL EQUIPO
 * Registros y Resumen leían solo lo guardado en cada celular: con el mismo usuario en
 * tres equipos se veían tres listas distintas. Aquí se trae uva_ciclos (APK UV-EQ-,
 * Integra UV-IN- y Planta UV-PL-), filtrado en la base por rol, fundos asignados y
 * «solo sus ciclos» (Config › Usuarios, igual que Arándano), y se une con lo del equipo
 * que aún no se subió. Sin señal se usa la última copia guardada en el equipo.
 * Cada fila de la base se convierte al mismo formato del registro local (TC.nuevo),
 * así TC.calcular sirve para los dos; la parte de planta va en r.pl.
 * ==========================================================================*/

var NUBE = { filas: DR.leer('tcu.nube', []).map(TC.completar), hora: DR.leer('tcu.nubeHora', ''), marca: DR.leer('tcu.nubeMarca', ''),
  completa: DR.leer('tcu.nubeCompleta', null), cargando: null, error: '' };

NUBE.COLS = 'id,origen,ambito,registrador,dispositivo,usuario_id,registro,etapas,fecha,campana,zona,fundo,lote,variedad,grupo,pallet,placa,' +
  'planta,planta_destino,linea,estado,vinculado,hora_llegada,hora_recepcion,ini_descarga,fin_descarga,ini_abastecimiento,planta_usuario,' +
  't_espera_recepcion,t_espera_descarga,t_descarga,t_espera_abastecimiento,t_en_planta,t_ciclo_completo,actualizado_en,eliminado,fusionado_en';

/* ------------------------------ solo lo que cambió (0074) ------------------------------
 * Antes cada celular bajaba TODA la tabla (~6 MB) cada 30 s: fue lo que agotó el tráfico de
 * Supabase (nov-2026). Ahora se baja completa una vez al día (o si cambian los permisos del
 * usuario: fundos, rol, «solo sus ciclos») y el resto de veces solo las filas con
 * actualizado_en posterior a la última recibida (incluye las eliminadas, para quitarlas).
 * La base pone actualizado_en en cada cambio (trigger trg_uva_calcular) y nunca borra filas. */
NUBE.CADA = 60000;                      // como máximo una consulta por minuto, salvo forzar
NUBE.COMPLETA_CADA = 24 * 3600000;      // descarga completa: una vez al día
NUBE.SOLAPE = 120000;                   // se repiten 2 min hacia atrás: nada se escapa por relojes o transacciones lentas
NUBE.LIMITE_CAMBIOS = 1000;             // si cambiaron más filas que esto, se hace la completa

/** Lo que decide qué filas deja ver la base: si cambia, hay que bajar todo de nuevo. */
NUBE.firmaPermisos = function () {
  var p = window.AT && AT.perfil;
  return p ? JSON.stringify([p.id, p.rol, p.fundos || [], !!p.uva_solo_propios, p.accesos || []]) : '';
};
NUBE.tocaCompleta = function () {
  var c = NUBE.completa;
  return !c || !NUBE.marca || c.firma !== NUBE.firmaPermisos() || Date.now() - c.t > NUBE.COMPLETA_CADA;
};
/** Marca = mayor actualizado_en recibido (hora del servidor, no la del celular). */
NUBE.subirMarca = function (datos) {
  var m = NUBE.marca ? Date.parse(NUBE.marca) : 0;
  datos.forEach(function (f) { var t = Date.parse(f.actualizado_en || ''); if (t > m) m = t; });
  if (m) NUBE.marca = new Date(m).toISOString();
};

/** Trae los ciclos de la base (máx. una vez por minuto salvo forzar; nada con la app oculta). Nunca falla: sin señal queda la copia. */
NUBE.cargar = function (forzar) {
  if (NUBE.cargando) return NUBE.cargando;
  if (!forzar && NUBE._t && Date.now() - NUBE._t < NUBE.CADA) return Promise.resolve(NUBE.filas);
  if (!forzar && document.hidden) return Promise.resolve(NUBE.filas);
  if (!SHEETS.configurado() || !SHEETS.hayRed()) return Promise.resolve(NUBE.filas);
  NUBE.cargando = (NUBE.tocaCompleta() ? NUBE.cargarCompleta() : NUBE.cargarCambios()).then(function () {
    NUBE.cargando = null; NUBE.error = ''; NUBE._t = Date.now();
    NUBE.hora = new Date().toISOString();
    DR.guardar('tcu.nube', NUBE.filas); DR.guardar('tcu.nubeHora', NUBE.hora);
    DR.guardar('tcu.nubeMarca', NUBE.marca); DR.guardar('tcu.nubeCompleta', NUBE.completa);
    return NUBE.filas;
  }, function (e) { NUBE.cargando = null; NUBE.error = String(e && e.message || e); return NUBE.filas; });
  return NUBE.cargando;
};

/** Todo lo que el usuario puede ver (como antes). También los unidos a otro por N° de pallet (eliminado + fusionado_en). */
NUBE.cargarCompleta = function () {
  var inicio = new Date().toISOString(), firma = NUBE.firmaPermisos();
  return sb.from('uva_ciclos').select(NUBE.COLS).or('eliminado.eq.false,fusionado_en.not.is.null')
    .order('fecha', { ascending: false }).limit(3000).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      var datos = r.data || [];
      datos.filter(function (f) { return f.fusionado_en && TC.obtener(f.id); }).forEach(function (f) { TC.renombrar(f.id, f.fusionado_en); });
      NUBE.filas = datos.filter(function (f) { return !f.eliminado; }).map(NUBE.aRegistro);
      NUBE.adoptar(NUBE.filas);
      NUBE.limpiar(datos, inicio);
      NUBE.marca = ''; NUBE.subirMarca(datos);
      if (!NUBE.marca) NUBE.marca = inicio;
      NUBE.completa = { t: Date.now(), firma: firma };
    });
};

/** Solo las filas que cambiaron desde la marca (con solape). Se mezclan con la copia por ID. */
NUBE.cargarCambios = function () {
  var desde = new Date(Date.parse(NUBE.marca) - NUBE.SOLAPE).toISOString();
  return sb.from('uva_ciclos').select(NUBE.COLS).gte('actualizado_en', desde)
    .order('actualizado_en', { ascending: true }).limit(NUBE.LIMITE_CAMBIOS).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      var datos = r.data || [];
      if (datos.length >= NUBE.LIMITE_CAMBIOS) return NUBE.cargarCompleta();
      if (!datos.length) return;
      datos.filter(function (f) { return f.fusionado_en && TC.obtener(f.id); }).forEach(function (f) { TC.renombrar(f.id, f.fusionado_en); });
      var pos = {}, nuevos = [], eliminados = [];
      NUBE.filas.forEach(function (x, i) { pos[x.id] = i; });
      datos.forEach(function (f) {
        if (f.eliminado) {
          if (pos[f.id] !== undefined) NUBE.filas[pos[f.id]] = null;
          // Si este equipo tiene la copia (sin cambios), se pregunta el motivo y se avisa.
          var l = TC.obtener(f.id);
          if (l && !f.fusionado_en && l.subidoMod && !TC.pendiente(l)) eliminados.push(f.id);
          return;
        }
        var reg = NUBE.aRegistro(f);
        nuevos.push(reg);
        if (pos[f.id] !== undefined) NUBE.filas[pos[f.id]] = reg; else { pos[f.id] = NUBE.filas.length; NUBE.filas.push(reg); }
      });
      NUBE.filas = NUBE.filas.filter(Boolean);
      NUBE.adoptar(nuevos);
      NUBE.subirMarca(datos);
      if (eliminados.length) NUBE.porQue(eliminados);
    });
};

/**
 * Lo que otra persona llenó en un ciclo que también está en este equipo (ej. el auxiliar de carga
 * subió las etapas 7 y 8) se junta aquí dato por dato, por hora de toma. No cambia «por subir».
 */
NUBE.adoptar = function (filas) {
  var porId = {};
  filas.forEach(function (n) { porId[n.id] = n; });
  TC.registros().forEach(function (l) {
    var n = porId[l.id];
    if (n && n.origen === 'integra' && TC.fusionar(l, n)) TC.guardarRegistro(l, true);
  });
};

/**
 * Copias del equipo ya subidas, sin cambios pendientes, que Integra ya no devuelve al leer.
 * Antes se borraban con «ya no están en Integra o son de otra persona», y casi siempre era falso:
 * eran pallets propios sin fundo o de un fundo que el admin le quitó (caso 09-dic, 0080).
 * Ahora se pregunta a Integra POR QUÉ (rpc_uva_por_que) y solo se quita lo que de verdad ya no
 * corresponde, con un aviso que dice el motivo exacto y se queda hasta que el usuario lo toque.
 * Si no se puede preguntar (sin señal, base antigua), no se quita nada.
 */
NUBE.limpiar = function (datos, inicio) {
  var ids = {};
  datos.forEach(function (f) { ids[f.id] = true; });
  var faltan = TC.registros().filter(function (l) { return l.subidoMod && l.subido && l.subido < inicio && !TC.pendiente(l) && !ids[l.id]; });
  if (faltan.length) NUBE.porQue(faltan.map(function (l) { return l.id; }));
};

/** Pregunta a Integra por qué estos pallets ya no le llegan al equipo y actúa según el motivo. */
NUBE.porQue = function (ids) {
  if (!ids.length || NUBE._preguntando) return Promise.resolve();
  NUBE._preguntando = true;
  return sb.rpc('rpc_uva_por_que', { p_ids: ids }).then(function (r) {
    NUBE._preguntando = false;
    if (r.error) return;                                   // base sin 0080: no se quita nada
    (r.data || []).forEach(function (m) {
      var l = TC.obtener(m.id);
      if (!l || TC.pendiente(l)) return;                   // cambió mientras tanto: manda lo del equipo
      var t = 'Pallet ' + TC.titulo(l), f = m.fundo || l.fundo || 'sin fundo';
      switch (m.motivo) {
        case 'eliminado':
          TC.olvidar(l.id);
          NUBE.avisar(t + ' fue eliminado en Integra' + (m.eliminado_por ? ' por ' + m.eliminado_por : '') +
            (m.eliminado_en ? ' (' + DR.fechaCorta(String(m.eliminado_en).slice(0, 10)) + ' ' + DR.hhmm(m.eliminado_en) + ')' : '') +
            '. Por eso ya no está en este equipo.', 'eliminado');
          break;
        case 'unido':
          if (m.unido_en) TC.renombrar(l.id, m.unido_en);  // se juntó con otro por su N° de pallet
          break;
        case 'fundo':
          TC.olvidar(l.id);
          NUBE.avisar(/cerrad/i.test(m.estado || '')
            ? t + ' está cerrado y guardado en Integra. Ya no se muestra en este equipo porque ya no tienes asignado el fundo ' + f + '. No se perdió nada.'
            : t + ' (en proceso, fundo ' + f + ') sigue guardado en Integra, pero ya no tienes asignado ese fundo. Lo puede terminar ' +
              (m.registrador ? m.registrador + ' (quien lo empezó)' : 'quien lo empezó') + ' o alguien que tenga ' + f + '.', 'permiso');
          break;
        case 'ajeno':
          TC.olvidar(l.id);
          NUBE.avisar(t + ' es de ' + (m.registrador || 'otra persona') + ' y tu usuario está en «Solo sus ciclos». Sigue guardado en Integra.', 'permiso');
          break;
        case 'sin_acceso':
          TC.olvidar(l.id);
          NUBE.avisar(t + ' sigue guardado en Integra, pero tu usuario ya no tiene acceso a Tiempo de ciclo Uva. Pide al administrador que te lo vuelva a dar.', 'permiso');
          break;
        case 'no_existe':
          // Nunca llegó a Integra (o se perdió): se vuelve a subir en lugar de borrarlo.
          l.subidoMod = ''; TC.guardarRegistro(l, true);
          NUBE.avisar(t + ' no estaba en Integra: se vuelve a subir desde este equipo.', 'info');
          break;
        // 'visible': llegó tarde en la lectura; no se toca.
      }
    });
    if (window.APP && APP.estado) APP.estado();
  }, function () { NUBE._preguntando = false; });
};

/* ------------------------------ avisos que no se pierden ------------------------------
 * Un toast dura 3 s y no dice qué pallet era. Estos avisos quedan guardados en el equipo y se
 * muestran en una hoja (con la hora) hasta que el usuario toca «Entendido». */
NUBE.avisos = DR.leer('tcu.avisos', []);
NUBE.avisar = function (texto, tipo) {
  NUBE.avisos.push({ t: new Date().toISOString(), texto: texto, tipo: tipo || 'info' });
  NUBE.avisos = NUBE.avisos.slice(-30);
  DR.guardar('tcu.avisos', NUBE.avisos);
  NUBE.mostrarAvisos();
};
NUBE.mostrarAvisos = function () {
  if (!NUBE.avisos.length) return;
  var h = DR.$('#hoja');
  if (!h || !h.classList.contains('oculto')) return;      // hay otra hoja abierta: se muestra después
  DR.hoja('<h3>Avisos de tus pallets</h3>' +
    '<div style="max-height:56vh;overflow:auto">' + NUBE.avisos.map(function (a) {
      return '<div class="aviso' + (a.tipo === 'eliminado' ? ' alerta' : '') + '" style="margin-bottom:8px">' + DR.esc(a.texto) + '<br><small style="color:var(--texto-2)">' + DR.hhmm(a.t) + ' · ' + DR.fechaCorta(a.t.slice(0, 10)) + '</small></div>';
    }).join('') + '</div>' +
    '<button class="btn verde bloque" id="hAvisosOk" type="button" style="margin-top:10px">Entendido</button>', function () {
      DR.$('#hojaFondo').onclick = null;                   // no se cierra tocando afuera: hay que leerlo
      DR.$('#hAvisosOk').onclick = function () { NUBE.avisos = []; DR.guardar('tcu.avisos', []); DR.cerrarHoja(); };
    });
};

/** Fila de uva_ciclos → registro con la forma de TC.nuevo (+ origen, ámbito y la parte de planta). */
NUBE.aRegistro = function (f) {
  var g = f.registro || {}, etapas = {};
  TC.TODAS.forEach(function (e) { etapas[e.id] = { ini: '', fin: '', com: '', causa: '', editado: false }; });
  (Array.isArray(f.etapas) ? f.etapas : []).forEach(function (x) {
    var e = TC.E[x.id] || TC.TODAS.filter(function (y) { return y.n === Number(x.n); })[0];
    if (!e) return;
    etapas[e.id] = { ini: x.inicio || '', fin: x.fin || '', com: x.comentario || '', causa: x.causa || '', editado: x.editado === 'Sí' };
  });
  var txt = function (v) { return v === null || v === undefined ? '' : String(v); };
  return {
    id: f.id, origen: f.origen, ambito: f.ambito || 'Campo', nube: true,
    campana: f.campana || g.campana || '', fecha: f.fecha || '', zona: CAT.limpiar(f.zona || g.zona), fundo: CAT.limpiar(f.fundo || g.fundo),
    lote: CAT.limpiar(f.lote || g.lote), sublote: txt(g.sublote) || '-', pasada: txt(g.pasada), color: txt(g.color),
    variedad: CAT.normVariedad(f.variedad || g.variedad), grupo: CAT.limpiar(f.grupo || g.grupo), pallet: txt(f.pallet || g.pallet),
    jabas: txt(g.jabas), zunchos: txt(g.zunchos), placa: txt(f.placa || g.placa), palletsTot: txt(g.palletsTot), palletsCarg: txt(g.palletsCarg),
    jabasLec: txt(g.jabasLec), jabasRem: txt(g.jabasRem), jabasTot: txt(g.jabasTot), zunchosCA: txt(g.zunchosCA), sinRemontado: txt(g.sinRemontado), sinZunchoCA: txt(g.sinZunchoCA),
    cargaTot: txt(g.cargaTot), cargaCarg: txt(g.cargaCarg), t: g.marcas && typeof g.marcas === 'object' ? g.marcas : {}, union: g.union === true || undefined,
    planta: CAT.limpiar(f.planta_destino || f.planta || g.planta), observacion: txt(g.observacion),
    // «Cerrado» en campo, o en planta cuando el camión ya abasteció.
    estado: /cerrad/i.test(f.estado || g.estado || '') ? 'cerrado' : 'borrador',
    registrador: f.registrador || f.planta_usuario || '', dispositivo: f.dispositivo || '', usuario_id: f.usuario_id,
    creado: g.creado || '', actualizado: f.actualizado_en || '', etapas: etapas,
    pl: {
      vinculado: !!f.vinculado, linea: f.linea || '', usuario: f.planta_usuario || '',
      llegada: f.hora_llegada, recepcion: f.hora_recepcion, iniDescarga: f.ini_descarga, finDescarga: f.fin_descarga, iniAbast: f.ini_abastecimiento,
      espRecepcion: NUBE.n(f.t_espera_recepcion), espDescarga: NUBE.n(f.t_espera_descarga), descarga: NUBE.n(f.t_descarga),
      espAbast: NUBE.n(f.t_espera_abastecimiento), enPlanta: NUBE.n(f.t_en_planta), cicloCompleto: NUBE.n(f.t_ciclo_completo)
    }
  };
};
NUBE.n = function (v) { return v === null || v === undefined || v === '' ? null : Number(v); };

/**
 * Lista unida: todo lo de la base + lo del equipo que aún no está allá o tiene cambios sin subir
 * (en ese caso manda lo del equipo, con la parte de planta que ya tenga la base).
 */
NUBE.todos = function () {
  var porId = {}, lista = [];
  NUBE.filas.forEach(function (r) { porId[r.id] = r; lista.push(r); });
  TC.registros().forEach(function (l) {
    var n = porId[l.id];
    if (n && !TC.pendiente(l)) { n.local = true; return; }
    var copia = Object.assign({}, l, { origen: 'integra', ambito: n ? n.ambito : 'Campo', local: true, sinSubir: TC.pendiente(l), pl: n ? n.pl : null });
    if (n) lista[lista.indexOf(n)] = copia; else lista.push(copia);
  });
  return lista.sort(function (a, b) { return (b.fecha || '').localeCompare(a.fecha || '') || String(b.creado || b.actualizado).localeCompare(String(a.creado || a.actualizado)); });
};

NUBE.ORIGEN = { apk: 'APK', integra: 'Integra', planta: 'Planta' };
/** [texto, clase] del estado para la lista unida. */
NUBE.etiqueta = function (r) {
  if (r.local && (r.sinSubir || !r.nube)) return TC.etiquetaEstado(r);
  var o = NUBE.ORIGEN[r.origen] || r.origen;
  if (r.estado === 'cerrado') return [o + ' · ' + (r.ambito === 'Campo' ? 'cerrado' : r.ambito), 'subido'];
  return [o + ' · en proceso', ''];
};

/** Hoja de solo lectura para un pallet que no está en este equipo (otro celular, la APK o Planta). */
NUBE.verDetalle = function (r) {
  var c = TC.calcular(r), p = r.pl || {};
  var fila = function (t, a, b, min, espera) {
    return '<tr' + (espera ? ' class="fila-espera"' : '') + '><td>' + t + '</td><td class="n">' + (a ? DR.hhmm(a) : '') + (b ? '–' + DR.hhmm(b) : '') + '</td><td class="n">' + RSU.mmss(min) + '</td></tr>';
  };
  var filas = TC.activas(r).map(function (e) {
    var x = r.etapas[e.id], k = c.etapas[e.id];
    return (k.espera !== null ? fila('Espera antes de ' + e.minus, '', '', k.espera, true) : '') +
      fila('<i style="background:' + e.color + '"></i>' + e.pos + '. ' + DR.esc(e.nombre), x.ini, x.fin, k.min);
  }).join('');
  if (p.llegada || p.recepcion || p.iniDescarga) {
    filas += '<tr><td colspan="3" style="padding-top:12px;font-weight:600">Planta' + (p.linea ? ' · línea ' + DR.esc(p.linea) : '') + '</td></tr>' +
      fila('Espera de recepción', p.llegada, p.recepcion, p.espRecepcion, true) + fila('Espera de descarga', p.recepcion, p.iniDescarga, p.espDescarga, true) +
      fila('Descarga', p.iniDescarga, p.finDescarga, p.descarga) + fila('Espera de abastecimiento', p.finDescarga, p.iniAbast, p.espAbast, true);
  }
  DR.hoja('<h3>' + DR.esc(TC.titulo(r)) + '</h3>' +
    '<p style="color:var(--texto-2);font-size:13.5px">' + DR.fechaCorta(r.fecha) + ' · ' + DR.esc([r.zona, r.fundo, r.variedad, r.grupo].filter(Boolean).join(' · ')) +
      (r.placa ? ' · Placa ' + DR.esc(r.placa) : '') + (r.planta ? ' → ' + DR.esc(r.planta) : '') + '</p>' +
    '<p class="ayuda-campo">' + DR.esc(NUBE.etiqueta(r)[0]) + ' · registró ' + DR.esc(r.registrador || '—') + (r.dispositivo ? ' (' + DR.esc(r.dispositivo) + ')' : '') + ' · ' + DR.esc(r.id) + '</p>' +
    '<div style="max-height:52vh;overflow:auto"><table class="tabla"><tr><th>Tramo</th><th class="n">Hora</th><th class="n">min:seg</th></tr>' + filas + '</table></div>' +
    '<p style="margin:10px 0 14px"><b>Ciclo de campo: ' + RSU.mmss(c.total) + '</b>' + (p.cicloCompleto !== null && p.cicloCompleto !== undefined ? ' · Ciclo completo (hasta abastecimiento): <b>' + RSU.mmss(p.cicloCompleto) + '</b>' : '') + '</p>' +
    (NUBE.puedeContinuar(r) ? '<button class="btn verde bloque" id="hSeguir" type="button" style="margin-bottom:8px">' + (r.estado === 'cerrado' ? 'Corregir este pallet en este equipo' : 'Continuar este pallet en este equipo') + '</button>' +
      '<p class="ayuda-campo" style="margin:-2px 0 10px">Los dos equipos pueden seguirlo a la vez (ej. el auxiliar desde la carga), aunque estén sin señal: Integra junta lo de ambos y, si los dos cambian la misma hora, vale la que se tomó después.</p>' : '') +
    '<button class="btn bloque" id="hCerrar" type="button">Cerrar</button>', function () {
      DR.$('#hCerrar').onclick = DR.cerrarHoja;
      if (DR.$('#hSeguir')) DR.$('#hSeguir').onclick = function () { DR.cerrarHoja(); NUBE.continuar(r); };
    });
};

/** Pallets de Integra (la APK escribe en su propia hoja) de cualquier persona: si se ven aquí, el usuario
 *  tiene asignado su fundo (la base filtra igual al leer y al guardar). Los cerrados, para corregirlos. */
NUBE.puedeContinuar = function (r) {
  return !TC.obtener(r.id) && r.origen === 'integra' && !!AT.perfil && (!PERM.soloPropios() || PERM.esMio(r));
};
/** Copia el pallet de Integra a este equipo (ya «subido»: no se reenvía hasta que se marque algo) y lo abre. */
NUBE.continuar = function (r) {
  var ahora = new Date().toISOString(), base = TC.nuevo(), local = {};
  Object.keys(base).forEach(function (k) { local[k] = r[k] !== undefined ? r[k] : base[k]; });
  local.etapas = JSON.parse(JSON.stringify(r.etapas));
  local.t = JSON.parse(JSON.stringify(r.t || {}));
  if (r.union) local.union = true;
  local.estado = r.estado === 'cerrado' ? 'cerrado' : 'borrador';
  local.creado = r.creado || ahora;
  local.actualizado = ahora; local.subidoMod = ahora; local.subido = ahora; local.error = '';
  TC.guardarRegistro(local, true);
  DR.toast('Pallet ' + TC.titulo(local) + ' traído a este equipo' + (local.estado === 'cerrado' ? ': toca «Corregir una etapa».' : ': sigue con la siguiente etapa.'), 'ok');
  REG.abrir(local.id);
};

/** Abre el pallet: si está en este equipo se edita; si no, se ve (solo lectura). */
NUBE.abrir = function (id) {
  if (TC.obtener(id)) { REG.abrir(id); return; }
  var r = NUBE.todos().filter(function (x) { return x.id === id; })[0];
  if (r) NUBE.verDetalle(r);
};
