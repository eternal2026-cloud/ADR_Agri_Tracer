/* ============================================================================
 * datos.js — CONFIGURACIÓN, REGISTROS Y CÁLCULOS DEL TIEMPO DE CICLO DE UVA
 * Misma lógica que el tiempo de ciclo de arándano de Integra Operaciones
 * (SITIO_AGRITRACER · ciclos, trigger 0002_ciclos_cosecha.sql):
 *   · tiempo de etapa = fin − inicio (min)
 *   · espera = inicio de la etapa − fin de la etapa de la que depende (min); en las etapas en
 *     paralelo (traslado de jaba ↔ cosecha) 0 si se cruzan y, si no, la distancia absoluta
 *   · ciclo total = llegada a planta − el inicio más temprano de las etapas
 *   · el ciclo total solo se llena cuando todas las etapas están completas
 *   · semana = WEEKNUM(fecha) de Excel (semana que empieza en domingo)
 *   · ciclos atípicos (> 480 min) no entran en los promedios
 * Etapas y fórmulas de «T. de ciclo - Uva 26-27.xlsx» (hoja BD, Tabla3):
 *   T. CONFORMACIÓN DE CARGA = espera lecturado + lecturado + espera enzunchado +
 *   enzunchado + espera portabin + portabin + espera carga + carga + espera traslado.
 * Todo se guarda en el equipo (localStorage) y se sube luego a Google Sheets.
 * ==========================================================================*/

var TC = {};

/**
 * Las 8 etapas del flujo general, en el orden de la BD (el color sigue a la etapa, nunca al ranking).
 * dep: etapa que debe terminar antes (habilita la etapa y define su espera).
 * libre: se puede marcar sin esperar a su etapa previa. Cosecha, traslado de jaba y armado
 *        corren en paralelo; desde el lecturado el orden es obligatorio.
 * sinEspera: el armado de pallet corre en paralelo al traslado de jabas; la BD no mide su espera.
 */
TC.ETAPAS = [
  { id: 'cos', n: 1, nombre: 'Cosecha', dep: null, color: 'var(--e1)', desc: 'Cosecha de la pasada en el lote hasta completar las jabas.' },
  { id: 'tja', n: 2, nombre: 'Traslado de jaba a pallet', dep: 'cos', libre: true, color: 'var(--e2)', desc: 'Traslado de las jabas cosechadas al punto de armado. Puede ir en paralelo a la cosecha y al armado.' },
  { id: 'arm', n: 3, nombre: 'Armado de pallet', dep: 'cos', libre: true, sinEspera: true, color: 'var(--e3)', desc: 'Armado del pallet. Puede ir en paralelo a la cosecha y al traslado de jabas.' },
  { id: 'lec', n: 4, nombre: 'Lecturado', dep: 'arm', color: 'var(--e4)', desc: 'Lectura de códigos del pallet. Se habilita después del armado.' },
  { id: 'enz', n: 5, nombre: 'Enzunchado', dep: 'lec', color: 'var(--e5)', desc: 'Colocación de zunchos al pallet.' },
  { id: 'por', n: 6, nombre: 'Portabin', dep: 'enz', color: 'var(--e6)', desc: 'Movimiento del pallet con portabin hasta la zona de carga.' },
  { id: 'car', n: 7, nombre: 'Carga', dep: 'por', color: 'var(--e7)', desc: 'Carga del pallet al camión.' },
  { id: 'tra', n: 8, nombre: 'Traslado a planta', dep: 'car', color: 'var(--e8)', desc: 'Del fundo a la planta de proceso.' }
];
/** Etapas que solo existen en Casa Chica: el pallet se rearma (36 → 60 jabas) en el centro de acopio.
 *  n es el número con que se guardan en Integra (1–8 son las de siempre; no cambia aunque cambie el orden). */
TC.ETAPAS_CCH = [
  { id: 'rem', n: 9, nombre: 'Remontado', dep: 'lec', color: 'var(--e9)', desc: 'Se completa el pallet con jabas de otro (ej. de 36 a 60). Es opcional: si no se hizo, márcalo abajo.' },
  { id: 'zca', n: 10, nombre: 'Enzunchado C.A.', dep: 'rem', color: 'var(--e10)', desc: 'Segundo enzunchado, en el centro de acopio, del pallet ya remontado.' }
];
/** Todas las etapas de todos los flujos (para guardar, juntar versiones y nombrar). */
TC.TODAS = TC.ETAPAS.concat(TC.ETAPAS_CCH);
/** Nombre corto para el selector de pasos. */
TC.CORTO = { cos: 'Cosecha', tja: 'Tr. jaba', arm: 'Armado', lec: 'Lectura', enz: 'Zuncho', por: 'Portabin', car: 'Carga', tra: 'Planta', rem: 'Remonte', zca: 'Zuncho CA' };
TC.E = {};
TC.TODAS.forEach(function (e, i) { TC.E[e.id] = e; e.i = i; e.pos = e.n; e.corto = TC.CORTO[e.id]; e.minus = e.nombre.toLowerCase().replace('c.a.', 'C.A.'); });

/* ------------------------------ flujos por fundo ------------------------------
 * El fundo decide el flujo (no se elige aparte). Las 3 primeras etapas son las mismas en ambos y el
 * fundo es obligatorio desde la 4.ª, así que al llegar a la primera que cambia ya se sabe cuál es.
 * Casa Chica (Villacurí), de «BD - TIEMPO DE CICLO CASA CHICA.xlsx»: tras el armado va el enzunchado y el
 * portabin, luego el lecturado, el remontado (opcional) y un segundo enzunchado antes de la carga.
 *   T. CONFORMACIÓN DE CARGA de Casa Chica = armado + cada espera y etapa hasta la carga + espera de traslado.
 * extras: [campo, rótulo, tipo, ejemplo, obligatorio (al cerrar), se pide ANTES del fin]. */
TC.FLUJOS = {
  std: {
    id: 'std', nombre: 'Flujo general', etapas: TC.ETAPAS,
    conformacion: ['lec', 'enz', 'por', 'car'], metaTotal: 'total', metaConf: 'conformacion', palletDesde: 'lec', grupos: null,
    extras: {
      arm: [['jabas', 'N° jabas', 'number', '45', true]],
      lec: [['pallet', 'Código de pallet', 'text', 'ej. 102345', true]],
      enz: [['zunchos', 'N° de zunchos', 'number', '3', true]],
      por: [['palletsTot', 'N° total de pallets', 'number', '14', true], ['palletsCarg', 'N° total de pallets cargados', 'number', '14', true]],
      car: [['cargaCarg', 'N° de pallets cargados', 'number', '14', true], ['cargaTot', 'N° de pallets total', 'number', '14', true], ['placa', 'Placa de camión', 'text', 'CCV39', true]],
      tra: [['planta', 'Planta destino', 'planta', '', true, true]]
    }
  },
  cch: {
    id: 'cch', nombre: 'Casa Chica',
    etapas: [['cos'], ['tja'], ['arm'], ['enz', 'arm', 'Enzunchado del pallet armado en el lote.'], ['por', 'enz', 'Movimiento del pallet con portabin hasta la zona de carga.'],
      ['lec', 'por', 'Lectura de las jabas del pallet en la zona de carga.'], ['rem', 'lec'], ['zca', 'rem'], ['car', 'zca'], ['tra', 'car']].map(function (x, i) {
      var e = Object.assign({}, TC.E[x[0]], { i: i, pos: i + 1 });
      if (x[1]) e.dep = x[1];
      if (x[2]) e.desc = x[2];
      return e;
    }),
    conformacion: ['arm', 'enz', 'por', 'lec', 'rem', 'zca', 'car'], metaTotal: 'total_cch', metaConf: 'conformacion_cch', palletDesde: '',
    grupos: [['En el lote', 5], ['Zona de carga', 4], ['Viaje', 1]],
    extras: {
      arm: [['jabas', 'N° jabas', 'number', '36', true]],
      enz: [['zunchos', 'N° de zunchos', 'number', '1', true]],
      por: [['pallet', 'N° de pallet', 'text', 'ej. 15', false], ['palletsCarg', 'N° de pallets cargados', 'number', '2', true], ['palletsTot', 'N° total de pallets', 'number', '4', true]],
      lec: [['jabasLec', 'N° de jabas lecturadas', 'number', '36', true]],
      rem: [['jabasRem', 'N° de jabas remontadas', 'number', '36', true], ['jabasTot', 'N° total de jabas', 'number', '60', true]],
      zca: [['zunchosCA', 'N° de zunchos (C.A.)', 'number', '3', true]],
      car: [['cargaCarg', 'N° de pallets cargados', 'number', '8', true], ['cargaTot', 'N° de pallets totales', 'number', '12', true], ['placa', 'Placa de camión', 'text', 'CCV39', false]],
      tra: [['planta', 'Planta destino', 'planta', '', true, true]]
    }
  }
};
TC.FUNDO_CCH = 'CASA CHICA';
TC.flujoDe = function (fundo) { return TC.FLUJOS[CAT.limpiar(fundo) === TC.FUNDO_CCH ? 'cch' : 'std']; };
TC.flujo = function (r) { return TC.flujoDe(r.fundo); };
TC.etapas = function (r) { return TC.flujo(r).etapas; };
/** La etapa tal como es en el flujo de este pallet (posición, etapa previa…). */
TC.e = function (r, id) { return TC.etapas(r).filter(function (e) { return e.id === id; })[0] || TC.E[id]; };
/** Etapas que se pueden saltar («no se hizo»), cada una por separado: el ciclo sigue desde la anterior. */
TC.OPCIONALES = { rem: ['sinRemontado', 'No se remontó este pallet'], zca: ['sinZunchoCA', 'No se hizo el enzunchado en C.A.'] };
TC.omitida = function (r, id) { var o = TC.OPCIONALES[id]; return !!o && r[o[0]] === 'Sí' && TC.flujo(r).id === 'cch'; };
TC.activas = function (r) { return TC.etapas(r).filter(function (e) { return !TC.omitida(r, e.id); }); };
/** Etapa previa de la que depende e, saltando las omitidas ('' si no depende de ninguna). */
TC.previa = function (r, e) {
  var d = e.dep;
  while (d && TC.omitida(r, d)) d = TC.e(r, d).dep;
  return d || '';
};
/** Registros guardados antes de Casa Chica: se completan con las etapas y datos nuevos vacíos. */
TC.CAMPOS_CCH = ['jabasLec', 'jabasRem', 'jabasTot', 'zunchosCA', 'sinRemontado', 'sinZunchoCA'];
TC.completar = function (r) {
  r.etapas = r.etapas || {};
  TC.TODAS.forEach(function (e) { if (!r.etapas[e.id]) r.etapas[e.id] = { ini: '', fin: '', com: '', causa: '', editado: false }; });
  TC.CAMPOS_CCH.forEach(function (k) { if (r[k] === undefined || r[k] === null) r[k] = ''; });
  return r;
};

/** Metas referenciales (min). Se ajustan en Config → Metas. */
TC.METAS_BASE = { cos: 10, tja: 5, arm: 20, lec: 3, enz: 3, por: 6, car: 4, tra: 25, espera: 10, conformacion: 60, total: 120,
  // Casa Chica: el ciclo tiene la misma meta de 2 h; en 0 = sin meta hasta que se defina la oficial.
  rem: 0, zca: 0, conformacion_cch: 0, total_cch: 120 };
TC.ATIPICO = 480;

/* ------------------------------ configuración ------------------------------ */
TC.cfg = DR.leer('tcu.cfg', null) || {};
TC.cfg.usuario = TC.cfg.usuario || '';
TC.cfg.dispositivo = TC.cfg.dispositivo || ('IN-' + Math.random().toString(36).slice(2, 6).toUpperCase());
TC.cfg.sheets = TC.cfg.sheets || { url: '', clave: '', auto: true, ultimaSubida: '' };
// Siempre en vivo: todo cambio se sube a Integra en cuanto hay señal (antes se podía apagar y
// los pallets en proceso o sin iniciar quedaban solo en el celular).
TC.cfg.sheets.enVivo = true;
// IDs eliminados en el equipo que ya estaban en Sheets: se borran allá en la próxima subida.
TC.cfg.bajas = TC.cfg.bajas || [];
TC.cfg.metas = TC.cfg.metas || {};
Object.keys(TC.METAS_BASE).forEach(function (k) { if (TC.cfg.metas[k] === undefined) TC.cfg.metas[k] = TC.METAS_BASE[k]; });
TC.cfg.campana = TC.cfg.campana || 'UVA 26-27';
TC.cfg.grupos = TC.cfg.grupos || [];
if (TC.cfg.alertas === undefined) TC.cfg.alertas = true;
TC.cfg.ultimo = TC.cfg.ultimo || { zona: '', fundo: '', grupo: '', planta: '' };
TC.guardarCfg = function () { DR.guardar('tcu.cfg', TC.cfg); };
TC.guardarCfg();

/** WEEKNUM(fecha) de Excel (tipo 1): la semana 1 contiene el 1 de enero y empieza en domingo. */
TC.semana = function (iso) {
  if (!iso) return '';
  var p = iso.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]), ene = new Date(+p[0], 0, 1);
  return Math.floor((Math.round((d - ene) / 864e5) + ene.getDay()) / 7) + 1;
};

/** Grupos / líderes: los de Config más los ya usados en el equipo. */
TC.grupos = function () {
  return CAT.unicos(TC.cfg.grupos.concat(TC.registros().map(function (r) { return r.grupo; }))).sort();
};

/* ------------------------------ registros ------------------------------ */
TC._regs = DR.leer('tcu.registros', []);
// Registros guardados con el catálogo de la v1.0.0 (tildes dañadas, «LA UNI�N»): se reparan al abrir.
TC._regs.forEach(function (r) { ['zona', 'fundo', 'variedad'].forEach(function (k) { if (r[k]) r[k] = CAT.reparar(r[k]); }); TC.completar(r); });
TC.registros = function () { return TC._regs; };
TC.obtener = function (id) { return TC._regs.filter(function (r) { return r.id === id; })[0] || null; };
TC.persistir = function () { return DR.guardar('tcu.registros', TC._regs); };

/* ------------------------------ hora de toma de cada dato ------------------------------
 * Varias personas pueden llevar el mismo ciclo (ej. etapas 1–6 en un celular y 7–8 en otro,
 * muchas veces sin señal). Cada dato guarda en r.t la hora en que se tomó EN EL CELULAR:
 * al juntar dos versiones (Integra al subir, o este equipo al leer Integra) vale el dato
 * tomado después, no el que se subió después. Un dato vacío sin hora nunca borra otro. */
TC.CAMPOS = ['fecha', 'zona', 'fundo', 'lote', 'sublote', 'pasada', 'color', 'variedad', 'grupo', 'pallet', 'jabas', 'zunchos',
  'palletsTot', 'palletsCarg', 'cargaTot', 'cargaCarg', 'placa', 'planta', 'observacion', 'estado'].concat(TC.CAMPOS_CCH);
TC.CAMPOS_ETAPA = ['ini', 'fin', 'com', 'causa'];
/** {clave: valor} de todo lo que se marca: «fundo», «pallet», «cos.ini», «car.fin»… */
TC.valores = function (r) {
  var v = {}, t = function (x) { return x === undefined || x === null ? '' : String(x); };
  TC.CAMPOS.forEach(function (k) { v[k] = t(r[k]); });
  TC.TODAS.forEach(function (e) { var x = r.etapas[e.id] || {}; TC.CAMPOS_ETAPA.forEach(function (k) { v[e.id + '.' + k] = t(x[k]); }); });
  return v;
};
TC._antes = {};
TC._regs && TC._regs.forEach(function (r) { TC._antes[r.id] = TC.valores(r); });
/** Pone la hora de toma a los datos que cambiaron desde la última vez que se guardó el registro. */
TC.marcarCambios = function (r) {
  var antes = TC._antes[r.id] || {}, ahora = TC.valores(r), hora = new Date().toISOString();
  r.t = r.t || {};
  Object.keys(ahora).forEach(function (k) { if (ahora[k] !== (antes[k] || '') ) r.t[k] = hora; });
};
/** ¿Gana el dato b (con hora tb) sobre a (con hora ta)? Igual que fn_uva_gana en la base;
 *  bManda: sin horas, el valor no vacío de b reemplaza al de a (b es la versión de Integra). */
TC.gana = function (va, ta, vb, tb, bManda) {
  if (ta && tb) return tb > ta || (tb === ta && !va && !!vb);
  if (tb) return true;
  if (ta) return false;
  return bManda ? !!vb && vb !== va : !va && !!vb;
};
/**
 * Junta en el registro local r lo que trae otra versión del mismo ciclo (ej. la de Integra después
 * de que otra persona llenó sus etapas), dato por dato según la hora de toma. Devuelve true si cambió.
 */
TC.fusionar = function (r, o) {
  var a = TC.valores(r), b = TC.valores(o), ta = r.t || {}, tb = o.t || {}, cambio = false;
  r.t = r.t || {};
  Object.keys(b).forEach(function (k) {
    if (a[k] === b[k] && (ta[k] || '') >= (tb[k] || '')) return;
    if (!TC.gana(a[k], ta[k], b[k], tb[k], true)) return;
    var p = k.split('.');
    if (p.length === 2) {
      r.etapas[p[0]][p[1]] = b[k];
      if (p[1] === 'fin') { r.etapas[p[0]].editado = !!o.etapas[p[0]].editado; delete r.etapas[p[0]].porPlanta; delete r.etapas[p[0]].porCamion; }
    } else if (k === 'estado') r.estado = b[k] === 'cerrado' ? 'cerrado' : 'borrador';
    else r[k] = b[k];
    if (tb[k]) r.t[k] = tb[k]; else delete r.t[k];
    if (a[k] !== b[k]) cambio = true;
  });
  if (r.union && !o.union && o.fundo) { delete r.union; cambio = true; }
  return cambio;
};
/** Borra la copia del equipo de un ciclo que ya está en Integra (eliminado allá o de otra persona). No avisa a Integra. */
TC.olvidar = function (id) {
  var antes = TC._regs.length;
  TC._regs = TC._regs.filter(function (x) { return x.id !== id; });
  delete TC._antes[id];
  if (TC._regs.length !== antes) TC.persistir();
  if (window.REG && REG.id === id) { REG.id = null; REG.vista = 'lista'; }
  return TC._regs.length !== antes;
};
/** Cambia el ID local (Integra juntó este ciclo con otro del mismo N° de pallet). */
TC.renombrar = function (viejo, nuevo) {
  var r = TC.obtener(viejo), ya = TC.obtener(nuevo);
  if (!r || viejo === nuevo) return ya || r;
  if (ya) { TC.fusionar(ya, r); TC._regs = TC._regs.filter(function (x) { return x !== r; }); r = ya; }
  else r.id = nuevo;
  delete TC._antes[viejo];
  TC._antes[r.id] = TC.valores(r);
  TC.persistir();
  if (window.REG && REG.id === viejo) REG.id = r.id;
  return r;
};

TC.guardarRegistro = function (r, sinTocarFecha) {
  if (!sinTocarFecha) { r.actualizado = new Date().toISOString(); TC.marcarCambios(r); }
  TC._antes[r.id] = TC.valores(r);
  var i = TC._regs.findIndex(function (x) { return x.id === r.id; });
  if (i < 0) TC._regs.unshift(r); else TC._regs[i] = r;
  TC.persistir();
  if (!sinTocarFecha && window.SHEETS) SHEETS.pronto();
};
TC.eliminar = function (id) {
  var r = TC.obtener(id);
  if (r && r.subidoMod) { TC.cfg.bajas.push({ id: r.id, registrador: r.registrador, dispositivo: r.dispositivo }); TC.guardarCfg(); }
  TC._regs = TC._regs.filter(function (x) { return x.id !== id; });
  TC.persistir();
  if (window.SHEETS) SHEETS.pronto();
};

TC.nuevo = function () {
  var u = TC.cfg.ultimo, ahora = new Date().toISOString(), etapas = {};
  // La zona no se elige en la app: sale del fundo en el catálogo vigente (el del perfil de permisos, si hay).
  var fundo = u.fundo && PERM.fundos().indexOf(u.fundo) > -1 ? u.fundo : '';
  return TC.completar({
    id: 'UV-' + TC.cfg.dispositivo + '-' + Date.now().toString(36).toUpperCase(),
    campana: TC.cfg.campana, fecha: DR.hoyISO(), zona: PERM.zonaDe(fundo), fundo: fundo, lote: '', sublote: '-', pasada: '',
    color: '', variedad: '', grupo: u.grupo || '', pallet: '',
    jabas: '', zunchos: '', placa: '', palletsTot: '', palletsCarg: '', cargaTot: '', cargaCarg: '', planta: u.planta || '',
    etapas: etapas, observacion: '', estado: 'borrador', t: {},
    registrador: TC.cfg.usuario, dispositivo: TC.cfg.dispositivo, creado: ahora, actualizado: ahora, subidoMod: '', error: ''
  });
};

/** Meta de la etapa (min). El traslado usa el estándar fundo → planta del JSON de permisos si existe. */
TC.metaEtapa = function (r, e) {
  if (e.id === 'tra') { var std = PERM.estandarTraslado(r.zona, r.fundo, r.planta); if (std) return std; }
  return Number(TC.cfg.metas[e.id]) || 0;
};

/** Fin de la etapa de la que depende (habilita la etapa y marca el inicio de su espera). */
TC.finPrevio = function (r, e) { var d = TC.previa(r, e); return d ? (r.etapas[d].fin || '') : ''; };

/** Minutos por etapa, esperas, conformación de carga, ciclo total y cumplimiento de metas. */
TC.calcular = function (r) {
  var fl = TC.flujo(r), m = TC.cfg.metas, metaTotal = Number(m[fl.metaTotal]) || 0, activas = TC.activas(r), red = function (v) { return v === null ? null : Math.round(v * 10) / 10; };
  var res = { etapas: {}, esperas: 0, suma: 0, total: null, conformacion: null, completas: 0, lenta: null, mayorEspera: null, meta: metaTotal, flujo: fl.id, req: activas.length };
  TC.TODAS.forEach(function (e) { res.etapas[e.id] = { min: null, espera: null, meta: 0 }; });
  activas.forEach(function (e) {
    var x = r.etapas[e.id] || {}, min = DR.minutos(x.ini, x.fin), pf = TC.finPrevio(r, e);
    // En secuencia: inicio − fin de la previa. En paralelo (libre): 0 si se cruzan; si no, distancia absoluta.
    var espera = e.sinEspera ? null : e.libre && e.dep ? TC.esperaParalela(r.etapas[e.dep], x) : (pf && x.ini ? DR.minutos(pf, x.ini) : null);
    res.etapas[e.id] = { min: min, espera: espera, meta: TC.metaEtapa(r, e) };
    if (min !== null) { res.suma += min; res.completas++; if (!res.lenta || min > res.etapas[res.lenta].min) res.lenta = e.id; }
    if (espera !== null) {
      res.esperas += espera;
      if (!res.mayorEspera || espera > res.etapas[res.mayorEspera].espera) res.mayorEspera = e.id;
    }
  });
  // Conformación de carga («T. CONFORMACIÓN DE CARGA» de cada BD): solo con todas sus piezas.
  // El armado (Casa Chica) no tiene espera previa: suma solo su tiempo.
  var conf = 0, ok = true;
  activas.forEach(function (e) {
    if (fl.conformacion.indexOf(e.id) < 0) return;
    var k = res.etapas[e.id];
    if (k.min === null || (k.espera === null && !e.sinEspera)) ok = false; else conf += k.min + (k.espera || 0);
  });
  if (ok && res.etapas.tra.espera !== null) res.conformacion = red(conf + res.etapas.tra.espera);
  if (res.completas === res.req) res.total = DR.minutos(TC.inicioCiclo(r), r.etapas.tra.fin);
  res.esperas = red(res.esperas);
  res.suma = red(res.suma);
  res.enMeta = res.total !== null && metaTotal > 0 ? res.total <= metaTotal : null;
  res.atipico = res.total !== null && res.total > TC.ATIPICO;
  return res;
};

/**
 * Hora imposible (se bloquea al escribirla o marcarla): el fin de una etapa antes de su inicio.
 * El orden ENTRE etapas no se bloquea: cosecha, traslado de jaba y armado corren en paralelo
 * (la cosecha no tiene que ser la primera); en las etapas en secuencia (desde el lecturado) una
 * espera negativa se pide explicar en el comentario (TC.validar). Devuelve el texto o ''.
 */
TC.horaImposible = function (r) {
  for (var i = 0, l = TC.activas(r); i < l.length; i++) {
    var e = l[i], x = r.etapas[e.id];
    if (x.ini && x.fin && new Date(x.fin) < new Date(x.ini)) return 'En ' + e.nombre + ' el fin (' + DR.hhmm(x.fin) + ') es anterior al inicio (' + DR.hhmm(x.ini) + ').';
  }
  return '';
};

/**
 * Espera de una etapa en paralelo respecto a su etapa previa (ej. traslado de jaba ↔ cosecha):
 * si los dos tramos se cruzan no hay espera (0); si no, la distancia absoluta entre ellos
 * (antes o después). null si aún no se puede saber.
 */
TC.esperaParalela = function (d, x) {
  if (!d.ini || !x.ini) return null;
  var dI = new Date(d.ini).getTime(), dF = d.fin ? new Date(d.fin).getTime() : null;
  var xI = new Date(x.ini).getTime(), xF = x.fin ? new Date(x.fin).getTime() : null, ms;
  if (xI >= dI) ms = dF === null || xI <= dF ? 0 : xI - dF;   // empezó durante la previa (cruce) o después de que terminó
  else ms = xF === null || xF >= dI ? 0 : dI - xF;              // empezó antes: cruce, o terminó antes de que empiece la previa
  return Math.round(ms / 6000) / 10;
};

/** Inicio del ciclo: la hora de inicio más temprana de las etapas (la cosecha no siempre es la primera). */
TC.inicioCiclo = function (r) {
  var min = '';
  TC.activas(r).forEach(function (e) { var v = r.etapas[e.id].ini; if (v && (!min || new Date(v) < new Date(min))) min = v; });
  return min;
};

/** ¿Falta el dato f = [campo, rótulo, tipo…]? */
TC.vacio = function (r, f) { return f[2] === 'number' ? !(Number(r[f[0]]) > 0) : !String(r[f[0]] || '').trim(); };

/** Valida datos y orden de horas. Devuelve el texto del problema o ''. */
TC.validar = function (r, paraCerrar) {
  var imposible = TC.horaImposible(r);
  if (imposible) return imposible;
  if (paraCerrar) {
    if (!r.fundo) return 'Elige el fundo (datos iniciales, etapa Cosecha).';
    if (!r.lote) return 'Escribe o elige el lote (datos iniciales, etapa Cosecha).';
    if (!r.variedad) return 'Indica la variedad (datos iniciales, etapa Cosecha).';
    if (!r.grupo) return 'Indica el grupo o líder (datos iniciales, etapa Cosecha).';
    if (TC.flujo(r).palletDesde && !String(r.pallet || '').trim()) return 'Escribe el código de pallet (etapa Lecturado).';
  }
  for (var i = 0, l = TC.activas(r); i < l.length; i++) {
    var e = l[i], x = r.etapas[e.id], pf = TC.finPrevio(r, e);
    if (paraCerrar && (!x.ini || !x.fin)) return 'Falta completar la etapa ' + e.pos + ' · ' + e.nombre + '.';
    if (x.ini && x.fin && new Date(x.fin) < new Date(x.ini)) return 'En ' + e.nombre + ' la hora de fin es anterior al inicio.';
    // Espera negativa: solo se acepta si el supervisor explica el motivo en el comentario de la etapa
    // (las etapas en paralelo, hasta el armado, pueden empezar antes de que termine la cosecha).
    if (pf && !e.libre && x.ini && new Date(x.ini) < new Date(pf) && !String(x.com || '').trim())
      return e.nombre + ' empieza antes de que termine ' + TC.E[TC.previa(r, e)].nombre + '. Corrige la hora o explica el motivo en el comentario de la etapa.';
  }
  if (paraCerrar) {
    var ex = TC.flujo(r).extras;
    for (var j = 0; j < l.length; j++) {
      var falta = (ex[l[j].id] || []).filter(function (f) { return f[4] && TC.vacio(r, f); })[0];
      if (falta) return 'Indica: ' + falta[1] + ' (etapa ' + l[j].nombre + ').';
    }
  }
  if (r.palletsTot && r.palletsCarg && Number(r.palletsCarg) > Number(r.palletsTot)) return 'Los pallets cargados no pueden ser más que los pallets totales (etapa Portabin).';
  if (r.cargaTot && r.cargaCarg && Number(r.cargaCarg) > Number(r.cargaTot)) return 'Los pallets cargados no pueden ser más que los pallets totales (etapa Carga).';
  if (!TC.omitida(r, 'rem') && r.jabasTot && r.jabasRem && Number(r.jabasRem) > Number(r.jabasTot)) return 'Las jabas remontadas no pueden ser más que el total de jabas (etapa Remontado).';
  return '';
};

/** Un borrador «en proceso» ya tiene al menos una etapa iniciada. */
TC.enProceso = function (r) { return r.estado !== 'cerrado' && TC.etapas(r).some(function (e) { return r.etapas[e.id].ini; }); };
/** Todo lo guardado en el equipo que cambió desde su última subida (también borradores y en proceso). */
TC.pendiente = function (r) { return r.subidoMod !== r.actualizado; };
/** Etapa bloqueada: su etapa previa aún no termina (ej. Lecturado se habilita después del armado).
 *  Las etapas libres (traslado de jaba y armado) nunca se bloquean. */
TC.bloqueada = function (r, e) { return !r.union && !!e.dep && !e.libre && !TC.finPrevio(r, e) && !r.etapas[e.id].ini; };

/** Dónde está el pallet ahora: etapa en curso (la más avanzada) o la siguiente que espera. */
TC.situacion = function (r) {
  var curso = null, espera = null;
  TC.activas(r).forEach(function (e) {
    var x = r.etapas[e.id];
    if (x.ini && !x.fin) curso = { etapa: e.nombre, id: e.id, n: e.pos, estado: 'En curso', desde: x.ini };
    else if (!x.ini && !espera && !TC.bloqueada(r, e)) espera = { etapa: e.nombre, id: e.id, n: e.pos, estado: e.dep ? 'Esperando' : 'Sin iniciar', desde: TC.finPrevio(r, e) };
  });
  if (curso) return curso;
  if (espera) return espera;
  return { etapa: 'Ciclo completo', id: '', n: TC.etapas(r).length + 1, estado: 'Completo', desde: r.etapas.tra.fin };
};
TC.etiquetaEstado = function (r) {
  // Integra no lo aceptó (ej. fundo ya no asignado): sigue en el equipo, con el motivo a la vista.
  if (r.rechazo && r.subidoMod !== r.actualizado) return ['Rechazado por Integra', 'error'];
  if (r.estado !== 'cerrado') {
    var arriba = r.subidoMod === r.actualizado;
    if (TC.enProceso(r)) return arriba ? ['En proceso · en vivo', 'subido'] : ['En proceso · por subir', ''];
    return arriba ? ['Borrador · en Integra', 'subido'] : ['Borrador · por subir', ''];
  }
  if (r.error && r.subidoMod !== r.actualizado) return ['Error al subir', 'error'];
  return r.subidoMod === r.actualizado ? ['Sincronizado', 'subido'] : ['Por subir', 'cerrado'];
};
/** Nombre corto del registro: «YU8-B · P2 · ALLISON». */
TC.titulo = function (r) {
  return (r.lote || 'Sin lote') + (r.sublote && r.sublote !== '-' ? '-' + r.sublote : '') + (r.pasada ? ' · P' + r.pasada : '') + (r.pallet ? ' · Pallet ' + r.pallet : '');
};

/** Barra apilada de un registro: cada etapa con su espera justo antes (gris rayado), en el orden del proceso. */
TC.ESPERA_FONDO = 'repeating-linear-gradient(135deg,var(--espera) 0 3px,#D5DCE3 3px 6px)';
TC.barra = function (c) {
  var partes = [];
  TC.FLUJOS[c.flujo || 'std'].etapas.forEach(function (e) {
    var k = c.etapas[e.id], w = k.espera;
    if (w > 0) partes.push([w, TC.ESPERA_FONDO, 'Espera antes de ' + e.minus]);
    partes.push([k.min || 0, e.color, e.nombre]);
  });
  var tot = partes.reduce(function (s, p) { return s + p[0]; }, 0);
  if (!tot) return '<div class="barra"></div>';
  return '<div class="barra">' + partes.filter(function (p) { return p[0] > 0; }).map(function (p) {
    return '<span title="' + p[2] + ': ' + DR.dur(p[0]) + '" style="width:' + (p[0] / tot * 100) + '%;background:' + p[1] + '"></span>';
  }).join('') + '</div>';
};
TC.leyenda = function (flujo) {
  return '<div class="leyenda">' + TC.FLUJOS[flujo || 'std'].etapas.map(function (e) { return '<span><i style="background:' + e.color + '"></i>' + e.pos + '. ' + e.nombre + '</span>'; }).join('') +
    '<span><i style="background:' + TC.ESPERA_FONDO + '"></i>Espera entre etapas</span></div>';
};
