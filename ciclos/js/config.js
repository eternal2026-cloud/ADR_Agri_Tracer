/* ============================================================================
 * config.js — PANEL DE ADMINISTRACIÓN: USUARIOS · LISTAS · GOOGLE SHEETS · AJUSTES
 * Usuarios y sincronización pasan por Edge Functions de Supabase
 * (admin-usuarios, sync-sheets): no dependen de variables en Vercel.
 * ==========================================================================*/

var CONFIG = { tab: 'usuarios', parametros: {}, listas: [], usuarios: [], areas: [], sync: null, rolNuevo: 'captura', usuarioEditado: false, fundosNuevo: [], soloPropiosNuevo: false, soloPropiosUvaNuevo: false, accesosNuevo: { completo: false, lista: [] } };

CONFIG.TABS = [
  { id: 'usuarios', t: 'Usuarios', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.8-3.2 3-5 5.5-5s4.7 1.8 5.5 5"/><path d="M17 8v6M14 11h6"/></svg>' },
  { id: 'accesos', t: 'Accesos', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>' },
  { id: 'areas', t: 'Áreas', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/></svg>' },
  { id: 'listas', t: 'Listas', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>' },
  { id: 'sheets', t: 'Sheets', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M4 9h16M4 14.5h16M10 9v11.5"/></svg>' },
  { id: 'ajustes', t: 'Ajustes', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h10M4 12h16M4 18h7"/><circle cx="18" cy="6" r="2"/><circle cx="15" cy="18" r="2"/></svg>' }
];
CONFIG.TIPOS = ['fundo', 'variedad', 'calibre', 'presentacion', 'tareadora'];
CONFIG.TITULOS = { fundo: 'Fundos', variedad: 'Variedades', calibre: 'Calibres', presentacion: 'Presentaciones', tareadora: 'Tareadoras' };
CONFIG.SINGULAR = { fundo: 'fundo', variedad: 'variedad', calibre: 'calibre', presentacion: 'presentación', tareadora: 'tareadora' };
CONFIG.ROLES = [
  { id: 'captura', c: '#76B729', t: 'Captura en campo', d: 'Registra tiempos de ciclo desde el celular y ve el resumen.' },
  { id: 'visor', c: '#0097CE', t: 'Solo consulta', d: 'Ve el resumen y los gráficos. No puede registrar ni cambiar datos.' },
  { id: 'admin', c: '#EF7C3B', t: 'Administrador', d: 'Todo lo anterior, más usuarios, listas, Google Sheets y la lista de reubicación.' }
];
CONFIG.NOMBRE_ROL = { admin: 'Administrador', captura: 'Captura en campo', visor: 'Solo consulta' };

// Al salir o recargar la página con nombres de áreas sin guardar, el navegador pregunta.
window.addEventListener('beforeunload', function (ev) {
  if (CONFIG.tab === 'areas' && DR.$('#cfgCuerpo') && CONFIG.areasPendientes()) {
    ev.preventDefault();
    ev.returnValue = '';
  }
});

VISTAS.config = function (cont) {
  if (!AT.esAdmin()) {
    cont.innerHTML = UI.encabezado('Configuración', 'Configuración', '') +
      UI.panel('Sin acceso', '', '<div class="aviso alerta">Esta sección es solo para administradores.</div>');
    DR.entrarPaneles('#contenido');
    return;
  }
  CONFIG.cargar().then(function () { CONFIG.render(cont); }).catch(function (e) { UI.error(cont, e); });
};

CONFIG.cargar = function () {
  return Promise.all([
    sb.from('parametros').select('*'),
    sb.from('listas_maestras').select('*').order('tipo').order('orden').order('valor'),
    sb.from('perfiles').select('*').order('creado_en'),
    AT.rpc('rpc_estado_sync_sheets').catch(function (e) { return { _error: e.message }; }),
    sb.from('sci_areas').select('*').order('orden').order('nombre'),
    sb.from('uva_catalogo').select('zona,fundo,lote,activo').eq('activo', true)
  ]).then(function (r) {
    [0, 1, 2].forEach(function (i) { if (r[i].error) throw new Error(r[i].error.message); });
    CONFIG.parametros = {};
    (r[0].data || []).forEach(function (p) { CONFIG.parametros[p.clave] = p.valor; });
    CONFIG.listas = r[1].data || [];
    CONFIG.usuarios = r[2].data || [];
    CONFIG.sync = r[3] || {};
    CONFIG.areas = r[4].error ? [] : (r[4].data || []);
    CONFIG.uvaCatalogo = r[5].error ? [] : (r[5].data || []);
  });
};

CONFIG.refrescar = function () {
  return CONFIG.cargar().then(CONFIG.pintarTab).catch(function (e) { DR.toast(e.message, 'error'); });
};

CONFIG.render = function (cont) {
  cont.innerHTML = UI.encabezado('Configuración', 'Panel de administración', 'Da acceso a tu equipo, ajusta las opciones de captura y conecta el espejo en Google Sheets.') +
    '<div class="segmentos entra" role="tablist" style="grid-template-columns:repeat(' + CONFIG.TABS.length + ',minmax(0,1fr))">' + CONFIG.TABS.map(function (t) {
      return '<button type="button" role="tab" class="segmento' + (t.id === CONFIG.tab ? ' activo' : '') + '" data-tab="' + t.id + '">' + t.ico + '<span>' + t.t + '</span></button>';
    }).join('') + '</div><div id="cfgCuerpo"></div>';
  DR.$$('.segmento', cont).forEach(function (b) {
    b.onclick = function () {
      var yo = this;
      if (CONFIG.tab === 'areas' && yo.getAttribute('data-tab') !== 'areas' && CONFIG.areasPendientes() &&
          !window.confirm('Tienes nombres de áreas sin guardar. Si cambias de pestaña, se descartan.')) return;
      CONFIG.tab = yo.getAttribute('data-tab');
      DR.$$('.segmento', cont).forEach(function (s) { s.classList.toggle('activo', s === yo); });
      try { history.replaceState(null, '', '#' + CONFIG.tab); } catch (e) { /* sin history */ }
      CONFIG.pintarTab();
    };
  });
  DR.entrarPaneles('#contenido');
  CONFIG.pintarTab();
};

CONFIG.pintarTab = function () {
  var c = DR.$('#cfgCuerpo');
  if (!c) return;
  var fn = { usuarios: CONFIG.tabUsuarios, accesos: CONFIG.tabAccesos, areas: CONFIG.tabAreas, listas: CONFIG.tabListas, sheets: CONFIG.tabSheets, ajustes: CONFIG.tabAjustes }[CONFIG.tab] || CONFIG.tabUsuarios;
  fn(c);
  DR.entrarPaneles('#cfgCuerpo');
};

/* ============================================================ USUARIOS */
CONFIG.iniciales = function (texto) {
  var p = String(texto || '?').trim().split(/\s+/);
  return DR.esc(((p[0] || '')[0] || '?') + ((p[1] || '')[0] || '')).toUpperCase();
};

/** "Juan Carlos Pérez Quispe" → juan.perez · "Ana Torres" → ana.torres */
CONFIG.sugerirUsuario = function (nombre) {
  var p = String(nombre || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '';
  var apellido = p.length >= 4 ? p[p.length - 2] : p[1];
  return (apellido ? p[0] + '.' + apellido : p[0]).substring(0, 40);
};

CONFIG.tabUsuarios = function (c) {
  var guia = '<ol class="guia">' +
    '<li><b>1</b><div><strong>Crea el usuario aquí abajo</strong><span>Escribe el nombre de la persona y elige qué podrá hacer. No necesita correo: el usuario se arma solo (ej. <i>juan.perez</i>).</span></div></li>' +
    '<li><b>2</b><div><strong>Compártele su acceso</strong><span>Al crearlo verás su usuario y una contraseña temporal, con botones para copiarlos o enviarlos por WhatsApp.</span></div></li>' +
    '<li><b>3</b><div><strong>Primer ingreso</strong><span>La persona abre esta misma página, entra con esos datos y el sistema le pide crear su propia contraseña.</span></div></li></ol>';

  var roles = '<div class="roles">' + CONFIG.ROLES.map(function (r) {
    return '<button type="button" class="rol-op' + (r.id === CONFIG.rolNuevo ? ' activo' : '') + '" data-rol="' + r.id + '" style="--c:' + r.c + '"><i></i><div><b>' + r.t + '</b><span>' + r.d + '</span></div></button>';
  }).join('') + '</div>';

  var form = '<div class="form">' +
    '<div class="campo ancho"><label for="nuNombre">Nombre completo</label><input id="nuNombre" placeholder="Ej. Juan Pérez Quispe" autocomplete="off"></div>' +
    '<div class="campo"><label for="nuUsuario">Usuario para ingresar</label><input id="nuUsuario" placeholder="juan.perez" autocapitalize="none" autocomplete="off" spellcheck="false"><div class="ayuda-campo">Se sugiere solo; puedes cambiarlo.</div></div>' +
    '<div class="campo"><label for="nuArea">Área (opcional)</label><input id="nuArea" placeholder="Ej. Calidad campo" autocomplete="off"></div>' +
    '<div class="campo ancho"><label>¿Qué podrá hacer?</label>' + roles + '</div>' +
    '<div class="campo ancho' + (CONFIG.rolNuevo === 'admin' ? ' oculto' : '') + '" id="nuAccesosCampo"><label>¿Qué podrá ver?</label>' + CONFIG.selectorAccesos('nuAccesos', CONFIG.accesosNuevo) + '</div>' +
    '<div class="campo ancho"><label>Fundos donde registra ciclos</label>' + CONFIG.selectorFundos('nuFundos', CONFIG.fundosNuevo) +
      '<div class="ayuda-campo">Marca uno o más para que solo pueda elegir esos. Sin marcar = todos los fundos.</div></div>' +
    '<div class="campo ancho' + (CONFIG.rolNuevo === 'admin' ? ' oculto' : '') + '" id="nuCiclosCampo"><label>Ciclos que ve · Arándano</label>' + CONFIG.selectorVerCiclos('nuVerCiclos', CONFIG.soloPropiosNuevo) +
      '<label style="margin-top:10px">Ciclos que ve · Uva</label>' + CONFIG.selectorVerCiclos('nuVerCiclosUva', CONFIG.soloPropiosUvaNuevo) +
      '<div class="ayuda-campo">«Solo los suyos»: solo ve (y en Uva solo edita) los ciclos que él creó, dentro de sus fundos. «Todos»: en Uva puede continuar y completar ciclos de otras personas de sus fundos (ej. el auxiliar de carga).</div></div>' +
    '<div class="campo ancho"><label for="nuClave">Contraseña (opcional)</label><input id="nuClave" placeholder="Déjalo vacío y se genera una temporal" autocomplete="off"></div>' +
    '</div><div class="acciones"><button type="button" class="btn verde grande" id="btnCrearUsuario">' + DR.ICONOS.mas + '<span>Crear usuario</span></button></div>';

  var yo = AT.perfil ? AT.perfil.id : '';
  var lista = CONFIG.usuarios.map(function (u) {
    var pills = UI.pill(CONFIG.NOMBRE_ROL[u.rol] || u.rol, { 'Administrador': 'naranja', 'Captura en campo': 'verde', 'Solo consulta': 'azul' }) +
      (u.activo ? '' : ' <span class="pill rojo">Desactivado</span>') +
      (u.activo && u.debe_cambiar_password ? ' <span class="pill gris">Aún no crea su contraseña</span>' : '') +
      (u.id === yo ? ' <span class="pill gris">Tú</span>' : '') +
      (u.rol === 'admin' ? '' : ' <span class="pill ' + (u.accesos ? 'azul' : 'gris') + '">' + DR.esc(CONFIG.textoAccesos(u.accesos)) + '</span>') +
      (u.rol === 'admin' || !CONFIG.textoHorariosUsuario(u) ? '' : ' <span class="pill naranja">' + DR.esc(CONFIG.textoHorariosUsuario(u)) + '</span>') +
      (u.rol === 'admin' ? '' : ' <span class="pill ' + ((u.fundos || []).length ? 'azul' : 'gris') + '">' + DR.esc(CONFIG.textoFundos(u.fundos)) + '</span>') +
      (u.rol === 'admin' ? '' : ' <span class="pill ' + (u.ciclos_solo_propios ? 'azul' : 'gris') + '">Arándano: ' + CONFIG.textoVerCiclos(u.ciclos_solo_propios).toLowerCase() + '</span>' +
        ' <span class="pill ' + (CONFIG.soloUva(u) ? 'azul' : 'gris') + '">Uva: ' + CONFIG.textoVerCiclos(CONFIG.soloUva(u)).toLowerCase() + '</span>');
    var selector = '<select data-rol-de="' + u.id + '"' + (u.id === yo ? ' disabled' : '') + ' aria-label="Rol de ' + DR.esc(u.nombre) + '">' +
      CONFIG.ROLES.map(function (r) { return '<option value="' + r.id + '"' + (r.id === u.rol ? ' selected' : '') + '>' + r.t + '</option>'; }).join('') + '</select>';
    return '<div class="usuario-card' + (u.activo ? '' : ' inactivo') + '"><div class="ini">' + CONFIG.iniciales(u.nombre || u.usuario) + '</div>' +
      '<div class="u-cuerpo"><div class="u-nombre">' + DR.esc(u.nombre) + '</div>' +
      '<div class="u-det">' + DR.esc(u.usuario) + (u.area ? ' · ' + DR.esc(u.area) : '') + '</div><div class="u-pills">' + pills + '</div></div>' +
      '<div class="u-acciones">' + selector +
        (u.rol === 'admin' ? '' : '<button type="button" class="btn sec chico" data-accesos-de="' + u.id + '">Accesos</button>') +
        (u.rol === 'admin' ? '' : '<button type="button" class="btn sec chico" data-fundos-de="' + u.id + '">Fundos</button>') +
        (u.rol === 'admin' ? '' : '<button type="button" class="btn sec chico" data-ciclos-de="' + u.id + '">Ciclos que ve</button>') +
        '<button type="button" class="btn sec chico" data-usuario-de="' + u.id + '">Cambiar usuario</button>' +
        '<button type="button" class="btn sec chico" data-reset="' + u.id + '">Nueva contraseña</button>' +
        (u.id === yo ? '' : '<button type="button" class="btn sec chico" data-activo-de="' + u.id + '" data-activo="' + u.activo + '">' + (u.activo ? 'Desactivar' : 'Reactivar') + '</button>') +
      '</div></div>';
  }).join('');

  c.innerHTML = UI.panel('Cómo dar acceso a una persona', '', guia) +
    UI.panel('Nuevo usuario', '', form) +
    UI.panel('Usuarios con acceso', CONFIG.usuarios.length + ' usuario(s)', lista || '<div class="vacio">Sin usuarios.</div>');

  var inpNombre = DR.$('#nuNombre'), inpUsuario = DR.$('#nuUsuario');
  CONFIG.usuarioEditado = false;
  inpNombre.oninput = function () { if (!CONFIG.usuarioEditado) inpUsuario.value = CONFIG.sugerirUsuario(this.value); };
  inpUsuario.oninput = function () { CONFIG.usuarioEditado = !!this.value; };
  DR.$$('.rol-op', c).forEach(function (b) {
    b.onclick = function () {
      var yo2 = this;
      CONFIG.rolNuevo = yo2.getAttribute('data-rol');
      DR.$$('.rol-op', c).forEach(function (x) { x.classList.toggle('activo', x === yo2); });
      DR.$('#nuAccesosCampo').classList.toggle('oculto', CONFIG.rolNuevo === 'admin');
      DR.$('#nuCiclosCampo').classList.toggle('oculto', CONFIG.rolNuevo === 'admin');
      if (DR.anima) anime({ targets: yo2, scale: [0.97, 1], duration: 300, easing: 'easeOutBack' });
    };
  });
  DR.$('#btnCrearUsuario').onclick = CONFIG.crearUsuario;
  CONFIG.enlazarSelectorFundos('nuFundos', function (lista) { CONFIG.fundosNuevo = lista; });
  CONFIG.enlazarSelectorAccesos('nuAccesos', CONFIG.accesosNuevo);
  CONFIG.enlazarSelectorVerCiclos('nuVerCiclos', function (v) { CONFIG.soloPropiosNuevo = v; });
  CONFIG.enlazarSelectorVerCiclos('nuVerCiclosUva', function (v) { CONFIG.soloPropiosUvaNuevo = v; });
  DR.$$('[data-ciclos-de]', c).forEach(function (b) {
    b.onclick = function () { CONFIG.editarVerCiclos(CONFIG.buscarUsuario(this.getAttribute('data-ciclos-de'))); };
  });
  DR.$$('[data-accesos-de]', c).forEach(function (b) {
    b.onclick = function () { CONFIG.editarAccesos(CONFIG.buscarUsuario(this.getAttribute('data-accesos-de'))); };
  });
  DR.$$('[data-fundos-de]', c).forEach(function (b) {
    b.onclick = function () { CONFIG.editarFundos(CONFIG.buscarUsuario(this.getAttribute('data-fundos-de'))); };
  });
  DR.$$('[data-usuario-de]', c).forEach(function (b) {
    b.onclick = function () { CONFIG.cambiarUsuario(CONFIG.buscarUsuario(this.getAttribute('data-usuario-de'))); };
  });

  DR.$$('[data-reset]', c).forEach(function (b) {
    b.onclick = function () {
      var u = CONFIG.buscarUsuario(this.getAttribute('data-reset'));
      if (!u || !window.confirm('¿Generar una nueva contraseña para ' + u.nombre + '? La actual dejará de funcionar.')) return;
      var btn = this; btn.disabled = true;
      AT.llamarFuncion('admin-usuarios', { accion: 'reset', id: u.id }).then(function (r) {
        CONFIG.mostrarCredenciales(r, 'reset');
        return CONFIG.refrescar();
      }).catch(function (e) { DR.toast(e.message, 'error'); btn.disabled = false; });
    };
  });
  DR.$$('[data-activo-de]', c).forEach(function (b) {
    b.onclick = function () {
      var u = CONFIG.buscarUsuario(this.getAttribute('data-activo-de')), activar = this.getAttribute('data-activo') !== 'true';
      if (!u) return;
      if (!activar && !window.confirm('¿Desactivar a ' + u.nombre + '? No podrá volver a ingresar hasta que lo reactives.')) return;
      var btn = this; btn.disabled = true;
      AT.llamarFuncion('admin-usuarios', { accion: 'actualizar', id: u.id, activo: activar }).then(function () {
        DR.toast(u.nombre + (activar ? ' fue reactivado.' : ' fue desactivado.'));
        return CONFIG.refrescar();
      }).catch(function (e) { DR.toast(e.message, 'error'); btn.disabled = false; });
    };
  });
  DR.$$('[data-rol-de]', c).forEach(function (s) {
    s.onchange = function () {
      var u = CONFIG.buscarUsuario(this.getAttribute('data-rol-de')), rol = this.value;
      AT.llamarFuncion('admin-usuarios', { accion: 'actualizar', id: u.id, rol: rol }).then(function () {
        DR.toast(u.nombre + ' ahora es: ' + CONFIG.NOMBRE_ROL[rol] + '.');
        return CONFIG.refrescar();
      }).catch(function (e) { DR.toast(e.message, 'error'); CONFIG.refrescar(); });
    };
  });
};

/* ---- cambiar usuario: el servidor actualiza también la cuenta de acceso; la contraseña se mantiene ---- */
CONFIG.cambiarUsuario = function (u) {
  if (!u) return;
  UI.abrirHoja('<div class="asa"></div>' +
    '<div class="res-nombre">' + DR.esc(u.nombre) + '</div>' +
    '<div class="res-dni">Usuario actual: <b>' + DR.esc(u.usuario) + '</b></div>' +
    '<div class="campo" style="margin-top:14px"><label for="hojaUsuario">Nuevo usuario</label>' +
      '<input id="hojaUsuario" value="' + DR.esc(u.usuario) + '" autocapitalize="none" autocomplete="off" spellcheck="false"></div>' +
    '<div class="aviso" style="margin-top:14px">Desde ahora ingresará con el <b>nuevo usuario</b> y su <b>misma contraseña</b>. Avísale del cambio.</div>' +
    '<div class="acciones"><button type="button" class="btn sec" id="btnUsuarioCancelar" style="flex:1">Cancelar</button>' +
    '<button type="button" class="btn verde" id="btnUsuarioGuardar" style="flex:1">Guardar</button></div>');
  var inp = DR.$('#hojaUsuario');
  inp.focus(); inp.select();
  DR.$('#btnUsuarioCancelar').onclick = UI.cerrarHoja;
  DR.$('#btnUsuarioGuardar').onclick = function () {
    var nuevo = inp.value.trim(), btn = this;
    if (!nuevo) { DR.toast('Escribe el nuevo usuario.', 'error'); return; }
    btn.disabled = true;
    AT.llamarFuncion('admin-usuarios', { accion: 'actualizar', id: u.id, usuario: nuevo }).then(function (r) {
      UI.cerrarHoja();
      var final = r && r.perfil ? r.perfil.usuario : nuevo;
      if (AT.perfil && AT.perfil.id === u.id) AT.perfil.usuario = final;
      DR.toast(u.nombre + ' ahora ingresa como ' + final + '.');
      return CONFIG.refrescar();
    }).catch(function (e) { btn.disabled = false; DR.toast(e.message, 'error'); });
  };
};

/* ---- fundos asignados: el usuario solo puede elegir estos al registrar ciclos ([] = todos) ----
 * Valen para Arándano y para Uva (0055): se comparan sin tildes ni espacios sobrantes, así
 * «LA MAQUINA» de la lista equivale a «LA MÁQUINA» del catálogo de Uva. */
CONFIG.llave = function (s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
};
/** Fundos del catálogo de Uva: [{ zona, fundo, lotes }]. */
CONFIG.fundosUva = function () {
  var o = {};
  (CONFIG.uvaCatalogo || []).forEach(function (f) {
    var k = f.zona + '|' + f.fundo;
    (o[k] = o[k] || { zona: f.zona, fundo: f.fundo, lotes: 0 }).lotes++;
  });
  return Object.keys(o).sort().map(function (k) { return o[k]; });
};
CONFIG.fundosDisponibles = function (extra) {
  var l = CONFIG.listas.filter(function (x) { return x.tipo === 'fundo' && x.activo; }).map(function (x) { return x.valor; });
  var llaves = l.map(CONFIG.llave);
  CONFIG.fundosUva().forEach(function (u) { if (llaves.indexOf(CONFIG.llave(u.fundo)) < 0) { l.push(u.fundo); llaves.push(CONFIG.llave(u.fundo)); } });
  (extra || []).forEach(function (f) { if (llaves.indexOf(CONFIG.llave(f)) < 0) { l.push(f); llaves.push(CONFIG.llave(f)); } });
  return l;
};
CONFIG.textoFundos = function (fundos) {
  fundos = fundos || [];
  if (!fundos.length) return 'Todos los fundos';
  return fundos.length <= 2 ? fundos.join(' · ') : fundos.length + ' fundos';
};
CONFIG.selectorFundos = function (id, marcados) {
  var ops = CONFIG.fundosDisponibles(marcados);
  if (!ops.length) return '<span class="nota-vacia">No hay fundos. Agrégalos en Config → Listas.</span>';
  return '<div class="opciones" id="' + id + '">' + ops.map(function (f) {
    return '<button type="button" class="opcion' + (marcados.indexOf(f) > -1 ? ' activa' : '') + '" data-fundo="' + DR.esc(f) + '">' + DR.esc(f) + '</button>';
  }).join('') + '</div>';
};
CONFIG.enlazarSelectorFundos = function (id, alCambiar) {
  var grupo = DR.$('#' + id);
  if (!grupo) return;
  grupo.onclick = function (ev) {
    var op = ev.target.closest('.opcion');
    if (!op) return;
    op.classList.toggle('activa');
    if (DR.anima) anime({ targets: op, scale: [0.9, 1], duration: 320, easing: 'easeOutBack' });
    alCambiar(DR.$$('.opcion.activa', grupo).map(function (o) { return o.getAttribute('data-fundo'); }));
  };
};
CONFIG.editarFundos = function (u) {
  if (!u) return;
  var elegidos = (u.fundos || []).slice();
  UI.abrirHoja('<div class="asa"></div>' +
    '<div class="res-nombre">' + DR.esc(u.nombre) + '</div>' +
    '<div class="res-dni">Fundos donde puede registrar ciclos</div>' +
    '<div style="margin-top:14px">' + CONFIG.selectorFundos('hojaFundos', elegidos) + '</div>' +
    '<div class="aviso" style="margin-top:14px">Solo verá y podrá elegir los fundos marcados, y solo podrá seguir ciclos de esos fundos, <b>en Arándano y en Uva</b> (los nombres se comparan sin tildes). <b>Sin marcar ninguno = todos los fundos.</b></div>' +
    '<div class="acciones"><button type="button" class="btn sec" id="btnFundosCancelar" style="flex:1">Cancelar</button>' +
    '<button type="button" class="btn verde" id="btnFundosGuardar" style="flex:1">Guardar</button></div>');
  CONFIG.enlazarSelectorFundos('hojaFundos', function (lista) { elegidos = lista; });
  DR.$('#btnFundosCancelar').onclick = UI.cerrarHoja;
  // 0080: antes de quitarle fundos, se avisa qué pallets de Uva tiene en proceso en esos fundos.
  // Los podrá terminar igual (son suyos); los cerrados dejan de verse en su celular, sin perderse.
  var avisado = null;
  var guardar = function (btn) {
    btn.disabled = true;
    AT.llamarFuncion('admin-usuarios', { accion: 'actualizar', id: u.id, fundos: elegidos }).then(function () {
      UI.cerrarHoja();
      DR.toast(u.nombre + ': ' + CONFIG.textoFundos(elegidos) + '.');
      return CONFIG.refrescar();
    }).catch(function (e) { btn.disabled = false; DR.toast(e.message, 'error'); });
  };
  DR.$('#btnFundosGuardar').onclick = function () {
    var btn = this, clave = JSON.stringify(elegidos);
    if (avisado === clave) { guardar(btn); return; }
    btn.disabled = true;
    AT.rpc('rpc_uva_en_proceso_fuera', { p_usuario: u.id, p_fundos: elegidos }).catch(function () { return []; }).then(function (lista) {
      btn.disabled = false;
      lista = lista || [];
      if (!lista.length) { guardar(btn); return; }
      avisado = clave;
      var caja = DR.$('#avisoFundosUva');
      if (!caja) {
        caja = document.createElement('div');
        caja.id = 'avisoFundosUva'; caja.className = 'aviso alerta'; caja.style.marginTop = '12px';
        btn.closest('.acciones').before(caja);
      }
      caja.innerHTML = '<b>' + DR.esc(u.nombre) + ' tiene ' + lista.length + ' pallet(s) de Uva en proceso</b> en los fundos que le quitas:<br>' +
        lista.map(function (p) {
          return '· ' + DR.esc(p.fundo) + ' — pallet ' + DR.esc(p.pallet || 's/n') + (p.lote ? ' · lote ' + DR.esc(p.lote) : '') +
            ' (' + DR.esc(p.fecha) + ', ' + p.etapas + '/8 etapas)';
        }).join('<br>') +
        '<br>Podrá <b>terminarlos</b> aunque le quites el fundo, porque son suyos. Sus pallets ya cerrados de esos fundos dejarán de verse en su celular (siguen guardados en Integra) y se le avisará el motivo.';
      btn.textContent = 'Guardar de todos modos';
    });
  };
};

/* ---- ciclos que ve: todos (de sus fundos) o solo los que él creó. Arándano: perfiles.ciclos_solo_propios (0042);
 *      Uva: perfiles.uva_solo_propios (0058, antes usaba el mismo de Arándano). ---- */
/** Uva sin la columna propia (base sin 0058) usa el valor de Arándano, que es el que rige. */
CONFIG.soloUva = function (u) { return u.uva_solo_propios !== undefined && u.uva_solo_propios !== null ? !!u.uva_solo_propios : !!u.ciclos_solo_propios; };
CONFIG.textoVerCiclos = function (soloPropios) { return soloPropios ? 'Solo sus ciclos' : 'Todos los ciclos'; };
CONFIG.selectorVerCiclos = function (id, soloPropios) {
  return '<div class="opciones" id="' + id + '">' + [[false, 'Todos los ciclos'], [true, 'Solo los suyos']].map(function (o) {
    return '<button type="button" class="opcion' + (o[0] === !!soloPropios ? ' activa' : '') + '" data-solo="' + o[0] + '">' + o[1] + '</button>';
  }).join('') + '</div>';
};
CONFIG.enlazarSelectorVerCiclos = function (id, alCambiar) {
  var grupo = DR.$('#' + id);
  if (!grupo) return;
  grupo.onclick = function (ev) {
    var op = ev.target.closest('.opcion');
    if (!op) return;
    DR.$$('.opcion', grupo).forEach(function (o) { o.classList.toggle('activa', o === op); });
    if (DR.anima) anime({ targets: op, scale: [0.9, 1], duration: 320, easing: 'easeOutBack' });
    alCambiar(op.getAttribute('data-solo') === 'true');
  };
};
CONFIG.editarVerCiclos = function (u) {
  if (!u) return;
  var solo = !!u.ciclos_solo_propios, soloUva = CONFIG.soloUva(u);
  UI.abrirHoja('<div class="asa"></div>' +
    '<div class="res-nombre">' + DR.esc(u.nombre) + '</div>' +
    '<div class="res-dni">Ciclos que puede ver en Tiempos de ciclo</div>' +
    '<div class="sep-titulo" style="margin-top:14px">Arándano</div>' + CONFIG.selectorVerCiclos('hojaVerCiclos', solo) +
    '<div class="sep-titulo" style="margin-top:14px">Uva</div>' + CONFIG.selectorVerCiclos('hojaVerCiclosUva', soloUva) +
    '<div class="aviso" style="margin-top:14px"><b>Todos los ciclos:</b> ve los ciclos de cualquier persona en sus fundos asignados. En Uva además puede continuarlos y completarlos (ej. el auxiliar de carga). Dos ciclos iniciados por separado nunca se unen, aunque tengan el mismo N° de pallet.<br>' +
      '<b>Solo los suyos:</b> solo ve (y sigue) los ciclos que él mismo creó; en Uva no puede editar ni unirse a ciclos de otras personas. Los fundos asignados se siguen aplicando.</div>' +
    '<div class="acciones"><button type="button" class="btn sec" id="btnVerCiclosCancelar" style="flex:1">Cancelar</button>' +
    '<button type="button" class="btn verde" id="btnVerCiclosGuardar" style="flex:1">Guardar</button></div>');
  CONFIG.enlazarSelectorVerCiclos('hojaVerCiclos', function (v) { solo = v; });
  CONFIG.enlazarSelectorVerCiclos('hojaVerCiclosUva', function (v) { soloUva = v; });
  DR.$('#btnVerCiclosCancelar').onclick = UI.cerrarHoja;
  DR.$('#btnVerCiclosGuardar').onclick = function () {
    var btn = this;
    btn.disabled = true;
    AT.llamarFuncion('admin-usuarios', { accion: 'actualizar', id: u.id, ciclos_solo_propios: solo, uva_solo_propios: soloUva }).then(function () {
      UI.cerrarHoja();
      DR.toast(u.nombre + ': Arándano ' + CONFIG.textoVerCiclos(solo).toLowerCase() + ' · Uva ' + CONFIG.textoVerCiclos(soloUva).toLowerCase() + '.');
      return CONFIG.refrescar();
    }).catch(function (e) { btn.disabled = false; DR.toast(e.message, 'error'); });
  };
};

/* ---- accesos: grupos, módulos y funciones que ve el usuario (null = acceso completo) ---- */
CONFIG.todasFunciones = function (grupo) {
  var ids = [];
  AT.ACCESOS.forEach(function (g) {
    if (grupo && g.id !== grupo) return;
    g.modulos.forEach(function (m) { m.funciones.forEach(function (f) { ids.push(f.id); }); });
  });
  return ids;
};
/** Funciones porDefecto del módulo de k, si el usuario aún no tiene ninguna función de ese módulo. */
CONFIG.funcionesPorDefecto = function (k, lista) {
  var r = [];
  AT.ACCESOS.forEach(function (g) {
    g.modulos.forEach(function (m) {
      var ids = m.funciones.map(function (f) { return f.id; });
      if (ids.indexOf(k) < 0 || lista.some(function (x) { return ids.indexOf(x) > -1; })) return;
      r = m.funciones.filter(function (f) { return f.porDefecto && f.id !== k; }).map(function (f) { return f.id; });
    });
  });
  return r;
};
CONFIG.valorAccesos = function (estado) { return estado.completo ? null : estado.lista.slice(); };
/** «⏰ Arándano 07:00–18:00 · …» con los horarios (Config › Accesos) de los módulos que ve; '' si ninguno. */
CONFIG.textoHorariosUsuario = function (u) {
  var hs = CONFIG.horariosGuardados(), p = { rol: 'captura', accesos: u.accesos }, r = [];
  AT.ACCESOS.forEach(function (g) {
    g.modulos.forEach(function (m) {
      var h = hs[m.id];
      if (!h || !h.desde || !h.hasta || !AT.tieneAcceso(m.id, p)) return;
      var excepcion = (h.excepciones || []).indexOf(u.id) >= 0;
      r.push(m.t.replace(/^.*· /, '') + ' ' + (excepcion ? 'todo el día (excepción)' : h.desde + '–' + h.hasta));
    });
  });
  return r.length ? '⏰ ' + r.join(' · ') : '';
};
CONFIG.textoAccesos = function (accesos) {
  if (!accesos) return 'Acceso completo';
  var p = { rol: 'captura', accesos: accesos };
  var grupos = AT.ACCESOS.filter(function (g) { return AT.tieneAcceso(g.id, p); }).map(function (g) { return g.t.replace('Ingeniería · ', ''); });
  if (!grupos.length) return 'Sin módulos';
  return grupos.join(' · ') + ' (' + accesos.length + ' función' + (accesos.length === 1 ? '' : 'es') + ')';
};
CONFIG.selectorAccesos = function (id) {
  var horarios = CONFIG.horariosGuardados();
  var chip = function (f, t) {
    return '<button type="button" class="opcion" data-acceso="' + f.id + '">' + DR.esc(t) + (f.registra ? ' ✎' : '') + '</button>';
  };
  return '<div class="accesos" id="' + id + '">' +
    '<button type="button" class="opcion acc-todo" data-acc-todo>Acceso completo</button>' +
    '<div class="ayuda-campo">Ve todo, incluidos los módulos que se agreguen después. Así quedaron los usuarios que ya existían.</div>' +
    AT.ACCESOS.map(function (g) {
      return '<div class="acc-grupo"><div class="acc-grupo-cab"><b>' + DR.esc(g.t) + '</b>' +
        '<button type="button" class="btn sec chico" data-acc-grupo="' + g.id + '">Todo el grupo</button></div>' +
        g.modulos.map(function (m) {
          var solo = m.funciones.length === 1;
          return '<div class="acc-mod">' + (solo ? '' : '<span>' + DR.esc(m.t) + '</span>') +
            '<div class="opciones">' + m.funciones.map(function (f) { return chip(f, solo ? m.t : f.t); }).join('') + '</div>' +
            (horarios[m.id] ? '<div class="horario-linea">⏰ Horario: ' + DR.esc(AT.textoHorario(horarios[m.id])) + ' (se cambia en Config › Accesos)</div>' : '') + '</div>';
        }).join('') + '</div>';
    }).join('') +
    '<div class="ayuda-campo">✎ = registra datos: solo lo usa quien tiene el rol <b>Captura en campo</b>. Sin ✎ = consulta.</div></div>';
};
/** estado = { completo, lista }: se modifica en el lugar. */
CONFIG.enlazarSelectorAccesos = function (id, estado) {
  var cont = DR.$('#' + id);
  if (!cont) return;
  var pintar = function () {
    DR.$('[data-acc-todo]', cont).classList.toggle('activa', estado.completo);
    DR.$$('[data-acceso]', cont).forEach(function (o) {
      o.classList.toggle('activa', estado.completo || estado.lista.indexOf(o.getAttribute('data-acceso')) > -1);
    });
  };
  // Desde «Acceso completo», tocar una función parte de todo marcado.
  var salirDeCompleto = function () {
    if (estado.completo) { estado.completo = false; estado.lista = CONFIG.todasFunciones(); }
  };
  cont.onclick = function (ev) {
    var b = ev.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-acc-todo')) {
      estado.completo = !estado.completo;
      if (!estado.completo) estado.lista = [];
    } else if (b.hasAttribute('data-acc-grupo')) {
      salirDeCompleto();
      var ids = CONFIG.todasFunciones(b.getAttribute('data-acc-grupo'));
      var todos = ids.every(function (x) { return estado.lista.indexOf(x) > -1; });
      estado.lista = estado.lista.filter(function (x) { return ids.indexOf(x) < 0; });
      if (!todos) estado.lista = estado.lista.concat(ids);
    } else if (b.hasAttribute('data-acceso')) {
      salirDeCompleto();
      var k = b.getAttribute('data-acceso'), i = estado.lista.indexOf(k);
      if (i > -1) estado.lista.splice(i, 1);
      else {
        CONFIG.funcionesPorDefecto(k, estado.lista).forEach(function (x) { if (estado.lista.indexOf(x) < 0) estado.lista.push(x); });
        estado.lista.push(k);
      }
    } else return;
    if (DR.anima) anime({ targets: b, scale: [0.9, 1], duration: 320, easing: 'easeOutBack' });
    pintar();
  };
  pintar();
};
CONFIG.editarAccesos = function (u) {
  if (!u) return;
  var estado = { completo: !u.accesos, lista: (u.accesos || []).slice() };
  UI.abrirHoja('<div class="asa"></div>' +
    '<div class="res-nombre">' + DR.esc(u.nombre) + '</div>' +
    '<div class="res-dni">Qué grupos y funciones puede ver · ' + DR.esc(CONFIG.NOMBRE_ROL[u.rol] || u.rol) + '</div>' +
    '<div style="margin-top:14px">' + CONFIG.selectorAccesos('hojaAccesos') + '</div>' +
    '<div class="acciones"><button type="button" class="btn sec" id="btnAccesosCancelar" style="flex:1">Cancelar</button>' +
    '<button type="button" class="btn verde" id="btnAccesosGuardar" style="flex:1">Guardar</button></div>');
  CONFIG.enlazarSelectorAccesos('hojaAccesos', estado);
  DR.$('#btnAccesosCancelar').onclick = UI.cerrarHoja;
  DR.$('#btnAccesosGuardar').onclick = function () {
    var valor = CONFIG.valorAccesos(estado);
    if (valor && !valor.length) { DR.toast('Marca al menos una función o «Acceso completo».', 'error'); return; }
    var btn = this;
    btn.disabled = true;
    AT.llamarFuncion('admin-usuarios', { accion: 'actualizar', id: u.id, accesos: valor }).then(function () {
      UI.cerrarHoja();
      DR.toast(u.nombre + ': ' + CONFIG.textoAccesos(valor) + '.');
      return CONFIG.refrescar();
    }).catch(function (e) { btn.disabled = false; DR.toast(e.message, 'error'); });
  };
};

CONFIG.buscarUsuario = function (id) { return CONFIG.usuarios.filter(function (u) { return u.id === id; })[0]; };

CONFIG.crearUsuario = function () {
  var nombre = DR.$('#nuNombre').value.trim(), usuario = DR.$('#nuUsuario').value.trim() || CONFIG.sugerirUsuario(nombre);
  if (!nombre) { DR.toast('Escribe el nombre de la persona.', 'error'); DR.$('#nuNombre').focus(); return; }
  var accesos = CONFIG.rolNuevo === 'admin' ? null : CONFIG.valorAccesos(CONFIG.accesosNuevo);
  if (accesos && !accesos.length) {
    DR.toast('Marca qué podrá ver: al menos una función o «Acceso completo».', 'error');
    DR.$('#nuAccesosCampo').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  var btn = this;
  btn.disabled = true;
  btn.classList.add('cargando');
  AT.llamarFuncion('admin-usuarios', {
    accion: 'crear', nombre: nombre, usuario: usuario, area: DR.$('#nuArea').value.trim(),
    rol: CONFIG.rolNuevo, password: DR.$('#nuClave').value, fundos: CONFIG.rolNuevo === 'admin' ? [] : CONFIG.fundosNuevo,
    accesos: accesos, ciclos_solo_propios: CONFIG.rolNuevo !== 'admin' && CONFIG.soloPropiosNuevo,
    uva_solo_propios: CONFIG.rolNuevo !== 'admin' && CONFIG.soloPropiosUvaNuevo
  }).then(function (r) {
    CONFIG.fundosNuevo = [];
    CONFIG.soloPropiosNuevo = false;
    CONFIG.soloPropiosUvaNuevo = false;
    CONFIG.accesosNuevo = { completo: false, lista: [] };
    CONFIG.mostrarCredenciales(r, 'creado');
    return CONFIG.refrescar();
  }).catch(function (e) {
    DR.toast(e.message, 'error');
    btn.disabled = false;
    btn.classList.remove('cargando');
  });
};

CONFIG.mostrarCredenciales = function (r, tipo) {
  var url = location.origin + '/';
  var mensaje = 'Hola ' + r.nombre + ', ya tienes acceso a Integra Operaciones · Don Ricardo.\n\n' +
    'Ingresa en: ' + url + '\nUsuario: ' + r.usuario + '\nContraseña temporal: ' + r.password + '\n\n' +
    'Al entrar, el sistema te pedirá crear tu propia contraseña.';
  UI.abrirHoja('<div class="asa"></div>' +
    '<div class="res-estado">' + DR.ICONOS.check + '<span>' + (tipo === 'creado' ? 'Usuario creado' : 'Contraseña restablecida') + '</span></div>' +
    '<div class="res-nombre">' + DR.esc(r.nombre) + '</div>' +
    '<div class="res-dni">' + DR.esc(CONFIG.NOMBRE_ROL[r.rol] || '') + '</div>' +
    '<div class="cred">' +
      '<div class="cred-fila"><span>Página</span><b>' + DR.esc(url.replace(/^https?:\/\//, '')) + '</b></div>' +
      '<div class="cred-fila"><span>Usuario</span><b>' + DR.esc(r.usuario) + '</b></div>' +
      '<div class="cred-fila"><span>Contraseña</span><b class="clave">' + DR.esc(r.password) + '</b></div></div>' +
    '<div class="aviso alerta">Compártela ahora: por seguridad <b>no se vuelve a mostrar</b>. Si se pierde, usa «Nueva contraseña».</div>' +
    '<div class="acciones"><button type="button" class="btn azul" id="btnCopiarCred" style="flex:1">Copiar datos</button>' +
    '<a class="btn verde" id="btnWhatsapp" style="flex:1" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(mensaje) + '">Enviar por WhatsApp</a></div>' +
    '<button type="button" class="res-cerrar-sec" id="btnCerrarHoja">Listo, ya lo compartí</button>', { fija: true });
  DR.$('#btnCopiarCred').onclick = function () {
    UI.copiar(mensaje).then(function () { DR.toast('Datos copiados. Pégalos en un mensaje.'); })
      .catch(function () { DR.toast('No se pudo copiar; anótalos a mano.', 'error'); });
  };
  DR.$('#btnCerrarHoja').onclick = UI.cerrarHoja;
  DR.vibrar(40);
};

/* ============================================================ ÁREAS · CLIENTE INTERNO */
/**
 * Catálogo propio de áreas de Satisfacción del cliente interno (sci_areas). Auditoría 5S no
 * cambia (usa s5_areas). Aquí se separa lo que en 5S es una sola área, p. ej.
 * Producción → Producción Cítricos, Producción Arándano, Producción Uva Limpieza.
 * Renombrar actualiza también las encuestas ya registradas; el nombre anterior queda como
 * alias para que el importador de Excel lo siga reconociendo, salvo que otra área lo tome.
 *
 * Los nombres se editan todos y se guardan juntos con «Guardar cambios»
 * (rpc_sci_guardar_areas, una sola transacción): así editar una fila no borra lo escrito en
 * las demás, y un intercambio de nombres entre dos áreas es válido.
 */
CONFIG.areasPendientes = function () {
  return DR.$$('[data-area-nombre]').filter(function (inp) {
    var a = CONFIG.areas.filter(function (x) { return x.id === Number(inp.getAttribute('data-area-nombre')); })[0];
    return a && inp.value.trim() && inp.value.trim() !== a.nombre;
  }).length;
};

CONFIG.tabAreas = function (c) {
  var filas = CONFIG.areas.map(function (a) {
    var antes = (a.alias || []).filter(Boolean);
    return '<div class="area-fila' + (a.activo ? '' : ' inactiva') + '" data-area-fila="' + a.id + '">' +
      '<div class="area-campo"><input value="' + DR.esc(a.nombre) + '" data-area-nombre="' + a.id + '" aria-label="Nombre legal de ' + DR.esc(a.nombre) + '" autocomplete="off">' +
      (antes.length ? '<small>Antes: ' + antes.map(DR.esc).join(' · ') + '</small>' : '') + '</div>' +
      '<div class="area-acciones"><button type="button" class="btn sec chico" data-area-activa="' + a.id + '">' + (a.activo ? 'Desactivar' : 'Activar') + '</button></div></div>';
  }).join('');
  c.innerHTML = UI.panel('Áreas de Satisfacción del cliente interno', CONFIG.areas.filter(function (a) { return a.activo; }).length + ' activa(s) · Auditoría 5S no cambia',
    '<div class="aviso">Escribe el <b>nombre legal</b> de cada área. Puedes <b>separar</b> lo que en 5S es una sola área (ej. <i>Producción Cítricos</i>, <i>Producción Arándano</i>, <i>Producción Uva Limpieza</i>). Edita todos los nombres que necesites y guárdalos juntos. Renombrar actualiza también las encuestas ya registradas. Luego asigna a cada usuario su área en <b>Cliente interno → Evaluadores</b>.</div>' +
    '<div class="lista-add"><input id="inpNuevaArea" placeholder="Nueva área (nombre legal)…" autocomplete="off"><button type="button" class="btn chico verde" id="btnNuevaArea">Agregar</button></div>' +
    '<div class="areas-lista">' + (filas || '<div class="vacio">Todavía no hay áreas.</div>') + '</div>' +
    '<div class="areas-guardar oculto" id="areasGuardar"><span id="areasCuenta"></span>' +
      '<button type="button" class="btn sec chico" id="btnAreasDescartar">Descartar</button>' +
      '<button type="button" class="btn chico verde" id="btnAreasGuardar">Guardar cambios</button></div>');

  var buscar = function (id) { return CONFIG.areas.filter(function (a) { return a.id === Number(id); })[0]; };
  var entradas = DR.$$('[data-area-nombre]', c);
  var barra = DR.$('#areasGuardar', c), btnGuardar = DR.$('#btnAreasGuardar', c);

  var cambios = function () {
    return entradas.map(function (inp) {
      var a = buscar(inp.getAttribute('data-area-nombre'));
      return { a: a, nuevo: inp.value.trim() };
    }).filter(function (x) { return x.nuevo && x.nuevo !== x.a.nombre; });
  };
  var actualizarBarra = function () {
    var n = cambios().length;
    entradas.forEach(function (inp) {
      var a = buscar(inp.getAttribute('data-area-nombre')), v = inp.value.trim();
      inp.closest('.area-fila').classList.toggle('cambiada', !!v && v !== a.nombre);
    });
    barra.classList.toggle('oculto', !n);
    DR.$('#areasCuenta', c).textContent = n === 1 ? '1 nombre sin guardar' : n + ' nombres sin guardar';
    btnGuardar.textContent = 'Guardar cambios (' + n + ')';
  };
  var marcarError = function (mensaje) {
    // Los mensajes del servidor empiezan con el nombre actual del área entre «».
    DR.$$('.area-fila', c).forEach(function (f) { f.classList.remove('con-error'); });
    CONFIG.areas.forEach(function (a) {
      if (mensaje.indexOf('«' + a.nombre + '»') !== -1) {
        var fila = DR.$('[data-area-fila="' + a.id + '"]', c);
        if (fila && fila.classList.contains('cambiada')) fila.classList.add('con-error');
      }
    });
  };
  // Activar, desactivar y agregar vuelven a pintar la lista: antes se pregunta por lo escrito.
  var puedeRepintar = function () {
    var n = cambios().length;
    return !n || window.confirm('Tienes ' + n + ' nombre(s) sin guardar. Si sigues, se descartan.');
  };
  var guardarUno = function (btn, datos, ok) {
    btn.disabled = true;
    return AT.rpc('rpc_sci_guardar_area', { p: datos }).then(function () {
      DR.toast(ok);
      return CONFIG.refrescar();
    }).catch(function (e) { btn.disabled = false; DR.toast(e.message, 'error'); });
  };

  entradas.forEach(function (inp, i) {
    inp.oninput = actualizarBarra;
    inp.onkeydown = function (ev) {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      var siguiente = entradas[i + 1];
      if (siguiente) siguiente.focus(); else if (cambios().length) btnGuardar.focus();
    };
  });

  btnGuardar.onclick = function () {
    var lista = cambios();
    if (!lista.length) return;
    var salto = String.fromCharCode(10);
    if (!window.confirm('¿Guardar estos cambios?' + salto + salto +
        lista.map(function (x) { return '«' + x.a.nombre + '» → «' + x.nuevo + '»'; }).join(salto) +
        salto + salto + 'Se actualizan también las encuestas ya registradas. Auditoría 5S no cambia.')) return;
    var btn = this;
    btn.disabled = true;
    AT.rpc('rpc_sci_guardar_areas', { p: lista.map(function (x) { return { id: x.a.id, nombre: x.nuevo }; }) })
      .then(function () {
        DR.toast(lista.length === 1 ? 'Área renombrada: «' + lista[0].nuevo + '».' : lista.length + ' áreas renombradas.');
        return CONFIG.refrescar();
      })
      .catch(function (e) {
        // No se vuelve a pintar: lo escrito sigue en pantalla para corregirlo.
        btn.disabled = false;
        marcarError(e.message);
        DR.toast(e.message, 'error');
      });
  };
  DR.$('#btnAreasDescartar', c).onclick = function () {
    entradas.forEach(function (inp) { inp.value = buscar(inp.getAttribute('data-area-nombre')).nombre; });
    DR.$$('.area-fila', c).forEach(function (f) { f.classList.remove('con-error'); });
    actualizarBarra();
  };

  DR.$$('[data-area-activa]', c).forEach(function (b) {
    b.onclick = function () {
      var a = buscar(this.getAttribute('data-area-activa'));
      if (!puedeRepintar()) return;
      if (a.activo && !window.confirm('¿Desactivar «' + a.nombre + '»? Deja de ofrecerse en la encuesta; lo ya registrado se conserva.')) return;
      guardarUno(this, { id: a.id, activo: !a.activo }, a.activo ? 'Área desactivada.' : 'Área activada.');
    };
  });
  var agregar = function () {
    var inp = DR.$('#inpNuevaArea'), nombre = inp.value.trim();
    if (!nombre) { inp.focus(); return; }
    if (!puedeRepintar()) return;
    guardarUno(DR.$('#btnNuevaArea'), { nombre: nombre }, '«' + nombre + '» agregada.');
  };
  DR.$('#btnNuevaArea').onclick = agregar;
  DR.$('#inpNuevaArea').onkeydown = function (ev) { if (ev.key === 'Enter') agregar(); };
};

/* ============================================================ LISTAS */
CONFIG.tabListas = function (c) {
  c.innerHTML = CONFIG.TIPOS.map(function (tipo) {
    var items = CONFIG.listas.filter(function (l) { return l.tipo === tipo; });
    var activos = items.filter(function (l) { return l.activo; }).length;
    return UI.panel(CONFIG.TITULOS[tipo], activos + ' visible(s) en captura · toca una opción para ocultarla o mostrarla',
      '<div class="opciones">' + (items.length ? items.map(function (it) {
        return '<button type="button" class="opcion' + (it.activo ? ' activa' : ' inactiva') + '" data-lista-id="' + it.id + '" data-lista-activo="' + it.activo + '" style="--c:#76B729">' + DR.esc(it.valor) + '</button>';
      }).join('') : '<span class="nota-vacia">Todavía no hay opciones.</span>') + '</div>' +
      '<div class="lista-add"><input placeholder="Nueva ' + CONFIG.SINGULAR[tipo] + '…" data-nuevo-lista="' + tipo + '" autocomplete="off">' +
      '<button type="button" class="btn chico" data-agregar-lista="' + tipo + '">Agregar</button></div>');
  }).join('') + CONFIG.panelFundosUva() + CONFIG.panelCodigosPlanta();
  CONFIG.enlazarCodigosPlanta(c);

  DR.$$('[data-lista-id]', c).forEach(function (chip) {
    chip.onclick = function () {
      var id = this.getAttribute('data-lista-id'), activo = this.getAttribute('data-lista-activo') === 'true';
      sb.from('listas_maestras').update({ activo: !activo }).eq('id', id).then(function (r) {
        if (r.error) throw new Error(r.error.message);
        if (typeof CAPTURA !== 'undefined') CAPTURA.listas.fundo = [];
        return CONFIG.refrescar();
      }).catch(function (e) { DR.toast(e.message, 'error'); });
    };
  });
  var agregar = function (tipo) {
    var inp = DR.$('[data-nuevo-lista="' + tipo + '"]', c), valor = inp.value.trim();
    if (!valor) { inp.focus(); return; }
    sb.from('listas_maestras').insert({ tipo: tipo, valor: valor, activo: true, orden: 999 }).then(function (r) {
      if (r.error) throw new Error(/duplicate|unique/i.test(r.error.message) ? '«' + valor + '» ya existe en ' + CONFIG.TITULOS[tipo].toLowerCase() + '.' : r.error.message);
      DR.toast('«' + valor + '» agregado a ' + CONFIG.TITULOS[tipo].toLowerCase() + '.');
      if (typeof CAPTURA !== 'undefined') CAPTURA.listas.fundo = [];
      return CONFIG.refrescar();
    }).catch(function (e) { DR.toast(e.message, 'error'); });
  };
  DR.$$('[data-agregar-lista]', c).forEach(function (b) { b.onclick = function () { agregar(this.getAttribute('data-agregar-lista')); }; });
  DR.$$('[data-nuevo-lista]', c).forEach(function (inp) {
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') agregar(this.getAttribute('data-nuevo-lista')); });
  });
};

/**
 * Zonas y fundos del catálogo de Uva frente a la lista de fundos: los fundos asignados a un
 * usuario (Usuarios › Fundos) valen en los dos cultivos, así que aquí se ve qué coincide.
 */
CONFIG.panelFundosUva = function () {
  var uva = CONFIG.fundosUva();
  if (!uva.length) return '';
  var lista = CONFIG.listas.filter(function (l) { return l.tipo === 'fundo'; });
  var porLlave = {};
  lista.forEach(function (l) { porLlave[CONFIG.llave(l.valor)] = l; });
  var llavesUva = uva.map(function (u) { return CONFIG.llave(u.fundo); });
  var zonas = {};
  uva.forEach(function (u) { (zonas[u.zona] = zonas[u.zona] || []).push(u); });
  var faltan = uva.filter(function (u) { return !porLlave[CONFIG.llave(u.fundo)]; }).length;
  var soloArandano = lista.filter(function (l) { return l.activo && llavesUva.indexOf(CONFIG.llave(l.valor)) < 0; });
  return UI.panel('Fundos de Uva por zona', uva.length + ' fundo(s) en el catálogo de Uva · ' + (faltan ? faltan + ' sin coincidencia en la lista de fundos' : 'todos coinciden con la lista de fundos'),
    Object.keys(zonas).sort().map(function (z) {
      return '<div style="margin-bottom:10px"><div class="ayuda-campo" style="font-weight:600;margin-bottom:6px">Zona ' + DR.esc(z) + '</div><div class="opciones">' +
        zonas[z].map(function (u) {
          var l = porLlave[CONFIG.llave(u.fundo)];
          var txt = u.fundo + ' · ' + u.lotes + ' lote(s)' + (l && l.valor !== u.fundo ? ' = ' + l.valor : '') + (l ? (l.activo ? '' : ' (oculto en Arándano)') : ' · no está en la lista');
          return '<span class="opcion ' + (l ? 'activa' : 'inactiva') + '" style="cursor:default;--c:' + (l ? '#76B729' : '#EF7C3B') + '">' + DR.esc(txt) + '</span>';
        }).join('') + '</div></div>';
    }).join('') +
    (soloArandano.length ? '<div class="ayuda-campo">Solo en Arándano: ' + soloArandano.map(function (l) { return DR.esc(l.valor); }).join(', ') + '.</div>' : '') +
    '<div class="aviso" style="margin-top:10px">Los fundos que asignas en <b>Usuarios › Fundos</b> valen para Arándano y para Uva (sin importar tildes). ' +
      'Un fundo de Uva que no está en la lista igual aparece al asignar fundos; agrégalo arriba solo si también se registra Arándano en él.</div>');
};

/**
 * Código de planta de cada fundo (DON CARLOS → PDC). Lo usa Satisfacción del cliente
 * interno para separar los resultados por planta y sugerirla desde el nombre del Excel.
 */
CONFIG.panelCodigosPlanta = function () {
  var fundos = CONFIG.listas.filter(function (l) { return l.tipo === 'fundo'; });
  return UI.panel('Códigos de planta', 'Abreviatura de cada fundo (p. ej. PDC, PLM). Se usa en Satisfacción del cliente interno.',
    fundos.length ? '<div class="form">' + fundos.map(function (f) {
      return '<div class="campo"><label for="cod_' + f.id + '">' + DR.esc(f.valor) + '</label>' +
        '<input id="cod_' + f.id + '" data-codigo-fundo="' + f.id + '" value="' + DR.esc(f.codigo || '') + '" maxlength="8" autocapitalize="characters" placeholder="Sin código"></div>';
    }).join('') + '</div>' : '<span class="nota-vacia">Todavía no hay fundos.</span>');
};
CONFIG.enlazarCodigosPlanta = function (c) {
  DR.$$('[data-codigo-fundo]', c).forEach(function (inp) {
    inp.onchange = function () {
      var codigo = this.value.trim().toUpperCase() || null;
      this.value = codigo || '';
      sb.from('listas_maestras').update({ codigo: codigo }).eq('id', this.getAttribute('data-codigo-fundo')).then(function (r) {
        if (r.error) throw new Error(r.error.message);
        DR.toast(codigo ? 'Código ' + codigo + ' guardado.' : 'Código quitado.');
        return CONFIG.refrescar();
      }).catch(function (e) { DR.toast(e.message, 'error'); });
    };
  });
};

/* ============================================================ GOOGLE SHEETS */
CONFIG.urlHoja = function (valor) {
  var v = String(valor || '').trim();
  if (!v) return '';
  return /^https?:\/\//.test(v) ? v : 'https://docs.google.com/spreadsheets/d/' + v + '/edit';
};

CONFIG.tabSheets = function (c) {
  var s = CONFIG.sync || {};
  if (s._error) { c.innerHTML = UI.panel('Google Sheets', '', '<div class="aviso alerta">' + DR.esc(s._error) + '</div>'); return; }

  var email = s.sa_email || '', tieneHoja = !!String(s.sheet_id || '').trim();
  var item = function (bien, titulo, detalle) {
    return '<div class="check-item ' + (bien ? 'ok' : 'no') + '"><i>' + (bien ? DR.ICONOS.checkChico : DR.ICONOS.alertaChico) + '</i><div><b>' + titulo + '</b><span>' + detalle + '</span></div></div>';
  };
  var frec = function (m) { m = Number(m); return m < 60 ? 'cada ' + m + ' min' : (m === 1440 ? 'una vez al día' : 'cada ' + (m / 60) + ' h'); };

  var estado = '<div class="check-lista">' +
    item(s.tiene_credencial, 'Credencial de Google', s.tiene_credencial ? 'Cargada · ' + DR.esc(email) : 'Falta subir la clave JSON de la cuenta de servicio (último panel).') +
    item(tieneHoja, 'Hoja destino', tieneHoja ? '<a href="' + DR.esc(CONFIG.urlHoja(s.sheet_id)) + '" target="_blank" rel="noopener">Abrir la Google Sheet ↗</a>' : 'Falta pegar el enlace de la hoja.') +
    item(s.cron_activo, 'Sincronización automática', s.cron_activo ? 'Programada ' + frec(s.minutos || 60) + '; se ejecuta cuando la credencial y la hoja están listas.' : 'El programador no está activo.') +
    item(!!s.ultima_sync && !s.ultimo_error, 'Última sincronización', s.ultima_sync ? DR.fechaHora(s.ultima_sync) + ' · ' + DR.hace(s.ultima_sync) : 'Todavía no se ha sincronizado.') +
    '</div>' + (s.ultimo_error ? '<div class="aviso alerta" style="margin-top:12px"><b>Último error:</b> ' + DR.esc(s.ultimo_error) + '</div>' : '');

  var pasos = '<ol class="guia">' +
    '<li><b>1</b><div><strong>Sube la clave JSON</strong><span>El archivo que descargaste de Google Cloud (cuenta de servicio). Usa el último panel de esta página.</span></div></li>' +
    '<li><b>2</b><div><strong>Crea una Google Sheet y compártela como Editor con este correo</strong><span><a href="https://sheets.new" target="_blank" rel="noopener">Crear hoja nueva ↗</a> → botón «Compartir» → pega el correo → rol Editor.</span>' +
      (email ? '<div class="copiable"><code>' + DR.esc(email) + '</code><button type="button" class="btn sec mini" id="btnCopiarSa">Copiar</button></div>' : '<span class="ayuda-campo">El correo aparece aquí cuando subas la clave.</span>') + '</div></li>' +
    '<li><b>3</b><div><strong>Pega el enlace de la hoja y guarda</strong><span>Se sincroniza al instante y luego sola, con la frecuencia que elijas.</span></div></li></ol>';

  var form = '<div class="form"><div class="campo ancho"><label for="inpHoja">Enlace de la Google Sheet</label>' +
    '<input id="inpHoja" placeholder="https://docs.google.com/spreadsheets/d/…" value="' + DR.esc(s.sheet_id || '') + '" autocomplete="off" spellcheck="false"></div>' +
    '<div class="campo"><label for="selMinutos">Frecuencia</label><select id="selMinutos">' + [15, 30, 60, 120, 240, 720, 1440].map(function (m) {
      return '<option value="' + m + '"' + (String(m) === String(s.minutos) ? ' selected' : '') + '>' + frec(m).replace(/^./, function (x) { return x.toUpperCase(); }) + '</option>';
    }).join('') + '</select></div></div>' +
    '<div class="acciones"><button type="button" class="btn" id="btnGuardarHoja">Guardar</button>' +
    '<button type="button" class="btn azul" id="btnSyncAhora"' + (s.tiene_credencial && tieneHoja ? '' : ' disabled') + '>Sincronizar ahora</button></div>' +
    '<div id="syncResultado"></div>';

  var zona = function (titulo, detalle) {
    return '<label class="zona-carga"><input type="file" accept=".json,application/json" id="inpCredencial">' + DR.ICONOS.subir + '<b>' + titulo + '</b><span>' + detalle + '</span></label>';
  };
  var cred = s.tiene_credencial
    ? '<div class="aviso ok">Credencial guardada y cifrada en Supabase Vault. Solo súbela de nuevo si generas una clave nueva en Google Cloud.</div><div style="margin-top:12px">' + zona('Reemplazar clave JSON', 'Archivo .json de la cuenta de servicio') + '</div>'
    : zona('Subir clave JSON', 'Google Cloud → Cuentas de servicio → Claves → archivo .json') +
      '<div class="ayuda" style="text-align:left">Se guarda cifrada en Supabase Vault: nunca queda en el código, en GitHub ni en este celular.</div>';

  c.innerHTML = UI.panel('Estado del espejo', 'La app escribe las pestañas Ciclos_BD, Resumen_Semanal, Personal_Reubicacion, Auditoria_Escaneos, 5S_BD, 5S_Observaciones, 5S_Resumen, PM_Revisiones, PM_Hallazgos, PM_Resultados y Sync_Info. Tus otras pestañas no se tocan.', estado) +
    (s.tiene_credencial && tieneHoja && s.ultima_sync ? '' : UI.panel('Cómo conectarla (una sola vez)', '', pasos)) +
    UI.panel('Hoja destino y frecuencia', '', form) +
    UI.panel('Credencial de Google', '', cred);

  if (DR.$('#btnCopiarSa')) DR.$('#btnCopiarSa').onclick = function () { UI.copiar(email).then(function () { DR.toast('Correo copiado.'); }); };
  DR.$('#btnGuardarHoja').onclick = CONFIG.guardarHoja;
  DR.$('#btnSyncAhora').onclick = CONFIG.sincronizar;
  DR.$('#inpCredencial').onchange = CONFIG.subirCredencial;
};

/** Upsert: si la fila del parámetro no existe la crea (un UPDATE sobre una fila inexistente "funciona" sin guardar nada). */
CONFIG.guardarParametro = function (clave, valor) {
  return sb.from('parametros').upsert({ clave: clave, valor: String(valor), actualizado_en: new Date().toISOString() }, { onConflict: 'clave' })
    .select('clave,valor').then(function (r) {
      if (r.error) throw new Error(r.error.message);
      if (!r.data || !r.data.length || r.data[0].valor !== String(valor)) throw new Error('No se pudo guardar «' + clave + '». Verifica que tu usuario sea administrador.');
      return r.data[0];
    });
};

CONFIG.guardarHoja = function () {
  var enlace = DR.$('#inpHoja').value.trim(), minutos = DR.$('#selMinutos').value;
  if (enlace && !/docs\.google\.com\/spreadsheets\/d\/[\w-]+/.test(enlace) && !/^[\w-]{25,}$/.test(enlace)) {
    DR.toast('Ese enlace no parece de Google Sheets. Cópialo desde la barra del navegador con la hoja abierta.', 'error');
    return;
  }
  var btn = this; btn.disabled = true;
  Promise.all([
    CONFIG.guardarParametro('SHEETS_ID', enlace),
    CONFIG.guardarParametro('SHEETS_SYNC_MINUTOS', minutos)
  ]).then(function () {
    DR.toast('Configuración guardada.');
    return CONFIG.refrescar();
  }).then(function () {
    var s = CONFIG.sync || {};
    if (enlace && s.tiene_credencial) CONFIG.sincronizar();
  }).catch(function (e) { DR.toast(e.message, 'error'); btn.disabled = false; });
};

CONFIG.sincronizar = function () {
  var btn = DR.$('#btnSyncAhora');
  if (btn) { btn.disabled = true; btn.textContent = 'Sincronizando…'; }
  var mostrar = function (html) {
    var el = DR.$('#syncResultado');
    if (el) { el.innerHTML = html; if (DR.anima) anime({ targets: el, opacity: [0, 1], translateY: [8, 0], duration: 400, easing: 'easeOutQuad' }); }
  };
  AT.llamarFuncion('sync-sheets', {}).then(function (r) {
    return CONFIG.refrescar().then(function () {
      var f = r.filas || {};
      mostrar('<div class="aviso ok" style="margin-top:12px"><b>Listo: «' + DR.esc(r.hoja) + '» actualizada.</b><br>' +
        DR.num(f.ciclos) + ' ciclos · ' + DR.num(f.resumen) + ' filas de resumen · ' + DR.num(f.personal) + ' personas · ' + DR.num(f.escaneos) + ' escaneos' +
        (f.s5_bd !== undefined ? ' · ' + DR.num(f.s5_bd) + ' filas 5S · ' + DR.num(f.s5_observaciones) + ' observaciones 5S' : '') + '.' +
        (r.s5 && r.s5 !== 'OK' ? '<br>Auditoría 5S: ' + DR.esc(r.s5) : '') + '</div>');
      DR.toast('Google Sheet sincronizada.');
    });
  }).catch(function (e) {
    return CONFIG.refrescar().then(function () {
      mostrar('<div class="aviso alerta" style="margin-top:12px"><b>No se pudo sincronizar.</b><br>' + DR.esc(e.message) + '</div>');
    });
  });
};

CONFIG.subirCredencial = function () {
  var archivo = this.files && this.files[0];
  if (!archivo) return;
  if (archivo.size > 20000) { DR.toast('El archivo es demasiado grande para ser una clave de cuenta de servicio.', 'error'); return; }
  var zona = this.closest('.zona-carga');
  zona.classList.add('cargando');
  archivo.text().then(function (texto) {
    var j;
    try { j = JSON.parse(texto); } catch (e) { throw new Error('El archivo no es un JSON válido.'); }
    if (j.type !== 'service_account' || !j.client_email || !j.private_key) throw new Error('Ese JSON no es una clave de cuenta de servicio de Google.');
    return AT.rpc('rpc_guardar_credencial_google', { p_json: texto });
  }).then(function (email) {
    DR.toast('Credencial guardada: ' + email);
    return CONFIG.refrescar();
  }).catch(function (e) {
    zona.classList.remove('cargando');
    DR.toast(e.message, 'error');
  });
};

/* ============================================================ IMPORTAR EXCEL HISTÓRICO */
CONFIG.leerExcel = function () {
  var archivo = this.files && this.files[0];
  if (!archivo) return;
  var zona = DR.$('#zonaExcel');
  zona.classList.add('cargando');
  Promise.all([DR.cargarScript('../reubicacion/vendor/xlsx.full.min.js'), archivo.arrayBuffer()]).then(function (r) {
    var libro = XLSX.read(new Uint8Array(r[1]), { type: 'array' });
    CONFIG.excel = IMPORTAR_EXCEL.leerLibro(XLSX, libro);
    zona.classList.remove('cargando');
    CONFIG.pintarVistaExcel(CONFIG.excel, archivo.name);
  }).catch(function (e) {
    zona.classList.remove('cargando');
    DR.toast(e.message, 'error');
  });
};

CONFIG.pintarVistaExcel = function (res, nombreArchivo) {
  var s = res.resumen;
  var item = function (bien, titulo, detalle) {
    return '<div class="check-item ' + (bien ? 'ok' : 'no') + '"><i>' + (bien ? DR.ICONOS.checkChico : DR.ICONOS.alertaChico) + '</i><div><b>' + titulo + '</b><span>' + detalle + '</span></div></div>';
  };
  var fundos = Object.keys(s.fundos).sort().map(function (f) { return DR.esc(f) + ' (' + s.fundos[f] + ')'; }).join(', ');
  var avisos = res.avisos.length
    ? '<div class="aviso alerta" style="margin-top:10px"><b>' + res.avisos.length + ' aviso(s)</b><ul>' +
      res.avisos.slice(0, 8).map(function (a) { return '<li>' + DR.esc(a) + '</li>'; }).join('') +
      (res.avisos.length > 8 ? '<li>… y ' + (res.avisos.length - 8) + ' más.</li>' : '') + '</ul></div>'
    : '';
  DR.$('#excelVista').innerHTML = '<div class="check-lista" style="margin-top:12px">' +
    item(s.total > 0, 'Hoja «' + DR.esc(res.hoja) + '» de ' + DR.esc(nombreArchivo), s.total + ' ciclos · del ' + DR.esc(s.desde) + ' al ' + DR.esc(s.hasta)) +
    item(true, 'Fundos', fundos || '—') +
    item(s.difieren === 0, 'Tiempos de ciclo', s.coinciden + ' coinciden con los del Excel' + (s.difieren ? ' · ' + s.difieren + ' difieren' : '') + (s.sinTotal ? ' · ' + s.sinTotal + ' incompletos' : '')) +
    '</div>' + avisos +
    '<div class="acciones"><button type="button" class="btn verde grande" id="btnImportarExcel"' + (s.total ? '' : ' disabled') + '>Importar ' + s.total + ' ciclos</button></div>' +
    '<div id="excelResultado"></div>';
  DR.$('#btnImportarExcel').onclick = CONFIG.importarExcel;
  DR.entrarPaneles('#excelVista');
};

/** Envía en lotes de 100 filas. Reimportar el mismo Excel actualiza, no duplica. */
CONFIG.importarExcel = function () {
  var filas = CONFIG.excel.filas.map(IMPORTAR_EXCEL.paraEnviar), btn = this, i = 0;
  var total = { nuevos: 0, actualizados: 0, protegidos: 0, omitidos: 0 };
  btn.disabled = true;
  var siguiente = function () {
    if (i >= filas.length) return Promise.resolve();
    var lote = filas.slice(i, i + 100);
    i += lote.length;
    btn.textContent = 'Importando… ' + i + ' / ' + filas.length;
    return AT.rpc('rpc_importar_ciclos_excel', { p_filas: lote }).then(function (r) {
      Object.keys(total).forEach(function (k) { total[k] += (r && r[k]) || 0; });
      return siguiente();
    });
  };
  siguiente().then(function () {
    btn.textContent = 'Importación terminada';
    DR.$('#excelResultado').innerHTML = '<div class="aviso ok" style="margin-top:12px"><b>Listo.</b> ' +
      total.nuevos + ' nuevos · ' + total.actualizados + ' actualizados' +
      (total.protegidos ? ' · ' + total.protegidos + ' sin tocar (capturados en la app)' : '') +
      (total.omitidos ? ' · ' + total.omitidos + ' omitidos' : '') +
      '.<br>Ya se ven en Resumen; la Google Sheet se actualiza en la próxima sincronización.</div>';
    if (typeof CAPTURA !== 'undefined') CAPTURA.listas.fundo = [];
    DR.toast('Excel importado.');
  }).catch(function (e) {
    btn.disabled = false;
    btn.textContent = 'Reintentar importación';
    DR.toast('No se completó: ' + e.message, 'error');
  });
};

/* ============================================================ PAPELERA DE CICLOS */
CONFIG.cargarPapelera = function () {
  var cont = DR.$('#papeleraLista');
  if (!cont) return;
  sb.from('ciclos_papelera').select('id,codigo,ciclo,motivo,eliminado_en').order('eliminado_en', { ascending: false }).limit(50).then(function (r) {
    if (r.error) throw new Error(r.error.message);
    var filas = r.data || [];
    if (!filas.length) { cont.innerHTML = '<div class="vacio">La papelera está vacía.</div>'; return; }
    cont.innerHTML = filas.map(function (p) {
      var c = p.ciclo || {};
      var sub = [c.fundo, c.lote ? 'Lote ' + c.lote : '', c.fecha].filter(Boolean).map(DR.esc).join(' · ');
      return '<div class="papelera-item"><div class="u-cuerpo"><div class="u-nombre">' + DR.esc(p.codigo) + '</div>' +
        '<div class="u-det">' + sub + '</div><div class="u-det">' + DR.esc(p.motivo || '') + ' · ' + DR.hace(p.eliminado_en) + '</div></div>' +
        '<button type="button" class="btn sec chico" data-restaurar="' + p.id + '">Restaurar</button></div>';
    }).join('');
    DR.$$('[data-restaurar]', cont).forEach(function (b) {
      b.onclick = function () {
        var btn = this;
        btn.disabled = true;
        AT.rpc('rpc_restaurar_ciclo', { p_id: Number(btn.getAttribute('data-restaurar')) }).then(function (res) {
          DR.toast('Ciclo ' + res.codigo + ' restaurado.');
          CONFIG.cargarPapelera();
        }).catch(function (e) { btn.disabled = false; DR.toast(e.message, 'error'); });
      };
    });
  }).catch(function (e) { cont.innerHTML = '<div class="aviso alerta">' + DR.esc(e.message) + '</div>'; });
};

/* ============================================================ AJUSTES */
/* ============================================================ ACCESOS (horario de uso por módulo, 0050) */
/** parametros.HORARIOS_ACCESO = { 'campo.arandano': { desde: '07:00', hasta: '18:00', excepciones: [perfiles.id] } } — vale para todos menos administradores y excepciones (0059). */
CONFIG.horariosGuardados = function () {
  try { var h = JSON.parse(CONFIG.parametros.HORARIOS_ACCESO || '{}'); return h && typeof h === 'object' ? h : {}; } catch (e) { return {}; }
};
CONFIG.tabAccesos = function (c) {
  var horarios = CONFIG.horariosGuardados();
  var modulos = [];
  AT.ACCESOS.forEach(function (g) { g.modulos.forEach(function (m) { if (!m.sinHorario) modulos.push({ g: g, m: m }); }); });
  /** Quienes pueden ser excepción en el módulo: activos con acceso a él; los ya elegidos no se pierden al guardar. */
  var candidatos = function (m, elegidos) {
    return CONFIG.usuarios.filter(function (u) {
      return u.rol !== 'admin' && (elegidos.indexOf(u.id) >= 0 || (u.activo && AT.tieneAcceso(m.id, u)));
    }).sort(function (a, b) { return String(a.nombre || a.usuario).localeCompare(String(b.nombre || b.usuario), 'es'); });
  };
  c.innerHTML = UI.panel('Horario de uso de la app',
    'Define en qué horas el personal puede entrar a cada módulo (hora de Perú). Fuera de ese horario el módulo aparece cerrado en la portada. Si alguien estaba registrando cuando termina el horario, tiene 30 minutos para guardar. Los administradores y las excepciones de cada módulo no tienen límite.',
    '<div class="accesos" id="cfgHorarios">' + AT.ACCESOS.map(function (g) {
      var ms = modulos.filter(function (x) { return x.g === g; });
      if (!ms.length) return '';
      return '<div class="acc-grupo"><div class="acc-grupo-cab"><b>' + DR.esc(g.t) + '</b></div>' + ms.map(function (x) {
        var m = x.m, h = horarios[m.id] || null, sug = m.horario || ['07:00', '18:00'];
        var elegidos = (h && h.excepciones) || [], lista = candidatos(m, elegidos);
        return '<div class="acc-mod"><span>' + DR.esc(m.t) + '</span><div class="acc-horario" data-hor-mod="' + m.id + '">' +
          '<button type="button" class="opcion" data-hor-toggle data-on="' + (h ? '1' : '') + '"></button>' +
          '<span class="acc-horas"><input type="time" data-hor="desde" aria-label="Desde" value="' + DR.esc(h ? h.desde : sug[0]) + '"> a ' +
          '<input type="time" data-hor="hasta" aria-label="Hasta" value="' + DR.esc(h ? h.hasta : sug[1]) + '">' +
          '<button type="button" class="opcion" data-exc-toggle aria-expanded="false"></button></span>' +
          '<div class="acc-exc oculto" data-exc-lista>' +
            '<div class="ayuda-campo">Estas personas entran a este módulo todo el día:</div>' +
            (lista.length > 8 ? '<input type="search" data-exc-buscar placeholder="Buscar usuario…" aria-label="Buscar usuario">' : '') +
            (lista.length ? '<div class="opciones">' + lista.map(function (u) {
              return '<button type="button" class="opcion' + (elegidos.indexOf(u.id) >= 0 ? ' activa' : '') + '" data-exc="' + u.id + '">' + DR.esc(u.nombre || u.usuario) + '</button>';
            }).join('') + '</div>' : '<div class="ayuda-campo">Ningún usuario tiene acceso a este módulo.</div>') +
          '</div></div></div>';
      }).join('') + '</div>';
    }).join('') + '</div>' +
    '<div class="ayuda-campo" style="margin-top:12px">«Todo el día» = sin límite. Si la hora de inicio es mayor que la de fin, el horario cruza la medianoche. En «Excepciones» aparecen los usuarios con acceso a ese módulo. Quién ve cada módulo se sigue eligiendo en Usuarios › Accesos.</div>' +
    '<div class="acciones"><button type="button" class="btn" id="btnGuardarHorarios">Guardar horarios</button></div>');
  var cont = DR.$('#cfgHorarios');
  var pintar = function () {
    DR.$$('[data-hor-mod]', cont).forEach(function (fila) {
      var b = DR.$('[data-hor-toggle]', fila), on = !!b.getAttribute('data-on');
      b.textContent = on ? '⏰ Con horario' : 'Todo el día';
      b.classList.toggle('activa', on);
      DR.$('.acc-horas', fila).classList.toggle('oculto', !on);
      var t = DR.$('[data-exc-toggle]', fila), lista = DR.$('[data-exc-lista]', fila);
      var abierta = on && t.getAttribute('aria-expanded') === 'true', n = DR.$$('[data-exc].activa', fila).length;
      t.textContent = 'Excepciones' + (n ? ' (' + n + ')' : '') + (abierta ? ' ▴' : ' ▾');
      t.classList.toggle('activa', n > 0);
      lista.classList.toggle('oculto', !abierta);
    });
  };
  cont.onclick = function (ev) {
    var b = ev.target.closest('[data-hor-toggle]'), t = ev.target.closest('[data-exc-toggle]'), u = ev.target.closest('[data-exc]');
    if (!b && !t && !u) return;
    if (b) b.setAttribute('data-on', b.getAttribute('data-on') ? '' : '1');
    if (t) t.setAttribute('aria-expanded', t.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
    if (u) u.classList.toggle('activa');
    pintar();
  };
  cont.oninput = function (ev) {
    if (!ev.target.matches('[data-exc-buscar]')) return;
    var q = ev.target.value.trim().toLowerCase();
    DR.$$('[data-exc]', ev.target.parentNode).forEach(function (o) { o.classList.toggle('oculto', o.textContent.toLowerCase().indexOf(q) < 0); });
  };
  pintar();
  DR.$('#btnGuardarHorarios').onclick = function () {
    var r = {}, error = '';
    DR.$$('[data-hor-mod]', cont).forEach(function (fila) {
      if (!DR.$('[data-hor-toggle]', fila).getAttribute('data-on')) return;
      var desde = DR.$('[data-hor="desde"]', fila).value, hasta = DR.$('[data-hor="hasta"]', fila).value;
      if (!desde || !hasta || desde === hasta) { error = 'Revisa las horas: inicio y fin deben ser distintos.'; return; }
      var h = { desde: desde, hasta: hasta };
      var excepciones = DR.$$('[data-exc].activa', fila).map(function (o) { return o.getAttribute('data-exc'); });
      if (excepciones.length) h.excepciones = excepciones;
      r[fila.getAttribute('data-hor-mod')] = h;
    });
    if (error) { DR.toast(error, 'error'); return; }
    var btn = this; btn.disabled = true;
    CONFIG.guardarParametro('HORARIOS_ACCESO', JSON.stringify(r)).then(function () {
      DR.toast(Object.keys(r).length ? 'Horarios guardados.' : 'Sin horarios: todos los módulos abren todo el día.');
      return CONFIG.refrescar();
    }).catch(function (e) { DR.toast(e.message, 'error'); btn.disabled = false; });
  };
};

CONFIG.tabAjustes = function (c) {
  c.innerHTML = UI.panel('Umbral de calidad de datos', 'Los ciclos que superen estos minutos se excluyen de los promedios (se asume un error de digitación). Se siguen mostrando tachados en el detalle.',
    '<div class="form"><div class="campo"><label for="inpUmbral">Umbral (minutos)</label><input id="inpUmbral" type="number" inputmode="numeric" min="1" value="' + DR.esc(CONFIG.parametros.UMBRAL_TIEMPO_CICLO_MIN || 480) + '"></div></div>' +
    '<div class="acciones"><button type="button" class="btn" id="btnGuardarUmbral">Guardar</button></div>') +
    UI.panel('Meta de tiempo de ciclo', 'Línea punteada del gráfico «Tiempo de ciclo total por fundo» y referencia del resumen en Captura. Solo se muestra: no excluye datos.',
    '<div class="form"><div class="campo"><label for="inpMeta">Meta (minutos)</label><input id="inpMeta" type="number" inputmode="numeric" min="1" value="' + DR.esc(CONFIG.parametros.META_TIEMPO_CICLO_MIN || 120) + '"></div></div>' +
    '<div class="acciones"><button type="button" class="btn" id="btnGuardarMeta">Guardar</button></div>') +
    UI.panel('Importar histórico desde Excel', 'Carga o actualiza los ciclos del archivo «5.1. TIEMPO DE CICLO ACTUALIZADO.xlsx» (hoja BD). Puedes repetirlo cada vez que el Excel tenga filas nuevas: no duplica y nunca modifica ciclos capturados en la app.',
      '<label class="zona-carga" id="zonaExcel"><input type="file" accept=".xlsx,.xls" id="inpExcel">' + DR.ICONOS.subir +
      '<b>Elegir archivo Excel</b><span>Se revisa en este dispositivo y te muestra un resumen antes de importar.</span></label><div id="excelVista"></div>') +
    UI.panel('Papelera de ciclos', 'Los ciclos eliminados quedan aquí y se pueden restaurar. Si alguien borra ciclos directamente en Supabase, también llegan aquí.',
      '<div id="papeleraLista"><div class="vacio">Cargando…</div></div>');
  DR.$('#inpExcel').onchange = CONFIG.leerExcel;
  CONFIG.cargarPapelera();
  DR.$('#btnGuardarUmbral').onclick = function () {
    var v = Number(DR.$('#inpUmbral').value);
    if (!v || v < 1) { DR.toast('Escribe un número de minutos válido.', 'error'); return; }
    var btn = this; btn.disabled = true;
    CONFIG.guardarParametro('UMBRAL_TIEMPO_CICLO_MIN', Math.round(v)).then(function () {
      DR.toast('Umbral actualizado.');
      return CONFIG.refrescar();
    }).catch(function (e) { DR.toast(e.message, 'error'); btn.disabled = false; });
  };
  DR.$('#btnGuardarMeta').onclick = function () {
    var v = Number(DR.$('#inpMeta').value);
    if (!v || v < 1) { DR.toast('Escribe un número de minutos válido.', 'error'); return; }
    var btn = this; btn.disabled = true;
    CONFIG.guardarParametro('META_TIEMPO_CICLO_MIN', Math.round(v)).then(function () {
      DR.toast('Meta actualizada.');
      return CONFIG.refrescar();
    }).catch(function (e) { DR.toast(e.message, 'error'); btn.disabled = false; });
  };
};
