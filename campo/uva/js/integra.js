/* ============================================================================
 * integra.js — SUBIDA INCREMENTAL A INTEGRA (Supabase), en lugar de sheets.js de la APK
 * Mismo esquema que la APK: todo se guarda primero en el equipo; cuando hay señal se
 * envían, de uno en uno, los registros nuevos o editados después de su última subida
 * (y en vivo los pallets en proceso). El paquete es EXACTAMENTE el que la APK manda a
 * su Google Sheet: rpc_uva_guardar_campo hace «upsert» por ID (UV-IN-…), nunca duplica,
 * y lo guarda en uva_ciclos junto a los de la APK (UV-EQ-…), sin chocar.
 * Se conserva el nombre SHEETS para no tocar registrar.js ni vistas.js.
 * ==========================================================================*/

var SHEETS = { subiendo: false };

SHEETS.hayRed = function () { return navigator.onLine !== false; };
/** Con sesión de Integra siempre hay a dónde subir. */
SHEETS.configurado = function () { return !!(window.AT && AT.perfil); };

SHEETS.SIN_RED = /failed to fetch|networkerror|network request failed|load failed|fetch|timeout|aborted/i;

/** Llama a la RPC con el paquete; los errores de red se traducen para cortar la subida. */
SHEETS.llamar = function (cuerpo) {
  if (!SHEETS.hayRed()) return Promise.reject(new Error('Sin conexión con Integra. Revisa la red.'));
  return sb.rpc('rpc_uva_guardar_campo', { p_payload: cuerpo }).then(function (r) {
    if (r.error) {
      var m = r.error.message || '';
      if (SHEETS.SIN_RED.test(m)) throw new Error('Sin conexión con Integra. Revisa la red.');
      if (/JWT|sesi[oó]n/i.test(m)) throw new Error('Tu sesión venció: vuelve a entrar a Integra (los registros siguen en el equipo).');
      throw new Error(m || 'Integra rechazó el registro.');
    }
    return r.data || { ok: true };
  }, function (e) {
    throw new Error(SHEETS.SIN_RED.test(String(e && e.message)) ? 'Sin conexión con Integra. Revisa la red.' : String(e && e.message || e));
  });
};

SHEETS.probar = function () {
  return sb.rpc('rpc_uva_config').then(function (r) {
    if (r.error) throw new Error(r.error.message);
    return { hoja: 'Integra' };
  });
};

SHEETS.paquete = function (r) {
  var c = TC.calcular(r), sit = TC.situacion(r), fl = TC.flujo(r);
  var cch = function (v) { return fl.id === 'cch' ? (v || '') : undefined; };
  var r1 = function (v) { return v === null || v === undefined ? '' : Math.round(v * 10) / 10; };
  var nombre = function (id) { return id ? TC.E[id].nombre : ''; };
  return {
    // soporta_rechazo (0074): si Integra no acepta el pallet responde {rechazado, motivo} en vez de un error.
    accion: 'guardar', app: 'Integra · Tiempo Ciclo Uva v' + DR.VERSION, soporta_rechazo: 'si',
    registrador: r.registrador || TC.cfg.usuario, dispositivo: r.dispositivo || TC.cfg.dispositivo,
    registro: {
      id: r.id, semana: TC.semana(r.fecha), fecha: r.fecha, campana: r.campana, zona: r.zona, fundo: r.fundo, lote: r.lote,
      sublote: r.sublote, pasada: r.pasada, color: r.color, variedad: r.variedad, grupo: r.grupo, pallet: r.pallet,
      jabas: r.jabas, zunchos: r.zunchos, placa: r.placa, palletsTot: r.palletsTot, palletsCarg: r.palletsCarg,
      cargaTot: r.cargaTot || '', cargaCarg: r.cargaCarg || '', planta: r.planta,
      // Hora en que se tomó cada dato en el celular: Integra junta versiones del mismo ciclo por ella (0057).
      marcas: r.t || {}, union: r.union ? true : undefined, editadoPor: TC.cfg.usuario,
      // Solo Casa Chica: los demás fundos envían el mismo paquete de siempre.
      flujo: fl.id === 'cch' ? fl.nombre : undefined, sector: fl.id === 'cch' ? CAT.sector(r.fundo, r.lote) : undefined,
      jabasLec: cch(r.jabasLec), jabasRem: cch(r.jabasRem), jabasTot: cch(r.jabasTot), zunchosCA: cch(r.zunchosCA), sinRemontado: cch(r.sinRemontado), sinZunchoCA: cch(r.sinZunchoCA),
      minTotal: r1(c.total), minConformacion: r1(c.conformacion), minEtapas: r1(c.suma), minEsperas: r1(c.esperas), metaTotal: c.meta || '',
      enMeta: c.enMeta === null ? '' : (c.enMeta ? 'Sí' : 'No'), atipico: c.atipico ? 'Sí' : '',
      lenta: nombre(c.lenta), mayorEspera: nombre(c.mayorEspera),
      observacion: r.observacion || '', creado: r.creado, modificado: r.actualizado,
      estado: r.estado === 'cerrado' ? 'Cerrado' : (TC.enProceso(r) ? 'En proceso' : 'Sin iniciar'),
      etapaActual: r.estado === 'cerrado' ? '' : sit.etapa, situacion: r.estado === 'cerrado' ? '' : sit.estado, desde: r.estado === 'cerrado' ? '' : sit.desde,
      // El ámbito real (Campo / Ciclo completo) lo pone Integra según si Planta lo continúa.
      ambito: 'Campo',
      // En Integra el catálogo viene de la base (no hay JSON firmado): la trazabilidad es el usuario con sesión.
      permisosPerfil: 'Integra', permisosVersion: '', permisosFirma: '', permisosHash: ''
    },
    // n = número fijo de la etapa en Integra (planta y camión buscan por él); orden = el del flujo del fundo.
    etapas: fl.etapas.map(function (e) {
      var x = r.etapas[e.id], k = c.etapas[e.id];
      return { n: e.n, orden: fl.id === 'cch' ? e.pos : undefined, id: e.id, etapa: e.nombre, inicio: x.ini, fin: x.fin, minutos: r1(k.min), espera: r1(k.espera), meta: k.meta,
        enMeta: k.min === null || !k.meta ? '' : (k.min <= k.meta ? 'Sí' : 'No'), causa: x.causa || '', comentario: x.com || '', editado: x.editado ? 'Sí' : '' };
    })
  };
};

/* ------------------------------ pallets que Integra rechaza ------------------------------
 * Antes un rechazo (ej. «No tienes asignado el fundo…» tras rotar fundos) se reenviaba cada 30 s
 * para siempre: el 30-nov un solo celular hizo 2 939 envíos rechazados. Ahora el pallet queda
 * «rechazado» en el equipo (no se pierde), se reintenta a los 5, 15 y luego cada 60 min, y de
 * inmediato si el usuario lo edita o toca «Subir». Integra guarda el paquete y el motivo (0074). */
SHEETS.ESPERAS = [5, 15, 60];
SHEETS.enEspera = function (r) {
  var x = r.rechazo;
  return !!(x && x.mod === r.actualizado && Date.now() < x.proximo);
};
SHEETS.porSubir = function (r) { return TC.pendiente(r) && !SHEETS.enEspera(r); };
SHEETS.marcarRechazo = function (r, motivo) {
  var act = TC.obtener(r.id);
  if (!act) return;
  var antes = act.rechazo && act.rechazo.motivo === motivo ? act.rechazo.intentos : 0;
  var min = SHEETS.ESPERAS[Math.min(antes, SHEETS.ESPERAS.length - 1)];
  act.rechazo = { motivo: motivo, intentos: antes + 1, mod: act.actualizado, en: new Date().toISOString(), proximo: Date.now() + min * 60000 };
  act.error = motivo;
  TC.guardarRegistro(act, true);
  if (!antes) DR.toast('Integra no aceptó el pallet ' + TC.titulo(act) + ': ' + motivo + ' Sigue guardado en este equipo.', 'error');
};

/**
 * Por qué hay cambios «por subir», en palabras del usuario. Antes siempre decía «se suben solos
 * apenas hay señal», aunque hubiera señal y el motivo fuera otro (rechazo, sesión vencida…).
 * Devuelve { n, texto } (texto vacío si no hay nada pendiente).
 */
SHEETS.motivoPendiente = function () {
  var pend = TC.registros().filter(TC.pendiente), n = pend.length;
  if (!n) return { n: 0, texto: '' };
  var rech = pend.filter(function (r) { return r.rechazo && r.rechazo.mod === r.actualizado; });
  var cortado = pend.filter(function (r) { return !r.rechazo && r.error && /sesión|conexión|tiempo de espera/i.test(r.error); });
  var partes = [];
  if (!SHEETS.hayRed()) partes.push('<b>' + n + '</b> cambio(s) guardados en este equipo. <b>Sin señal</b>: se suben solos cuando vuelva.');
  else if (!SHEETS.configurado()) partes.push('<b>' + n + '</b> cambio(s) por subir: <b>inicia sesión</b> en Integra para subirlos.');
  else if (SHEETS.subiendo) partes.push('Subiendo <b>' + n + '</b> cambio(s)…');
  else {
    var normales = n - rech.length - cortado.length;
    if (normales > 0) partes.push('<b>' + normales + '</b> cambio(s) recién hechos: se suben solos en unos segundos.');
    if (cortado.length) partes.push('<b>' + cortado.length + '</b> no se pudieron subir: ' + DR.esc(cortado[0].error) +
      (/sesión/i.test(cortado[0].error) ? ' Vuelve a entrar con tu usuario.' : ' Se reintenta solo cada 30 s.'));
  }
  if (rech.length) {
    var r0 = rech[0], prox = r0.rechazo.proximo ? DR.hhmm(new Date(r0.rechazo.proximo).toISOString()) : '';
    partes.push('<b>' + rech.length + '</b> pallet(s) <b>no aceptados por Integra</b> (' + DR.esc(TC.titulo(r0)) + (rech.length > 1 ? ' y otros' : '') + '): ' +
      DR.esc(r0.rechazo.motivo) + ' Siguen guardados en este equipo' + (prox ? '; se reintenta a las ' + prox : '') + ' o toca «Subir» en Registros.');
  }
  return { n: n, texto: partes.join('<br>') };
};

SHEETS.subirPendientes = function (aviso, manual) {
  aviso = aviso || function () {};
  if (SHEETS.subiendo) return Promise.reject(new Error('Ya hay una subida en curso.'));
  if (!SHEETS.configurado()) return Promise.reject(new Error('Inicia sesión en Integra para subir.'));
  if (!SHEETS.hayRed()) return Promise.reject(new Error('No hay conexión. Tus registros siguen guardados en el equipo.'));
  SHEETS.subiendo = true;
  // Con «Subir» (manual) se reintentan también los rechazados que estaban esperando.
  var pend = TC.registros().filter(manual ? TC.pendiente : SHEETS.porSubir).reverse(), hechos = 0, errores = 0;

  /** Primero las bajas: registros eliminados en el equipo que ya estaban en Integra. */
  function bajas() {
    var b = TC.cfg.bajas[0];
    if (!b) return Promise.resolve();
    return SHEETS.llamar({ accion: 'eliminar', registro: { id: b.id }, registrador: b.registrador, dispositivo: b.dispositivo })
      .then(function () { TC.cfg.bajas.shift(); TC.guardarCfg(); return bajas(); });
  }

  function siguiente(i) {
    if (i >= pend.length) return Promise.resolve({ total: pend.length, hechos: hechos, errores: errores });
    var r = pend[i], modEnviado = r.actualizado;
    aviso({ total: pend.length, hechos: hechos });
    return SHEETS.llamar(SHEETS.paquete(r)).then(function (res) {
      if (res && res.rechazado) {
        errores++;
        SHEETS.marcarRechazo(r, res.motivo || 'Integra rechazó el registro.');
        return siguiente(i + 1);
      }
      // Eliminado en Integra o de otra persona (usuario en «Solo sus ciclos»): se borra la copia del equipo.
      if (res && (res.eliminado || res.ajeno)) {
        TC.olvidar(r.id);
        NUBE.avisar(res.eliminado
          ? 'Pallet ' + TC.titulo(r) + ' fue eliminado en Integra. Lo que marcaste después no se guardó porque el pallet ya no existe allá.'
          : 'Pallet ' + TC.titulo(r) + ' es de ' + (res.registrador || 'otra persona') + ' y tu usuario está en «Solo sus ciclos». Sigue guardado en Integra.',
          res.eliminado ? 'eliminado' : 'permiso');
        hechos++;
        return siguiente(i + 1);
      }
      // Integra pudo unirlo a otro ciclo del mismo N° de pallet (otro ID) y devuelve el ciclo combinado.
      var act = res && res.id && res.id !== r.id ? TC.renombrar(r.id, res.id) : TC.obtener(r.id);
      if (act) {
        // Con otro ID se vuelve a subir con el vigente (Integra ya tiene lo combinado; no duplica).
        act.subidoMod = res && res.id && res.id !== r.id ? '' : modEnviado; act.subido = new Date().toISOString(); act.error = ''; delete act.rechazo;
        // Lo que otra persona tomó en este ciclo entra al equipo; se vuelve a subir para recalcular minutos y esperas.
        if (res && res.fila && TC.fusionar(act, NUBE.aRegistro(res.fila))) act.actualizado = new Date().toISOString();
        TC.guardarRegistro(act, true); SHEETS.ponerLlegada(act, res);
        if (window.REG && REG.id === act.id && REG.vista === 'wiz' && DR.vista === 'registrar' && act.actualizado !== act.subidoMod) REG.pintarWiz(DR.$('#contenido'), act, 0);
      }
      hechos++;
      return siguiente(i + 1);
    }, function (e) {
      errores++;
      if (/conexión|tiempo de espera|sesión venció/i.test(e.message)) {
        var act = TC.obtener(r.id);
        if (act) { act.error = e.message; TC.guardarRegistro(act, true); }
        return { total: pend.length, hechos: hechos, errores: errores, cortado: e.message };
      }
      // Integra lo rechazó (no es la señal): se espera antes de reintentar (base sin 0074 o otro motivo).
      SHEETS.marcarRechazo(r, e.message);
      return siguiente(i + 1);
    });
  }
  return bajas().then(function () { return siguiente(0); }, function (e) {
    if (/conexión|tiempo de espera|sesión venció/i.test(e.message)) return { total: pend.length, hechos: 0, errores: 1, cortado: e.message };
    TC.cfg.bajas.shift(); TC.guardarCfg();
    return siguiente(0);
  }).then(function (res) {
    SHEETS.subiendo = false;
    TC.cfg.sheets.ultimaSubida = new Date().toISOString();
    TC.guardarCfg();
    return res;
  }, function (e) { SHEETS.subiendo = false; throw e; });
};

SHEETS.subir = function (silencioso) {
  return SHEETS.subirPendientes(null, !silencioso).then(function (res) {
    var msg = res.total ? res.hechos + ' de ' + res.total + ' subido(s)' + (res.errores ? ' · ' + res.errores + ' con error' : '') : 'No había nada pendiente.';
    if (!silencioso || res.hechos) DR.toast(res.cortado ? res.cortado + ' ' + msg : msg, res.errores ? 'error' : 'ok');
    APP.estado();
    return res;
  }, function (e) {
    if (!silencioso) DR.toast(e.message, 'error');
    APP.estado();
    throw e;
  });
};

/* ------------------------------ llegada del camión (compartida con Planta) ------------------------------
 * El fin de la etapa 8 (Traslado a planta) es la llegada del camión: la marca campo o planta, la que
 * llegue primero. Si la marcó planta, aquí se completa la etapa 8 (y se vuelve a subir igual).
 * Desde 0063 también llega la de otro pallet del mismo camión (misma placa, salida a ± 30 min). */
SHEETS.ponerLlegada = function (r, d) {
  if (!r || !d || !d.llegada || r.estado === 'cerrado') return;
  var x = r.etapas.tra;
  if (x.fin) return;
  if (!x.ini) x.ini = r.etapas.car.fin || '';
  x.fin = new Date(d.llegada).toISOString();
  x.porPlanta = true; x.editado = false;
  // 0063: la llegada puede venir de otro pallet del mismo camión (misma placa, salida a ± 30 min).
  if (d.llegada_por === 'camion') x.porCamion = true; else delete x.porCamion;
  if (!r.planta && d.planta) r.planta = d.planta;
  TC.guardarRegistro(r); ALERTAS.sync(r);
  DR.toast((x.porCamion ? 'Llegada tomada de otro pallet del mismo camión' : 'Planta marcó la llegada del camión') +
    (r.placa ? ' ' + r.placa : '') + ' · ' + DR.hhmm(x.fin) + '.', 'info');
  if (DR.vista === 'registrar' && window.REG && REG.id === r.id && REG.vista === 'wiz') REG.pintarWiz(DR.$('#contenido'), r, 0);
  SHEETS.pronto();
};

/** Consulta las llegadas que marcó planta para los pallets en curso ya subidos (con placa).
 *  Como máximo una vez por minuto y solo con la app a la vista (antes: cada 30 s, ~5 000 consultas/día). */
SHEETS.LLEGADAS_CADA = 60000;
SHEETS.llegadas = function () {
  if (document.hidden || (SHEETS._llegadasT && Date.now() - SHEETS._llegadasT < SHEETS.LLEGADAS_CADA)) return;
  var ids = TC.registros().filter(function (r) {
    return r.estado !== 'cerrado' && r.subidoMod && r.placa && !r.etapas.tra.fin;
  }).map(function (r) { return r.id; });
  if (!ids.length || SHEETS._consultando) return;
  SHEETS._consultando = true; SHEETS._llegadasT = Date.now();
  sb.rpc('rpc_uva_campo_llegadas', { p_ids: ids }).then(function (res) {
    SHEETS._consultando = false;
    (res.data || []).forEach(function (d) { SHEETS.ponerLlegada(TC.obtener(d.id), d); });
    APP.estado();
  }, function () { SHEETS._consultando = false; });
};

/** Automática: al cerrar un registro, al volver la señal y cada 2 minutos. */
SHEETS.auto = function () {
  if (!SHEETS.configurado() || !SHEETS.hayRed()) return;
  SHEETS.llegadas();
  if (SHEETS.subiendo) { SHEETS._otraVez = true; return; }
  SHEETS.lotesNuevos();
  if (!TC.registros().some(SHEETS.porSubir) && !TC.cfg.bajas.length) return;
  SHEETS.subir(true).then(function () {
    if (DR.vista === 'registros' || (DR.vista === 'registrar' && REG.vista === 'lista')) APP.ir(DR.vista, true);
    if (SHEETS._otraVez) { SHEETS._otraVez = false; SHEETS.auto(); }
  }, function () { SHEETS._otraVez = false; });
};

/** Lotes digitados que no estaban en el catálogo (CAT.agregarLote): se guardan en Integra para todos. */
SHEETS.lotesNuevos = function () {
  var l = TC.cfg.lotesNuevos || [];
  if (!l.length || SHEETS._lotes) return;
  SHEETS._lotes = true;
  var x = l[0];
  sb.rpc('rpc_uva_lote_nuevo', { p_fundo: x[1], p_lote: x[2], p_variedad: x[3] || '' }).then(function (res) {
    SHEETS._lotes = false;
    // Sin señal o la base aún sin rpc_uva_lote_nuevo (0057): se reintenta luego. Si Integra lo rechaza, queda solo aquí.
    if (res.error && (SHEETS.SIN_RED.test(res.error.message || '') || /function|funci[oó]n|schema cache/i.test(res.error.message || ''))) return;
    TC.cfg.lotesNuevos.shift(); TC.guardarCfg();
    SHEETS.lotesNuevos();
  }, function () { SHEETS._lotes = false; });
};

/** Envío «en vivo»: unos segundos después de cada Iniciar/Terminar (agrupa toques seguidos). */
SHEETS.pronto = function () {
  clearTimeout(SHEETS._prontoT);
  SHEETS._prontoT = setTimeout(SHEETS.auto, 2500);
};
