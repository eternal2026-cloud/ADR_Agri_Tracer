/* ============================================================================
 * supabase-cliente.js — CONEXIÓN A SUPABASE, SESIÓN Y HELPERS DE RPC
 * Namespace AT ("Integra"). Requiere vendor/supabase.min.js cargado antes.
 * ==========================================================================*/

var SB_URL = 'https://ptsvriudoilsyofgccsb.supabase.co';
var SB_KEY = 'sb_publishable_KHQw7vcXdXtF5RTGpPiviA_ACKnslLS';
var SB_DOMINIO_INTERNO = '@agritracer.interno'; // dominio técnico: los usuarios no tienen correo real

var sb = supabase.createClient(SB_URL, SB_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
});

var AT = { perfil: null };

/** Misma normalización que la Edge Function admin-usuarios (sin tildes, espacios → punto). */
AT.usuarioAEmail = function (usuario) {
  return String(usuario || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .trim().toLowerCase().replace(/\s+/g, '.') + SB_DOMINIO_INTERNO;
};

/** Login: mismo mensaje genérico exista o no el usuario (Supabase ya lo garantiza). */
AT.login = function (usuario, password) {
  return sb.auth.signInWithPassword({ email: AT.usuarioAEmail(usuario), password: password })
    .then(function (r) {
      if (r.error) throw new Error(/banned/i.test(r.error.message) ? 'Este usuario está desactivado. Contacta al administrador.' : 'Usuario o contraseña incorrectos.');
      return AT.cargarPerfil();
    });
};

AT.logout = function () {
  return sb.auth.signOut().then(function () { AT.perfil = null; });
};

AT.cargarPerfil = function () {
  return sb.auth.getUser().then(function (r) {
    if (r.error || !r.data.user) throw new Error('Sesión no válida. Vuelve a iniciar sesión.');
    return sb.from('perfiles').select('*').eq('id', r.data.user.id).single();
  }).then(function (r) {
    if (r.error || !r.data) throw new Error('No se encontró el perfil de este usuario.');
    if (!r.data.activo) throw new Error('Este usuario está desactivado. Contacta al administrador.');
    AT.perfil = r.data;
    return AT.cargarHorarios().then(function () { return r.data; });
  });
};

/** Para cualquier página al cargar: si hay sesión válida trae el perfil, si no devuelve null (sin lanzar). */
AT.sesionInicial = function () {
  return sb.auth.getSession().then(function (r) {
    if (!r.data.session) return null;
    return AT.cargarPerfil().catch(function () { return null; });
  });
};

/** Redirige a `destino` si no hay sesión válida; si la hay, resuelve con el perfil. */
AT.requiereSesion = function (destino) {
  return AT.sesionInicial().then(function (perfil) {
    if (!perfil) { location.href = destino || '/'; return Promise.reject(new Error('Sin sesión')); }
    return perfil;
  });
};

AT.esAdmin = function () { return !!(AT.perfil && AT.perfil.rol === 'admin'); };
AT.puedeCapturar = function () { return !!(AT.perfil && (AT.perfil.rol === 'admin' || AT.perfil.rol === 'captura')); };

/**
 * Accesos por usuario (perfiles.accesos, migración 0024): grupos › módulos › funciones.
 * Claves grupo.modulo.funcion. registra: la función guarda datos (necesita rol Captura).
 * porDefecto: se marca sola al dar cualquier otra función del módulo (el admin puede quitarla).
 * horario (módulo): horario sugerido al activarlo en Config › Accesos (parametros.HORARIOS_ACCESO, 0050).
 * sinHorario: el módulo no se puede limitar por horas (Reubicación abre sin sesión).
 * Al agregar un módulo nuevo, sumarlo aquí; quien tiene acceso completo lo ve solo.
 */
AT.ACCESOS = [
  { id: 'campo', t: 'Ingeniería · Campo', modulos: [
    { id: 'campo.arandano', t: 'Toma de tiempos · Arándano', horario: ['07:00', '18:00'], funciones: [
      { id: 'campo.arandano.captura', t: 'Captura de tiempos', registra: true },
      { id: 'campo.arandano.resumen', t: 'Resumen de tiempos' }] },
    { id: 'campo.arandano_cp', t: 'Toma de tiempos · Arándano Campo-Planta', horario: ['06:00', '20:00'], funciones: [
      { id: 'campo.arandano_cp.captura', t: 'Captura de tiempos campo-planta', registra: true },
      { id: 'campo.arandano_cp.resumen', t: 'Resumen campo-planta y firmeza' }] },
    { id: 'campo.uva', t: 'Toma de tiempos · Uva', horario: ['06:00', '18:00'], funciones: [
      { id: 'campo.uva.registrar', t: 'Tiempo de ciclo Uva (como la APK)', registra: true }] },
    { id: 'campo.top', t: 'Estudio de cosechador TOP', funciones: [
      { id: 'campo.top.evaluar', t: 'Evaluar (tiempos, estándares, REBA)', registra: true },
      { id: 'campo.top.resumen', t: 'Resumen e informe' },
      { id: 'campo.top.propuesta', t: 'Propuesta de estándar' }] },
    { id: 'campo.poda', t: 'Estudio de podador', funciones: [
      { id: 'campo.poda.evaluar', t: 'Evaluar (tiempos, bimanual, REBA, encuesta)', registra: true },
      { id: 'campo.poda.resumen', t: 'Resumen e informe' }] },
    { id: 'campo.portabin', t: 'Estudio de portabin', funciones: [
      { id: 'campo.portabin.evaluar', t: 'Registrar recorridos y medir distancias', registra: true },
      { id: 'campo.portabin.resumen', t: 'Resumen y Excel' }] }] },
  { id: 'planta', t: 'Ingeniería · Planta', modulos: [
    { id: 'planta.reubicacion', t: 'Reubicación de personal', sinHorario: true, funciones: [
      { id: 'planta.reubicacion', t: 'Reubicación de personal' }] },
    { id: 'planta.uva', t: 'Recepción Uva (tiempo de ciclo en planta)', horario: ['06:00', '23:00'], funciones: [
      { id: 'planta.uva.recepcion', t: 'Llegada, recepción, descarga y abastecimiento', registra: true }] }] },
  { id: 'gestion', t: 'Gestión de Procesos', modulos: [
    { id: 'gestion.5s', t: 'Auditoría 5S', funciones: [
      { id: 'gestion.5s.auditar', t: 'Auditar', registra: true },
      { id: 'gestion.5s.observaciones', t: 'Observaciones' },
      { id: 'gestion.5s.resultados', t: 'Resultados' },
      { id: 'gestion.5s.gantt', t: 'Gantt (solo ver)', porDefecto: true }] },
    { id: 'gestion.mtto', t: 'Revisión plan de mantenimiento', funciones: [
      { id: 'gestion.mtto.revisar', t: 'Revisar' },
      { id: 'gestion.mtto.cargar', t: 'Cargar plan', registra: true },
      { id: 'gestion.mtto.resultados', t: 'Resultados' }] },
    { id: 'gestion.sci', t: 'Satisfacción del cliente interno', funciones: [
      { id: 'gestion.sci.encuesta', t: 'Encuesta', registra: true },
      { id: 'gestion.sci.cargar', t: 'Cargar histórico', registra: true },
      { id: 'gestion.sci.resultados', t: 'Resultados' }] }] }
];

/** Mismo criterio que fn_tiene_acceso: admin o sin lista = todo; 'gestion.5s' vale si tiene alguna función de 5S. */
AT.tieneAcceso = function (clave, perfil) {
  var p = perfil || AT.perfil;
  if (!p) return false;
  if (p.rol === 'admin' || !p.accesos) return true;
  return p.accesos.some(function (a) { return a === clave || a.indexOf(clave + '.') === 0; });
};

/**
 * Horario por módulo, igual para todo el personal (Config › Accesos; parametros.HORARIOS_ACCESO, 0050):
 * { 'campo.arandano': { desde: '07:00', hasta: '18:00', excepciones: [perfiles.id, …] } }. Módulo ausente = todo el día.
 * excepciones (opcional, 0059): usuarios que entran todo el día a ese módulo aunque tenga horario.
 * Mismo criterio que fn_fuera_de_horario: hora de Lima; desde > hasta cruza la medianoche; admin sin horario.
 * La base da 30 min de tolerancia al registrar, para que suba lo hecho justo antes del cierre.
 */
AT.horarios = {};
AT.cargarHorarios = function () {
  return sb.from('parametros').select('valor').eq('clave', 'HORARIOS_ACCESO').maybeSingle().then(function (r) {
    try { AT.horarios = (r.data && JSON.parse(r.data.valor)) || {}; } catch (e) { AT.horarios = {}; }
  }, function () { AT.horarios = {}; });
};
AT.horarioDe = function (clave, perfil) {
  var p = perfil || AT.perfil, hs = AT.horarios || {};
  if (!p || p.rol === 'admin') return null;
  var r = null;
  Object.keys(hs).forEach(function (k) {
    var h = hs[k];
    if ((clave === k || clave.indexOf(k + '.') === 0) && h && h.desde && h.hasta && h.desde !== h.hasta &&
        !(Array.isArray(h.excepciones) && h.excepciones.indexOf(p.id) >= 0)) r = h;
  });
  return r;
};
/** 'HH:MM' de ahora en Lima (el celular puede tener otra zona). */
AT.horaLima = function () {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  } catch (e) {
    var d = new Date(Date.now() - 5 * 3600000);
    return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2);
  }
};
AT.enHorario = function (clave, perfil) {
  var h = AT.horarioDe(clave, perfil);
  if (!h) return true;
  var a = AT.horaLima();
  return h.desde < h.hasta ? a >= h.desde && a < h.hasta : a >= h.desde || a < h.hasta;
};
AT.textoHorario = function (h) { return h ? h.desde + ' a ' + h.hasta : 'Todo el día'; };
/**
 * Al entrar a un módulo: fuera de horario vuelve a `volver` (la portada lo muestra cerrado) y devuelve false.
 * Dentro, revisa cada minuto: al cerrarse el horario vuelve a la portada, salvo que `ocupado()` diga que hay
 * algo sin guardar; entonces avisa una vez (la base acepta registros hasta 30 min después del cierre).
 */
AT.vigilarHorario = function (modulo, volver, ocupado) {
  if (!AT.enHorario(modulo)) { location.href = volver; return false; }
  if (!AT.horarioDe(modulo)) return true;
  var avisado = false;
  setInterval(function () {
    if (AT.enHorario(modulo)) return;
    if (ocupado && ocupado()) {
      if (!avisado) { avisado = true; DR.toast('Terminó tu horario (' + AT.textoHorario(AT.horarioDe(modulo)) + '). Guarda ahora: tienes 30 minutos.', 'error'); }
      return;
    }
    location.href = volver;
  }, 60000);
  return true;
};

/** Llama una función Postgres (fn_/rpc_) vía PostgREST; lanza Error con mensaje legible. */
AT.rpc = function (nombre, args) {
  return sb.rpc(nombre, args || {}).then(function (r) {
    if (r.error) throw new Error(r.error.message || 'Error de servidor.');
    return r.data;
  });
};

AT.tabla = function (nombre) { return sb.from(nombre); };

/** Token JWT de la sesión actual, para llamar a las Edge Functions. */
AT.tokenAcceso = function () {
  return sb.auth.getSession().then(function (r) { return r.data.session ? r.data.session.access_token : null; });
};

/** Llama a una Edge Function de Supabase (admin-usuarios, sync-sheets) con la sesión del usuario. */
AT.llamarFuncion = function (nombre, body) {
  return AT.tokenAcceso().then(function (token) {
    if (!token) throw new Error('Sesión no válida. Vuelve a iniciar sesión.');
    return fetch(SB_URL + '/functions/v1/' + nombre, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token, 'apikey': SB_KEY },
      body: JSON.stringify(body || {})
    });
  }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      if (!r.ok || j.ok === false) throw new Error(j.error || 'Error de servidor (' + r.status + ').');
      return j;
    });
  });
};
