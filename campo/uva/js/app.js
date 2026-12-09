/* ============================================================================
 * app.js — ARRANQUE (Integra): sesión de Integra en lugar del nombre de la APK,
 * navegación y estado. Sin señal se entra con el último perfil guardado en el equipo
 * (la sesión de Supabase vive en el celular) y los registros suben al volver la señal.
 * ==========================================================================*/

var APP = {};

// Resumen es la primera pantalla; lo que era Inicio (saludo, hoy, en curso, subida) está en Registrar.
APP.NAV = [['resumen', 'Resumen'], ['registrar', 'Registrar'], ['registros', 'Registros'], ['ayuda', 'Ayuda'], ['config', 'Config']];

APP.ir = function (vista, sinAnimar) {
  // Sin señal el Resumen no se muestra (necesita los datos de Integra): solo se registra.
  if (vista === 'resumen' && !SHEETS.hayRed()) vista = 'registrar';
  clearInterval(DR._tick);
  if (vista !== 'registrar' && window.REG) REG.quitarBarra();
  DR.vista = vista;
  DR.$$('#navInf button').forEach(function (b) { b.classList.toggle('activa', b.getAttribute('data-v') === vista); });
  var c = DR.$('#contenido');
  if (!sinAnimar) c.scrollTop = 0;
  VISTAS[vista](c);
  APP.estado();
};

/** Chip superior y globito de pendientes en la barra inferior. */
APP.estado = function () {
  if (window.NUBE && NUBE.avisos && NUBE.avisos.length) NUBE.mostrarAvisos();
  var pend = TC.registros().filter(TC.pendiente).length;
  var chip = DR.$('#chipDatos'), txt;
  chip.classList.remove('ok', 'alerta');
  if (!SHEETS.hayRed()) { txt = 'Sin conexión'; if (pend) txt += ' · ' + pend + ' por subir'; chip.classList.add('alerta'); }
  else if (SHEETS.subiendo) txt = 'Subiendo…';
  else if (pend) { txt = 'En línea · ' + pend + ' por subir'; chip.classList.add('alerta'); }
  else { txt = 'En línea'; chip.classList.add('ok'); }
  DR.$('#chipTexto').textContent = txt;
  var b = DR.$('#navInf [data-v="registros"] .badge');
  if (b) { b.textContent = pend; b.classList.toggle('oculto', !pend); }
};

APP.iniciarApp = function () {
  DR.$('#navInf').innerHTML = APP.NAV.map(function (n) {
    return '<button type="button" data-v="' + n[0] + '">' + DR.ICO[n[0]] + '<span>' + n[1] + '</span>' + (n[0] === 'registros' ? '<b class="badge oculto"></b>' : '') + '</button>';
  }).join('');
  DR.$$('#navInf button').forEach(function (b) { b.onclick = function () { DR.vibrar(6); APP.ir(b.getAttribute('data-v')); }; });
  DR.$('#chipDatos').onclick = function () { APP.ir('registros'); };
  window.addEventListener('online', function () {
    APP.red(); APP.estado(); DR.toast('Volvió la señal: el Resumen está otra vez disponible.', 'info'); SHEETS.auto(); NUBE.cargar(true);
  });
  window.addEventListener('offline', function () {
    APP.red(); APP.estado();
    if (DR.vista === 'resumen') { DR.toast('Sin señal: el Resumen vuelve cuando haya conexión. Puedes seguir registrando.', 'info'); APP.ir('registrar'); }
  });
  // Al volver a la app (desde otra app o al encender la pantalla) se sube lo pendiente.
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { APP.estado(); SHEETS.auto(); NUBE.cargar(); } });
  // Cada 30 s sube lo pendiente (sin pendientes no consulta nada). Lo de los demás equipos se trae
  // cada 2 min y solo con la app a la vista; nube.js baja únicamente lo que cambió (0074).
  setInterval(function () { APP.estado(); SHEETS.auto(); }, 30000);
  setInterval(function () { if (!document.hidden) NUBE.cargar(); }, 120000);
  window.addEventListener('focus', function () { SHEETS.auto(); });
  APP.enlazarAtras();
  ALERTAS.iniciar();

  DR.$('#app').style.opacity = 1;
  APP.red();
  APP.ir(SHEETS.hayRed() ? 'resumen' : 'registrar');
  SHEETS.auto();
};

/** Sin señal se oculta la pestaña Resumen (y la barra se reparte entre las demás); con señal vuelve. */
APP.red = function () {
  var hay = SHEETS.hayRed(), b = DR.$('#navInf [data-v="resumen"]');
  if (b) b.classList.toggle('oculto', !hay);
  DR.$('#navInf').style.gridTemplateColumns = 'repeat(' + (hay ? APP.NAV.length : APP.NAV.length - 1) + ',1fr)';
};

/** Botón «atrás» de Android: cierra la hoja; fuera de Resumen vuelve a Resumen; en Resumen minimiza. */
APP.enlazarAtras = function () {
  if (!DR.nativo) return;
  var App = DR.plugin('App');
  App.addListener('backButton', function () {
    if (DR.$('#splash').style.display !== 'none') { App.exitApp(); return; }
    if (!DR.$('#hoja').classList.contains('oculto')) { DR.cerrarHoja(); return; }
    var casa = SHEETS.hayRed() ? 'resumen' : 'registrar';
    if (DR.vista !== casa) { APP.ir(casa); return; }
    App.minimizeApp().catch(function () { App.exitApp(); });
  });
  App.addListener('resume', function () { APP.estado(); SHEETS.auto(); });
};

/* ------------------------------ sesión de Integra ------------------------------ */
APP.PERFIL = 'tcu.perfil';
/** Usuario de la sesión guardada en el equipo (clave por defecto de supabase-js). */
APP.usuarioGuardado = function () {
  try {
    var s = JSON.parse(localStorage.getItem('sb-' + new URL(SB_URL).hostname.split('.')[0] + '-auth-token'));
    return s && s.user ? s.user.id : null;
  } catch (e) { return null; }
};
APP.sesion = function () {
  // Sin señal (o señal débil): el último perfil de este mismo usuario guardado en el equipo.
  // Todo lo que se sube lo vuelve a validar el servidor; si la sesión venció, la subida lo avisa.
  var guardado = function (uid) {
    var p = DR.leer(APP.PERFIL, null);
    if (uid && p && p.id === uid) { AT.perfil = p; return p; }
    return null;
  };
  return sb.auth.getSession().then(function (r) {
    var ses = r.data && r.data.session;
    // El token dura 1 h: sin señal no se puede renovar y getSession devuelve vacío, pero la sesión
    // sigue guardada (supabase solo la borra si el servidor la rechaza). No mandar al ingreso, que no abre sin señal.
    if (!ses) return guardado(APP.usuarioGuardado());
    return AT.cargarPerfil().then(function (p) {
      DR.guardar(APP.PERFIL, p);
      return p;
    }, function () { return guardado(ses.user.id); });
  }, function () { return guardado(APP.usuarioGuardado()); });
};

document.addEventListener('DOMContentLoaded', function () {
  APP.sesion().then(function (perfil) {
    if (!perfil) { location.href = '../../'; return; }
    if (perfil.debe_cambiar_password) { location.href = '../../'; return; }
    if (!AT.tieneAcceso('campo.uva')) { location.href = '../../#campo'; return; }
    if (navigator.onLine && AT.vigilarHorario && !AT.vigilarHorario('campo.uva', '../../#campo')) return;
    TC.cfg.usuario = perfil.nombre || perfil.usuario || 'Integra';
    TC.cfg.sheets.auto = true;
    TC.guardarCfg();
    var listo = function () { APP.iniciarApp(); };
    // El catálogo se refresca al entrar; sin señal se usa el guardado (o el de fábrica).
    if (navigator.onLine) PERM.cargar().then(listo, listo); else listo();
  });
});
