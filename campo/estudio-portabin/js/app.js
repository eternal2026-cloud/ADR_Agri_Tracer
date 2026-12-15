/* ============================================================================
 * app.js — ARRANQUE Y NAVEGACIÓN DEL ESTUDIO DE PORTABIN
 * Ingeniería · Campo. Rutas:
 *   #registrar                 lista (En curso / Pendientes de metros / Completos)
 *   #registro/<id>             detalle (también nuevo, nuevo/<idBase>, <id>/editar)
 *   #recorrido/<id>            cronómetro (o corregir horas si ya se guardó)
 *   #medir/<recorridoId>/<t>   medir metros del tramo (GPS, regla o a mano)
 *   #resumen                   PBRES.pintar(cont) (resumen.js)
 * Accesos: campo.portabin.evaluar (Registrar), campo.portabin.resumen.
 * Copia de campo/estudio-poda/js/app.js.
 * ==========================================================================*/
var VISTAS = {
  registrar: function (c, p) { REG.pintar(c, p); },
  registro: function (c, p) { REG.pintar(c, p); },
  recorrido: function (c, p) { CRONO.pintar(c, p[1]); },
  medir: function (c, p) { MEDIR.pintar(c, p[1], p[2]); },
  resumen: function (c) {
    if (window.PBRES && typeof PBRES.pintar === 'function') PBRES.pintar(c);
    else c.innerHTML = '<div class="vista"><div class="panel"><div class="vacio">El resumen aún no está disponible.</div></div></div>';
  }
};
/** Pestaña de la barra inferior a la que pertenece cada ruta. */
DR.TAB = { registrar: 'registrar', registro: 'registrar', recorrido: 'registrar', medir: 'registrar', resumen: 'resumen' };
DR.ORDEN = ['registrar', 'resumen'];
DR.COLOR = { registrar: '#76B729', resumen: '#0097CE' };
DR.ACCESO = { registrar: 'campo.portabin.evaluar', resumen: 'campo.portabin.resumen' };

DR.puedeVer = function (vista) { return AT.tieneAcceso(DR.ACCESO[DR.TAB[vista] || vista]); };

DR.partes = function () { return (location.hash.replace('#', '') || '').split('/').map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } }); };

DR.ir = function () {
  var partes = DR.partes(), ruta = partes[0];
  if (!VISTAS[ruta] || !DR.puedeVer(ruta)) {
    ruta = DR.ORDEN.filter(DR.puedeVer)[0];
    partes = [ruta];
    try { history.replaceState(null, '', '#' + ruta); } catch (e) { /* sin history */ }
  }
  var tab = DR.TAB[ruta];
  // Al salir de una pantalla se paran su reloj y su GPS (el estado queda en el celular).
  CRONO.parar();
  if (ruta !== 'medir') MEDIR.cerrar();
  if (UI.cerrarHoja && DR.$('#hoja') && !DR.$('#hoja').classList.contains('oculto')) DR.$('#hoja').classList.add('oculto');
  DR.vista = tab;
  DR.$$('.nav-btn').forEach(function (b) { b.classList.toggle('activo', b.getAttribute('data-vista') === tab); });
  DR.moverIndicador(tab);
  var cont = DR.$('#contenido');
  cont.scrollTop = 0;
  cont.innerHTML = '<div class="vacio">Cargando información…</div>';
  try { VISTAS[ruta](cont, partes); } catch (e) { UI.error(cont, e); }
};

DR.moverIndicador = function (vista) {
  var ind = DR.$('#navIndicador');
  var x = DR.ORDEN.filter(DR.puedeVer).indexOf(vista) * 100;
  DR.$('#navInf').style.setProperty('--acento-nav', DR.COLOR[vista]);
  if (DR.anima) anime({ targets: ind, translateX: x + '%', duration: 520, easing: 'easeOutElastic(1, .85)' });
  else ind.style.transform = 'translateX(' + x + '%)';
};

/** Hay algo que no conviene interrumpir (cronómetro corriendo, caminata GPS, hoja abierta). */
DR.ocupado = function () {
  return CRONO.ocupado() || MEDIR.ocupado() || (DR.$('#hoja') && !DR.$('#hoja').classList.contains('oculto'));
};

/* ------------------------------------------------ versión nueva publicada (como estudio-poda) */
DR.SCRIPTS_VERSION = ['js/app.js', 'js/datos.js', 'js/calculo.js', 'js/mapa.js', 'js/crono.js', 'js/registro.js', 'js/resumen.js', 'js/reporte.js'];
DR.firmaVersion = function () {
  return Promise.all(DR.SCRIPTS_VERSION.map(function (s) {
    return fetch(s, { method: 'HEAD', cache: 'no-store' }).then(function (r) { return r.headers.get('etag') || r.headers.get('last-modified') || ''; });
  })).then(function (l) { return l.join('|'); });
};
DR.vigilarVersion = function () {
  if (!window.fetch || location.protocol === 'file:') return;
  var base = null, pendiente = false;
  DR.firmaVersion().then(function (f) { base = f; }).catch(function () { /* sin señal */ });
  var revisar = function () {
    if (!base || document.visibilityState !== 'visible') return;
    DR.firmaVersion().then(function (f) {
      if (!f || f === base) return;
      // El cronómetro y la caminata quedan en el celular, pero no se recarga en medio de una toma.
      if (!DR.ocupado()) { location.reload(); return; }
      if (!pendiente) { pendiente = true; DR.toast('Hay una versión nueva de Integra: se actualizará al terminar.', 'info'); }
    }).catch(function () { /* sin señal: se reintenta */ });
  };
  setInterval(revisar, 120000);
  document.addEventListener('visibilitychange', revisar);
};

/* ------------------------------------------------ modo claro (mismo ajuste que Tiempos de ciclo) */
DR.TEMA = 'integra.ciclos.tema';
DR.ICONO_SOL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>';
DR.ICONO_LUNA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
DR.ICONO_ACT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8"/><path d="M4 3.5V8h4.5"/><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16"/><path d="M20 20.5V16h-4.5"/></svg>';
DR.esClaro = function () { return document.documentElement.getAttribute('data-tema') === 'claro'; };
DR.ponerTema = function (claro) {
  if (claro) document.documentElement.setAttribute('data-tema', 'claro'); else document.documentElement.removeAttribute('data-tema');
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', claro ? '#FFFFFF' : '#0B0908');
  try { localStorage.setItem(DR.TEMA, claro ? 'claro' : 'oscuro'); } catch (e) { /* sin almacenamiento */ }
  var b = DR.$('#btnTema');
  if (b) { b.innerHTML = claro ? DR.ICONO_LUNA : DR.ICONO_SOL; b.title = claro ? 'Fondo oscuro' : 'Fondo claro (para ver a pleno sol)'; b.setAttribute('aria-label', b.title); }
};

/** Botón de actualizar: sube lo pendiente y vuelve a traer la pantalla del servidor. */
DR.actualizar = function (btn) {
  if (btn) btn.classList.add('girando');
  PB._opCarga = null;
  PB.subirPendientes(false).catch(function () { return 0; }).then(function () {
    if (btn) btn.classList.remove('girando');
    if (DR.ocupado() && DR.partes()[0] !== 'registrar' && DR.partes()[0] !== 'registro') { DR.toast('Datos subidos. La pantalla sigue igual para no cortar la toma.', 'info'); return; }
    DR.ir();
  });
};

function pintarBarraSup() {
  DR.$('#slotLogo').innerHTML = '<a href="../../#campo" class="logo" style="display:flex;align-items:center;gap:10px;text-decoration:none">' +
    DR.marcaSvg(42) + '<span class="texto">ESTUDIO · PORTABIN</span></a>';
  var act = document.createElement('button');
  act.type = 'button'; act.id = 'btnActualizar'; act.className = 'tema-btn pb-act-btn';
  act.title = 'Actualizar y subir lo pendiente'; act.setAttribute('aria-label', act.title);
  act.innerHTML = DR.ICONO_ACT;
  act.onclick = function () { DR.actualizar(act); };
  var tema = document.createElement('button');
  tema.type = 'button'; tema.id = 'btnTema'; tema.className = 'tema-btn';
  DR.$('#barraSup').insertBefore(act, DR.$('#chipDatos'));
  DR.$('#barraSup').insertBefore(tema, DR.$('#chipDatos'));
  tema.onclick = function () { DR.ponerTema(!DR.esClaro()); };
  DR.ponerTema(DR.esClaro());
  DR.$('#chipDatos').classList.add('ok');
  DR.$('#chipTexto').textContent = (AT.perfil && AT.perfil.nombre) || '—';
}

document.addEventListener('DOMContentLoaded', function () {
  AT.requiereSesion('../../').then(function (perfil) {
    if (perfil.debe_cambiar_password) { location.href = '../../'; return; }
    if (!DR.ORDEN.some(DR.puedeVer)) { location.href = '../../#campo'; return; }
    if (AT.vigilarHorario && !AT.vigilarHorario('campo.portabin', '../../#campo', DR.ocupado)) return;
    pintarBarraSup();
    DR.$$('.nav-btn').forEach(function (b) { b.addEventListener('click', function () { location.hash = '#' + b.getAttribute('data-vista'); }); });
    DR.ORDEN.forEach(function (v) { if (!DR.puedeVer(v)) DR.$('[data-vista="' + v + '"]').classList.add('oculto'); });
    var nVistas = DR.ORDEN.filter(DR.puedeVer).length;
    DR.$('#navInf').style.gridTemplateColumns = 'repeat(' + nVistas + ',1fr)';
    DR.$('#navIndicador').style.width = (100 / nVistas) + '%';
    DR.$('#chipDatos').addEventListener('click', function () {
      PB.confirmar('¿Cerrar la sesión?', PB.nCola() ? 'Hay ' + PB.nCola() + ' cambio(s) sin subir: quedan guardados en este celular.' : 'Se cierra la sesión en este dispositivo.', 'Cerrar sesión', true)
        .then(function (si) { if (si) AT.logout().then(function () { location.href = '../../'; }); });
    });
    window.addEventListener('hashchange', DR.ir);
    // Al volver la señal (y al abrir) se sube lo que quedó en el celular.
    window.addEventListener('online', function () { PB.subirPendientes(true); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && navigator.onLine !== false) PB.subirPendientes(true); });
    PB.cargarOpciones();
    PB.cargarGeo().catch(function () { /* sin mapa: el formulario lo reintenta */ });
    PB.subirPendientes(true);

    DR.$('#app').style.opacity = 1;
    var h = DR.partes()[0];
    if (!VISTAS[h]) {
      var ini = AT.perfil.rol === 'visor' || !DR.puedeVer('registrar') ? 'resumen' : 'registrar';
      // Si quedó un recorrido corriendo (se recargó la página), se vuelve al cronómetro.
      var cr = CRONO.estado();
      if (ini === 'registrar' && cr && cr.marcas && cr.marcas.length) { location.hash = '#recorrido/' + cr.recId; }
      else { try { history.replaceState(null, '', '#' + ini); } catch (e) { /* sin history */ } DR.ir(); }
    } else DR.ir();
    DR.vigilarVersion();
  }).catch(function () { /* AT.requiereSesion ya redirige */ });
});
