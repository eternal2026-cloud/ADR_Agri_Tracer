/* ============================================================================
 * datos.js — DATOS DEL ESTUDIO DE PORTABIN (namespace PB)
 * Tablas pb_opciones, pb_registros, pb_recorridos. Lectura con sb.from(); escritura
 * SOLO por RPC (rpc_pb_guardar_registro / _recorrido / rpc_pb_borrar_*).
 *
 * Todo se guarda PRIMERO en el celular y luego sube:
 *   integra.portabin.datos  → copia local { reg: {id: fila}, rec: {id: fila} } (lo último que se vio
 *                              o se tocó aquí; la cola manda sobre lo del servidor).
 *   integra.portabin.cola   → operaciones en orden: { op: 'reg'|'rec'|'borrarRec'|'borrarReg', id, reg, claves:[], t }.
 *                              Dos cambios seguidos del mismo registro/recorrido se juntan en una sola
 *                              entrada (las claves se suman). Los ids los genera el celular (uuid):
 *                              reintentar no duplica (upsert idempotente en el servidor).
 * Se reintenta al abrir la app, al volver la señal y con el botón de actualizar.
 * Cálculos (segundos, metros, km/h, estado): js/calculo.js (PBC).
 * ==========================================================================*/
var PB = { opciones: [], geo: null, lotes: {}, _subiendo: null, _geoCarga: null, _opCarga: null };

PB.PREF = 'integra.portabin.';
PB.GEO_URL = '../uva/data/lotes_uva.geojson';
/** Días hacia atrás que trae la lista de Registrar (los pendientes de metros más viejos siguen en el celular). */
PB.DIAS_LISTA = 45;
/** Claves de pb_recorridos que el celular puede mandar (s_* las calcula el servidor). */
PB.CLAVES_REC = ['registro_id', 'numero', 'ingreso_ini', 'carga_ini', 'salida_ini', 'fin', 'pallets',
  'm_ingreso', 'm_carga', 'm_salida', 'ruta', 'metodo', 'nota'];
PB.CLAVES_REG = ['fecha', 'auxiliar', 'fundo', 'lote', 'portabin', 'tractor', 'tipo_suelo', 'condicion_suelo',
  'consideracion', 'observaciones', 'origen'];
/** Marcas del cronómetro en orden: inicio de cada tramo y fin. */
PB.MARCAS = ['ingreso_ini', 'carga_ini', 'salida_ini', 'fin'];

/* ------------------------------------------------ almacenamiento local */
PB.leer = function (k, def) {
  try { var v = localStorage.getItem(PB.PREF + k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
};
PB.escribir = function (k, v) {
  try {
    if (v === null || v === undefined) localStorage.removeItem(PB.PREF + k);
    else localStorage.setItem(PB.PREF + k, JSON.stringify(v));
    return true;
  } catch (e) { return false; }
};

PB.uuid = function () {
  if (window.crypto && typeof crypto.randomUUID === 'function') { try { return crypto.randomUUID(); } catch (e) { /* sin contexto seguro */ } }
  var b = [], i;
  if (window.crypto && crypto.getRandomValues) { var a = new Uint8Array(16); crypto.getRandomValues(a); for (i = 0; i < 16; i++) b.push(a[i]); }
  else for (i = 0; i < 16; i++) b.push(Math.floor(Math.random() * 256));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  var h = b.map(function (x) { return (x + 256).toString(16).slice(1); }).join('');
  return h.substring(0, 8) + '-' + h.substring(8, 12) + '-' + h.substring(12, 16) + '-' + h.substring(16, 20) + '-' + h.substring(20);
};

/* ------------------------------------------------ fechas */
PB.pad = function (n) { return (n < 10 ? '0' : '') + n; };
PB.localDe = function (d) {
  var p = PB.pad;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
};
PB.hoy = function () { return PB.localDe(new Date()).substring(0, 10); };
PB.haceDias = function (n) { return PB.localDe(new Date(Date.now() - n * 86400000)).substring(0, 10); };
PB.fecha = function (f) { return f ? f.substring(8, 10) + '/' + f.substring(5, 7) + '/' + f.substring(0, 4) : '—'; };
/** ISO → «07:42:15.318» (hora local con milisegundos). */
PB.horaMs = function (iso) {
  if (!iso) return '—';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return PB.localDe(d).substring(11, 19) + '.' + ('00' + d.getMilliseconds()).slice(-3);
};
PB.horaCorta = function (iso) { var h = PB.horaMs(iso); return h === '—' ? h : h.substring(0, 8); };

/* ------------------------------------------------ tramos (los define calculo.js) */
PB.tramos = function () {
  var l = (window.PBC && PBC.TRAMOS) || ['ingreso', 'carga', 'salida'];
  return l.map(function (x) { return typeof x === 'string' ? x : (x.k || x.id || x.clave); });
};
PB.tramoTxt = function (t) {
  var x = window.PBC && PBC.TXT && PBC.TXT[t];
  if (x && typeof x === 'object') x = x.t || x.titulo || x.nombre;
  return x || ({ ingreso: 'Ingreso', carga: 'Carga', salida: 'Salida' })[t] || t;
};
PB.mmss = function (s) {
  if (window.PBC && PBC.mmss) return PBC.mmss(s);
  if (s === null || s === undefined || isNaN(s)) return '—';
  s = Math.round(Number(s));
  return Math.floor(s / 60) + ':' + PB.pad(s % 60);
};
PB.metodoTxt = function (m) { return ({ GPS: 'GPS', REGLA: 'Regla', MANUAL: 'A mano' })[m] || ''; };

/* ------------------------------------------------ confirmación propia (no usa confirm del navegador) */
PB.confirmar = function (titulo, texto, si, peligro) {
  return new Promise(function (resolve) {
    UI.abrirHoja('<div class="pb-hoja"><h2>' + DR.esc(titulo) + '</h2>' + (texto ? '<p class="pb-hoja-txt">' + DR.esc(texto) + '</p>' : '') +
      '<div class="pb-hoja-acc"><button type="button" class="btn sec" id="pbConfNo">Cancelar</button>' +
      '<button type="button" class="btn ' + (peligro ? 'pb-btn-rojo' : 'verde') + '" id="pbConfSi">' + DR.esc(si || 'Aceptar') + '</button></div></div>');
    var listo = false, fin = function (v) { if (listo) return; listo = true; UI.cerrarHoja(); resolve(v); };
    DR.$('#pbConfNo').onclick = function () { fin(false); };
    DR.$('#pbConfSi').onclick = function () { fin(true); };
    DR.$('#hojaVelo').onclick = function () { fin(false); };
  });
};

/* ------------------------------------------------ opciones (pb_opciones) */
PB.cargarOpciones = function (forzar) {
  if (PB._opCarga && !forzar) return PB._opCarga;
  PB._opCarga = sb.from('pb_opciones').select('*').order('lista').order('orden').order('valor').then(function (r) {
    if (r.error) throw new Error(r.error.message);
    PB.opciones = r.data || [];
    PB.escribir('cache.opciones', PB.opciones);
    return PB.opciones;
  }).catch(function () {
    PB._opCarga = null;
    PB.opciones = PB.leer('cache.opciones', []) || [];   // sin señal: lo último visto
    return PB.opciones;
  });
  return PB._opCarga;
};
/** Valores activos de una lista ('TIPO_SUELO' | 'CONDICION_SUELO'). */
PB.opcionesDe = function (lista) {
  return PB.opciones.filter(function (o) { return o.lista === lista && o.activo !== false; })
    .sort(function (a, b) { return (a.orden || 0) - (b.orden || 0) || String(a.valor).localeCompare(String(b.valor), 'es'); })
    .map(function (o) { return o.valor; });
};

/* ------------------------------------------------ lotes y fundos (geojson de uva) */
PB.cargarGeo = function () {
  if (!PB._geoCarga) {
    PB._geoCarga = fetch(PB.GEO_URL, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('No se pudo leer el mapa de lotes (' + r.status + ').');
      return r.json();
    }).then(function (g) {
      try { localStorage.setItem(PB.PREF + 'cache.geo', JSON.stringify(g)); } catch (e) { /* sin espacio: queda la caché del navegador */ }
      return g;
    }).catch(function (e) {
      var g = PB.leer('cache.geo', null);
      if (g) return g;
      PB._geoCarga = null;
      throw e;
    }).then(function (g) {
      PB.geo = g;
      var por = {};
      (g.features || []).forEach(function (f) {
        var p = f.properties || {};
        if (!p.fundo || !p.lote_nombre) return;
        var l = por[p.fundo] = por[p.fundo] || [];
        var x = l.filter(function (y) { return y.lote === p.lote_nombre; })[0];
        if (x) x.ha = Math.round(((x.ha || 0) + (p.area_ha || 0)) * 100) / 100;
        else l.push({ lote: p.lote_nombre, ha: p.area_ha || null });
      });
      Object.keys(por).forEach(function (k) { por[k].sort(function (a, b) { return a.lote.localeCompare(b.lote, 'es', { numeric: true }); }); });
      PB.lotes = por;
      return g;
    });
  }
  return PB._geoCarga;
};
PB.fundos = function () {
  var l = Object.keys(PB.lotes).sort(function (a, b) { return a.localeCompare(b, 'es'); });
  var m = AT.perfil && !AT.esAdmin() ? (AT.perfil.fundos || []).filter(Boolean) : [];
  return m.length && l.some(function (f) { return m.indexOf(f) > -1; }) ? l.filter(function (f) { return m.indexOf(f) > -1; }) : l;
};
PB.lotesDe = function (fundo) { return PB.lotes[fundo] || []; };

/* ------------------------------------------------ copia local y cola */
PB.local = function () {
  var d = PB.leer('datos', null);
  if (!d || typeof d !== 'object') d = {};
  d.reg = d.reg || {}; d.rec = d.rec || {};
  return d;
};
PB.ponerLocal = function (d) {
  if (PB.escribir('datos', d)) return;
  // Sin espacio: se sueltan las copias ya subidas (lo pendiente nunca se borra).
  PB.podar(d, 0);
  PB.escribir('datos', d);
};
PB.cola = function () { var l = PB.leer('cola', []); return Array.isArray(l) ? l : []; };
PB.ponerCola = function (l) { PB.escribir('cola', l && l.length ? l : null); };
PB.nCola = function () { return PB.cola().length; };
/** Ids con algo sin subir (registros y recorridos). */
PB.enCola = function () {
  var r = {};
  PB.cola().forEach(function (it) { r[it.id] = it; });
  return r;
};

/** Quita del celular las copias ya subidas que no hacen falta (más viejas que `dias` y completas). */
PB.podar = function (d, dias) {
  var cola = PB.enCola(), limite = PB.haceDias(dias === undefined ? PB.DIAS_LISTA : dias), recsDe = {};
  Object.keys(d.rec).forEach(function (k) { var r = d.rec[k]; (recsDe[r.registro_id] = recsDe[r.registro_id] || []).push(r); });
  Object.keys(d.reg).forEach(function (id) {
    var g = d.reg[id], recs = recsDe[id] || [];
    var pendiente = cola[id] || recs.some(function (r) { return cola[r.id]; });
    var falta = PB.estado(recs) === 'PENDIENTE';
    if (pendiente || falta || (g.fecha || '') >= limite) return;
    delete d.reg[id];
    recs.forEach(function (r) { delete d.rec[r.id]; });
  });
};

/** Mete en la cola un cambio; si ya hay uno del mismo id y tipo, se juntan las claves. */
PB.encolar = function (op, id, claves, reg) {
  var l = PB.cola(), it = l.filter(function (x) { return x.op === op && x.id === id; })[0];
  if (it) {
    (claves || []).forEach(function (k) { if (it.claves.indexOf(k) < 0) it.claves.push(k); });
    delete it._error;
  } else l.push({ op: op, id: id, reg: reg || null, claves: (claves || []).slice(), t: Date.now() });
  PB.ponerCola(l);
  // Si se está subiendo, este cambio entra en otra vuelta al terminar la actual.
  if (PB._subiendo) PB._otraVuelta = true;
};

/* ------------------------------------------------ lecturas locales */
PB.registro = function (id) { return PB.local().reg[id] || null; };
PB.recorrido = function (id) { return PB.local().rec[id] || null; };
PB.recorridosDe = function (regId, d) {
  d = d || PB.local();
  return Object.keys(d.rec).map(function (k) { return d.rec[k]; }).filter(function (r) { return r.registro_id === regId; })
    .sort(function (a, b) { return (a.numero || 0) - (b.numero || 0); });
};
PB.estado = function (recs) {
  if (window.PBC && PBC.estadoRegistro) return PBC.estadoRegistro(recs || []);
  if (!recs || !recs.length) return 'SIN_RECORRIDOS';
  return recs.some(function (r) { return PB.tramos().some(function (t) { return !(Number(r['m_' + t]) > 0); }); }) ? 'PENDIENTE' : 'COMPLETO';
};
PB.estadoDe = function (regId) { return PB.estado(PB.recorridosDe(regId)); };
/** Todos los registros del celular, más nuevos primero. */
PB.registros = function () {
  var d = PB.local();
  return Object.keys(d.reg).map(function (k) { return d.reg[k]; }).sort(function (a, b) {
    return String(b.fecha || '').localeCompare(String(a.fecha || '')) || String(b.creado_en || '').localeCompare(String(a.creado_en || ''));
  });
};
PB.registrosHoy = function () { var h = PB.hoy(); return PB.registros().filter(function (r) { return r.fecha === h; }); };
/** Registros con recorridos a los que aún les faltan metros. */
PB.pendientes = function () { return PB.registros().filter(function (r) { return PB.estadoDe(r.id) === 'PENDIENTE'; }); };
PB.esMio = function (r) { return !r.creado_por || !AT.perfil || r.creado_por === AT.perfil.id; };
PB.puedeEditar = function (r) {
  if (!AT.perfil || !AT.puedeCapturar() || !AT.tieneAcceso('campo.portabin.evaluar')) return false;
  return !r || AT.esAdmin() || PB.esMio(r);
};
PB.siguienteNumero = function (regId) {
  return PB.recorridosDe(regId).reduce(function (m, r) { return Math.max(m, r.numero || 0); }, 0) + 1;
};

/** Segundos de cada tramo calculados en el celular (el servidor los recalcula al subir). */
PB.calcSegundos = function (rec) {
  var t = PB.tramos(), m = PB.MARCAS;
  t.forEach(function (tr, i) {
    var a = rec[m[i]] ? new Date(rec[m[i]]).getTime() : NaN, b = rec[m[i + 1]] ? new Date(rec[m[i + 1]]).getTime() : NaN;
    rec['s_' + tr] = isNaN(a) || isNaN(b) ? null : Math.round((b - a)) / 1000;
  });
  return rec;
};

/* ------------------------------------------------ escrituras (primero local, luego RPC) */
/** Guarda (crea o cambia) un registro. `p` lleva id; si falta, se genera. Devuelve la fila local. */
PB.guardarRegistro = function (p) {
  var d = PB.local(), id = p.id || PB.uuid(), nuevo = !d.reg[id];
  var fila = Object.assign({}, d.reg[id] || { id: id, codigo: null, origen: 'APP', creado_por: AT.perfil ? AT.perfil.id : null, creado_en: new Date().toISOString() });
  var claves = [];
  PB.CLAVES_REG.forEach(function (k) { if (p[k] !== undefined) { fila[k] = p[k]; claves.push(k); } });
  if (nuevo && claves.indexOf('origen') < 0) { fila.origen = 'APP'; claves.push('origen'); }
  fila.actualizado_en = new Date().toISOString();
  d.reg[id] = fila;
  PB.ponerLocal(d);
  PB.encolar('reg', id, claves, id);
  PB.subirPendientes(true);
  return fila;
};
/** Guarda (crea o cambia) un recorrido; solo se mandan las claves de `p`. */
PB.guardarRecorrido = function (p) {
  if (!p.id) p.id = PB.uuid();
  var d = PB.local(), prev = d.rec[p.id];
  var fila = Object.assign({ ruta: {}, metodo: {} }, prev || {}, { id: p.id });
  var claves = [];
  PB.CLAVES_REC.forEach(function (k) {
    if (p[k] === undefined) return;
    if ((k === 'ruta' || k === 'metodo') && p[k] && typeof p[k] === 'object') fila[k] = Object.assign({}, fila[k] || {}, p[k]);
    else fila[k] = p[k];
    claves.push(k);
  });
  if (!fila.registro_id) throw new Error('El recorrido no tiene registro.');
  if (!fila.numero) { fila.numero = PB.siguienteNumero(fila.registro_id); claves.push('numero'); }
  PB.calcSegundos(fila);
  fila.actualizado_en = new Date().toISOString();
  d.rec[p.id] = fila;
  PB.ponerLocal(d);
  PB.encolar('rec', p.id, claves, fila.registro_id);
  PB.subirPendientes(true);
  return fila;
};
/** Borra un recorrido: sale de inmediato del celular; en el servidor, cuando haya señal. */
PB.borrarRecorrido = function (id) {
  var d = PB.local(), r = d.rec[id];
  var l = PB.cola(), pendiente = l.filter(function (x) { return x.op === 'rec' && x.id === id; })[0];
  PB.ponerCola(l.filter(function (x) { return x.id !== id; }));
  delete d.rec[id];
  PB.ponerLocal(d);
  // Si nunca subió (estaba solo en la cola y sin fila del servidor) no hay nada que borrar allá.
  if (PB._subiendo || !(pendiente && r && !r._servidor)) PB.encolar('borrarRec', id, [], r ? r.registro_id : null);
  PB.subirPendientes(true);
};
PB.borrarRegistro = function (id) {
  var d = PB.local(), g = d.reg[id], recs = PB.recorridosDe(id, d), ids = {};
  ids[id] = true;
  recs.forEach(function (r) { ids[r.id] = true; delete d.rec[r.id]; });
  delete d.reg[id];
  PB.ponerLocal(d);
  PB.ponerCola(PB.cola().filter(function (x) { return !ids[x.id] && x.reg !== id; }));
  if (PB._subiendo || !(g && !g._servidor && !g.codigo)) PB.encolar('borrarReg', id, [], id);
  PB.subirPendientes(true);
};

/** jsonb de cada RPC: el id y solo las claves cambiadas (más registro_id y numero en recorridos). */
PB.payload = function (it, d) {
  if (it.op === 'reg') {
    var g = d.reg[it.id];
    if (!g) return null;
    var p = { id: it.id };
    it.claves.forEach(function (k) { p[k] = g[k] === undefined ? null : g[k]; });
    return p;
  }
  var r = d.rec[it.id];
  if (!r) return null;
  var q = { id: it.id, registro_id: r.registro_id, numero: r.numero };
  it.claves.forEach(function (k) { q[k] = r[k] === undefined ? null : r[k]; });
  return q;
};

/** Sube la cola en orden; un fallo deja ese cambio (y lo que depende de su registro) para después. */
PB.subirPendientes = function (silencioso) {
  // Pedido mientras ya sube (volvió la señal, cambio nuevo): al terminar se da otra vuelta.
  if (PB._subiendo) { PB._otraVuelta = true; return PB._subiendo; }
  if (!PB.cola().length) return Promise.resolve(0);
  var subidas = 0, quedan = 0, ultErr = '', trabados = {};
  var paso = function () {
    var cola = PB.cola(), it = cola.filter(function (x) { return !x._intentado; })[0];
    if (!it) return Promise.resolve();
    // Marca para no repetirlo en esta vuelta (se limpia al final).
    it._intentado = true;
    PB.ponerCola(cola);
    if (it.reg && trabados[it.reg]) { quedan++; return paso(); }
    var d = PB.local(), llamada;
    if (it.op === 'reg' || it.op === 'rec') {
      var p = PB.payload(it, d);
      if (!p) { PB.quitarDeCola(it); return paso(); }
      llamada = AT.rpc(it.op === 'reg' ? 'rpc_pb_guardar_registro' : 'rpc_pb_guardar_recorrido', { p: p });
    } else {
      llamada = AT.rpc(it.op === 'borrarReg' ? 'rpc_pb_borrar_registro' : 'rpc_pb_borrar_recorrido', { p_id: it.id });
    }
    return llamada.then(function (fila) {
      PB.alSubir(it, fila);
      subidas++;
    }).catch(function (e) {
      quedan++;
      ultErr = e && e.message ? e.message : String(e);
      if (it.reg) trabados[it.reg] = true;
      var l = PB.cola();
      l.forEach(function (x) { if (x.op === it.op && x.id === it.id) x._error = ultErr; });
      PB.ponerCola(l);
    }).then(paso);
  };
  PB._subiendo = paso().then(function () {
    var l = PB.cola();
    l.forEach(function (x) { delete x._intentado; });
    PB.ponerCola(l);
    PB._subiendo = null;
    if (PB._otraVuelta) {
      PB._otraVuelta = false;
      if (PB.cola().length) return PB.subirPendientes(silencioso);
    }
    if (!silencioso) {
      if (quedan) DR.toast('Quedan ' + quedan + ' cambio(s) sin subir' + (ultErr ? ': ' + ultErr : '.'), 'error');
      else if (subidas) DR.toast('Todo subido (' + subidas + ').');
    }
    PB.alCambiarCola();
    return quedan;
  }, function (e) {
    PB._subiendo = null;
    throw e;
  });
  return PB._subiendo;
};
PB.quitarDeCola = function (it) {
  PB.ponerCola(PB.cola().filter(function (x) { return !(x.op === it.op && x.id === it.id && x.t === it.t); }));
};
/** Tras subir: sale de la cola; la copia local toma la fila del servidor si no hubo otro cambio mientras subía. */
PB.alSubir = function (it, fila) {
  var l = PB.cola(), actual = l.filter(function (x) { return x.op === it.op && x.id === it.id; })[0];
  var cambio = actual && actual.claves.length > it.claves.length;
  if (actual && !cambio) l = l.filter(function (x) { return x !== actual; });
  else if (actual) actual.claves = actual.claves.filter(function (k) { return it.claves.indexOf(k) < 0; });
  PB.ponerCola(l);
  if (it.op !== 'reg' && it.op !== 'rec') return;
  if (!fila || typeof fila !== 'object' || Array.isArray(fila)) {
    if (Array.isArray(fila) && fila[0]) fila = fila[0]; else return;
  }
  var d = PB.local(), tabla = it.op === 'reg' ? d.reg : d.rec, loc = tabla[it.id];
  if (!loc) return;   // se borró mientras subía
  var nueva = Object.assign({}, loc, fila, { _servidor: true });
  if (cambio) (actual.claves || []).forEach(function (k) { nueva[k] = loc[k]; });
  if (it.op === 'rec') {
    ['ruta', 'metodo'].forEach(function (k) { if (!nueva[k] || typeof nueva[k] !== 'object') nueva[k] = loc[k] || {}; });
    if (cambio) PB.calcSegundos(nueva);
  }
  tabla[it.id] = nueva;
  PB.ponerLocal(d);
};
/** Lo llama la app para repintar el aviso de pendientes (se reemplaza en registro.js). */
PB.alCambiarCola = function () { /* registro.js */ };

/* ------------------------------------------------ lectura del servidor */
/** Trae filas de `tabla` en páginas de 1000. armar(q) agrega filtros. */
PB.paginado = function (tabla, armar, orden) {
  var PAG = 1000, filas = [];
  var pagina = function (desde) {
    var q = sb.from(tabla).select('*');
    if (armar) q = armar(q);
    (orden || ['id']).forEach(function (k) { q = q.order(k, { ascending: true }); });
    return q.range(desde, desde + PAG - 1).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      filas = filas.concat(r.data || []);
      return (r.data || []).length < PAG ? filas : pagina(desde + PAG);
    });
  };
  return pagina(0);
};
/** Recorridos de varios registros (en tandas de 120 ids). */
PB.recorridosDeIds = function (ids) {
  var tandas = [];
  for (var i = 0; i < ids.length; i += 120) tandas.push(ids.slice(i, i + 120));
  return Promise.all(tandas.map(function (t) {
    return PB.paginado('pb_recorridos', function (q) { return q.in('registro_id', t); }, ['registro_id', 'numero', 'id']);
  })).then(function (rs) { return rs.reduce(function (a, b) { return a.concat(b); }, []); });
};

/**
 * Mezcla filas del servidor con la copia local: lo que tiene cambios en cola conserva esas claves;
 * lo borrado en el celular (con borrado en cola) no vuelve. `todos`: el servidor trae TODO lo del rango
 * (lo subido que ya no está allá se borró en otro equipo y sale del celular).
 */
PB.mezclar = function (d, regs, recs, rango) {
  var cola = PB.cola(), cambios = {}, borrados = {};
  cola.forEach(function (it) {
    if (it.op === 'borrarReg' || it.op === 'borrarRec') borrados[it.id] = true;
    else { var c = cambios[it.id] = cambios[it.id] || []; it.claves.forEach(function (k) { c.push(k); }); }
  });
  var poner = function (tabla, fila) {
    if (borrados[fila.id]) return;
    var loc = tabla[fila.id], nueva = Object.assign({}, fila, { _servidor: true });
    if (loc && cambios[fila.id]) cambios[fila.id].forEach(function (k) { nueva[k] = loc[k]; });
    if (nueva.ruta === null || typeof nueva.ruta !== 'object') nueva.ruta = {};
    tabla[fila.id] = nueva;
  };
  var vistos = {};
  regs.forEach(function (g) { vistos[g.id] = true; poner(d.reg, g); });
  recs.forEach(function (r) {
    vistos[r.id] = true;
    if (r.metodo === null || typeof r.metodo !== 'object') r.metodo = {};
    poner(d.rec, r);
    if (cambios[r.id]) PB.calcSegundos(d.rec[r.id]);
  });
  if (rango) {
    // Subido antes y ya no está en el servidor dentro del rango consultado: se borró en otro equipo.
    Object.keys(d.reg).forEach(function (id) {
      var g = d.reg[id];
      if (g._servidor && !vistos[id] && !cambios[id] && rango(g)) {
        PB.recorridosDe(id, d).forEach(function (r) { if (!cambios[r.id]) delete d.rec[r.id]; });
        delete d.reg[id];
      }
    });
    Object.keys(d.rec).forEach(function (id) {
      var r = d.rec[id];
      if (r._servidor && !vistos[id] && !cambios[id] && d.reg[r.registro_id] && vistos[r.registro_id]) delete d.rec[id];
    });
  }
};

/** Lista de Registrar: registros desde hace PB.DIAS_LISTA días (de todos) con sus recorridos, mezclados con el celular. */
PB.cargarRecientes = function () {
  var desde = PB.haceDias(PB.DIAS_LISTA);
  return Promise.all([PB.cargarOpciones(),
    PB.paginado('pb_registros', function (q) { return q.gte('fecha', desde); }, ['fecha', 'id'])
  ]).then(function (r) {
    var regs = r[1];
    return PB.recorridosDeIds(regs.map(function (g) { return g.id; })).then(function (recs) {
      var d = PB.local();
      PB.mezclar(d, regs, recs, function (g) { return (g.fecha || '') >= desde; });
      PB.podar(d);
      PB.ponerLocal(d);
      PB.sinSenal = false;
      return d;
    });
  }).catch(function (e) {
    PB.sinSenal = true;
    PB.errorCarga = e && e.message ? e.message : String(e);
    return PB.local();   // sin señal: lo del celular
  });
};

/**
 * Para el Resumen y el Excel: TODO (paginado de a 1000) + lo del celular que aún no sube.
 * → Promise { registros, recorridos, opciones }
 */
PB.cargarTodo = function () {
  return Promise.all([
    PB.paginado('pb_registros', null, ['fecha', 'id']),
    PB.paginado('pb_recorridos', null, ['registro_id', 'numero', 'id']),
    PB.cargarOpciones(true)
  ]).then(function (r) {
    var d = { reg: {}, rec: {} }, loc = PB.local(), cola = PB.cola(), tocados = {};
    r[0].forEach(function (g) { d.reg[g.id] = g; });
    r[1].forEach(function (x) { d.rec[x.id] = x; });
    cola.forEach(function (it) { tocados[it.id] = it; });
    // La cola manda: lo cambiado aquí se ve tal cual, lo borrado aquí no aparece.
    Object.keys(tocados).forEach(function (id) {
      var it = tocados[id];
      if (it.op === 'borrarReg') { delete d.reg[id]; Object.keys(d.rec).forEach(function (k) { if (d.rec[k].registro_id === id) delete d.rec[k]; }); return; }
      if (it.op === 'borrarRec') { delete d.rec[id]; return; }
      var tabla = it.op === 'reg' ? 'reg' : 'rec';
      if (loc[tabla][id]) d[tabla][id] = Object.assign({}, d[tabla][id] || {}, loc[tabla][id], { _local: true });
    });
    var limpiar = function (x) { var y = Object.assign({}, x); delete y._servidor; return y; };
    return {
      registros: Object.keys(d.reg).map(function (k) { return limpiar(d.reg[k]); })
        .sort(function (a, b) { return String(a.fecha || '').localeCompare(String(b.fecha || '')) || String(a.codigo || '').localeCompare(String(b.codigo || '')); }),
      recorridos: Object.keys(d.rec).filter(function (k) { return d.reg[d.rec[k].registro_id]; }).map(function (k) { return limpiar(d.rec[k]); })
        .sort(function (a, b) { return String(a.registro_id).localeCompare(String(b.registro_id)) || (a.numero || 0) - (b.numero || 0); }),
      opciones: r[2] || []
    };
  });
};

/* ------------------------------------------------ sugerencias (portabin, tractor) */
PB.recordarUltimos = function (g) {
  var u = PB.leer('ultimos', {}) || {};
  ['portabin', 'tractor'].forEach(function (k) {
    var v = String(g[k] || '').trim();
    if (!v) return;
    var l = (u[k] || []).filter(function (x) { return x !== v; });
    l.unshift(v);
    u[k] = l.slice(0, 12);
  });
  if (g.fundo) u.fundo = g.fundo;
  if (g.auxiliar) u.auxiliar = g.auxiliar;
  PB.escribir('ultimos', u);
};
PB.sugerencias = function (k) {
  var u = (PB.leer('ultimos', {}) || {})[k] || [], vistos = {};
  var l = u.concat(PB.registros().map(function (g) { return String(g[k] || '').trim(); }));
  return l.filter(function (v) { if (!v || vistos[v]) return false; vistos[v] = true; return true; }).slice(0, 20);
};
