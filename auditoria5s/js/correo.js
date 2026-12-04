/* ============================================================================
 * correo.js — CORREO DE RESULTADOS DE UNA AUDITORÍA 5S (plantilla lista para Outlook)
 *   Desde Resultados → detalle de una auditoría → «Correo de resultados».
 *   · A quién: tabla s5_jefes_area (0077), editable en Catálogo → «Jefes por área».
 *     Se usa la regla más específica (planta > cultivo > general) y se suman los jefes de
 *     una zona concreta si esa zona está en la auditoría. «Agregar otro» ofrece además a los
 *     evaluadores de Cliente interno (fn_s5_jefes_area, 0076).
 *   · Asunto, saludo, texto, resumen por S, imagen con radar y KPIs, y el nombre del PDF
 *     del informe para adjuntarlo (el PDF se descarga con el mismo botón de siempre).
 *   · «Copiar correo» deja el cuerpo con formato e imagen para pegarlo en Outlook.
 * ==========================================================================*/
var CORREO = {
  ORDINAL: ['Primera', 'Segunda', 'Tercera', 'Cuarta', 'Quinta', 'Sexta', 'Séptima', 'Octava', 'Novena', 'Décima'],
  reglas: null,
  jefes: null
};

CORREO.norm = function (t) {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
};
/** Planta sin el prefijo «Planta» para comparar («Casa Chica» = «Planta Casa Chica»). */
CORREO.normPlanta = function (t) { return CORREO.norm(t).replace(/^planta\s+/, ''); };

/** Reglas de s5_jefes_area + evaluadores de Cliente interno (para «Agregar otro»). */
CORREO.cargarJefes = function (forzar) {
  if (CORREO.reglas && CORREO.jefes && !forzar) return Promise.resolve();
  return Promise.all([
    sb.from('s5_jefes_area').select('*').order('id'),
    AT.rpc('fn_s5_jefes_area', {}).catch(function () { return []; })
  ]).then(function (r) {
    if (r[0].error) throw new Error(r[0].error.message);
    CORREO.reglas = r[0].data || [];
    CORREO.jefes = r[1] || [];
  });
};

/** Jefes para una auditoría: [{ nombre, detalle }]. */
CORREO.jefesDe = function (g, planta) {
  var zonas = g.zonas.map(function (z) { return z.zona_id; });
  var aplica = (CORREO.reglas || []).filter(function (r) {
    if (r.area_id !== g.area_id) return false;
    if (r.cultivo_id && r.cultivo_id !== g.cultivo_id) return false;
    if (r.planta && CORREO.normPlanta(r.planta) !== CORREO.normPlanta(planta)) return false;
    if (r.zona_id && zonas.indexOf(r.zona_id) < 0) return false;
    return true;
  });
  var nivel = function (r) { return (r.planta ? 2 : 0) + (r.cultivo_id ? 1 : 0); };
  var generales = aplica.filter(function (r) { return !r.zona_id; });
  var max = Math.max.apply(null, [-1].concat(generales.map(nivel)));
  var elegidas = generales.filter(function (r) { return nivel(r) === max; }).concat(aplica.filter(function (r) { return r.zona_id; }));
  var vistos = {}, lista = [];
  elegidas.forEach(function (r) {
    if (vistos[r.nombre]) return;
    vistos[r.nombre] = true;
    var z = r.zona_id ? S5.zona(r.zona_id) : null;
    lista.push({ nombre: r.nombre, detalle: z ? 'Zona ' + S5.nombreZona(z) : [r.planta, (S5.cultivo(r.cultivo_id) || {}).nombre].filter(Boolean).join(' · ') || 'Toda el área' });
  });
  return lista;
};

CORREO.saludo = function () {
  var h = new Date().getHours();
  return h < 12 ? 'Buenos días' : (h < 19 ? 'Buenas tardes' : 'Buenas noches');
};
CORREO.ordinal = function (n) { return CORREO.ORDINAL[n - 1] || ('N° ' + n); };
CORREO.esc = function (t) { return String(t === null || t === undefined ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };

/* ------------------------------------------------------------ hoja */
/** g: grupo de RESUL.agrupar() (una auditoría). */
CORREO.abrir = function (g) {
  var cul = S5.cultivoActual();
  UI.abrirHoja('<div class="asa"></div><div class="vacio">Armando el correo…</div>');
  Promise.all([
    CORREO.cargarJefes(),
    sb.from('s5_observaciones').select('estado').eq('auditoria_id', g.id),
    INF.svgAPng(INF.radarSvg([{ nombre: g.area, color: '#0097CE', valores: g.porS, total: g.pct }], { claro: true, ancho: 520, alto: 440 }), 520, 440, 2)
  ]).then(function (r) {
    var obs = r[1].error ? [] : (r[1].data || []);
    var datos = {
      g: g, cul: cul, planta: (g.zonas[0] || {}).planta || '', radar: r[2],
      obs: obs.length,
      abiertas: obs.filter(function (o) { return S5.ABIERTOS.indexOf(o.estado) > -1; }).length,
      cerradas: obs.filter(function (o) { return o.estado === 'Cerrado'; }).length
    };
    datos.propios = CORREO.jefesDe(g, datos.planta);
    datos.sugeridos = datos.propios.map(function (j) { return j.nombre; });
    datos.todos = CORREO.jefes.slice();
    return CORREO.imagenResumen(datos).then(function (png) { datos.imagen = png; return datos; });
  }).then(CORREO.pintar).catch(function (e) { UI.cerrarHoja(); DR.toast('No se armó el correo: ' + e.message, 'error'); });
};

CORREO.nombrePdf = function (d) {
  return INF.nombreArchivo(['Informe 5S', d.cul ? d.cul.nombre : '', d.g.area, S5.fecha(d.g.fecha).replace(/\//g, '-')], 'pdf');
};
CORREO.asunto = function (d) {
  return 'Resultados - ' + CORREO.ordinal(d.g.numero_auditoria) + ' Auditoría 5S · ' + d.g.area + (d.planta ? ' (' + d.planta + ')' : '');
};
CORREO.destinatario = function (nombres) {
  return nombres.length ? nombres.map(function (n) { return 'Ing. ' + n; }).join(' / ') : 'Ing. ____________';
};

CORREO.pintar = function (d) {
  var st = CORREO.st = { d: d, elegidos: d.sugeridos.slice() };
  var otros = d.todos.filter(function (j) { return d.sugeridos.indexOf(j.nombre) < 0; });
  var areasOtros = [];
  otros.forEach(function (j) { if (areasOtros.indexOf(j.area) < 0) areasOtros.push(j.area); });

  UI.abrirHoja('<div class="asa"></div>' +
    '<div class="res-estado" style="color:#7CC4E8">' + DR.ICONOS.subir + '<span>Correo de resultados</span></div>' +
    '<div class="res-nombre">' + DR.esc(d.g.area + ' · Auditoría N° ' + d.g.numero_auditoria) + '</div>' +
    '<div class="res-dni" style="letter-spacing:.02em">' + DR.esc([d.cul ? d.cul.nombre : '', d.planta, S5.fecha(d.g.fecha), 'semana ' + d.g.semana].filter(Boolean).join(' · ')) + '</div>' +
    '<div class="sep-titulo">Para (jefes del área · Catálogo → Jefes por área)</div>' +
    '<div class="correo-jefes" id="corJefes">' +
      (d.propios.length ? d.propios.map(function (j) {
        return '<label class="correo-jefe"><input type="checkbox" value="' + DR.esc(j.nombre) + '" checked><span>' + DR.esc(j.nombre) + '</span><small>' + DR.esc(j.detalle) + '</small></label>';
      }).join('') : '<div class="aviso alerta">No hay jefe registrado para «' + DR.esc(d.g.area) + '»' + (d.planta ? ' en ' + DR.esc(d.planta) : '') + '. Agrégalo en Catálogo → Jefes por área, elige uno abajo o escribe el nombre en el saludo.</div>') +
    '</div>' +
    (otros.length ? '<div class="form" style="margin-top:8px"><div class="campo ancho"><label for="corOtro">Agregar otro jefe</label><select id="corOtro"><option value="">—</option>' +
      areasOtros.map(function (a) {
        return '<optgroup label="' + DR.esc(a) + '">' + otros.filter(function (j) { return j.area === a; }).map(function (j) { return '<option value="' + DR.esc(j.nombre) + '">' + DR.esc(j.nombre) + '</option>'; }).join('') + '</optgroup>';
      }).join('') + '</select></div></div>' : '') +
    '<div class="form" style="margin-top:10px">' +
      '<div class="campo ancho"><label for="corSaludo">Saludo</label><input id="corSaludo" type="text"></div>' +
      '<div class="campo ancho"><label for="corAsunto">Asunto</label><input id="corAsunto" type="text" value="' + DR.esc(CORREO.asunto(d)) + '"></div>' +
    '</div>' +
    '<div class="sep-titulo">Vista previa (puedes editar el texto)</div>' +
    '<div class="correo-prev" id="corPrev" contenteditable="true"></div>' +
    '<div class="aviso" style="margin-top:10px">1) <b>Descargar PDF</b> · 2) <b>Copiar correo</b> y pégalo en Outlook (Ctrl+V) · 3) adjunta el PDF y escribe los correos de los jefes.</div>' +
    '<div class="acciones correo-acciones">' +
      '<button type="button" class="btn verde" id="corPdf">' + DR.ICONOS.subir + '<span>Descargar PDF</span></button>' +
      '<button type="button" class="btn azul" id="corCopiar">Copiar correo</button>' +
      '<button type="button" class="btn sec" id="corImg">Copiar imagen</button>' +
      '<button type="button" class="btn sec" id="corAsuntoCp">Copiar asunto</button>' +
    '</div>' +
    '<button type="button" class="res-cerrar-sec" id="corCerrar">Cerrar</button>');

  var saludo = DR.$('#corSaludo');
  var refrescar = function (tocarSaludo) {
    if (tocarSaludo) saludo.value = CORREO.saludo() + ' ' + CORREO.destinatario(st.elegidos) + ',';
    DR.$('#corPrev').innerHTML = CORREO.cuerpoHtml(d, saludo.value);
  };
  refrescar(true);
  saludo.oninput = function () { refrescar(false); };
  DR.$('#corJefes').onchange = function () {
    st.elegidos = DR.$$('#corJefes input:checked').map(function (i) { return i.value; });
    refrescar(true);
  };
  if (DR.$('#corOtro')) DR.$('#corOtro').onchange = function () {
    var n = this.value;
    this.value = '';
    if (!n || DR.$('#corJefes input[value="' + n.replace(/"/g, '\\"') + '"]')) return;
    var av = DR.$('#corJefes .aviso');
    if (av) av.remove();
    var j = d.todos.filter(function (x) { return x.nombre === n; })[0] || {};
    DR.$('#corJefes').insertAdjacentHTML('beforeend', '<label class="correo-jefe"><input type="checkbox" value="' + DR.esc(n) + '" checked><span>' + DR.esc(n) + '</span><small>' + DR.esc(j.area || '') + '</small></label>');
    st.elegidos.push(n);
    refrescar(true);
  };
  DR.$('#corCerrar').onclick = UI.cerrarHoja;
  DR.$('#corAsuntoCp').onclick = function () {
    UI.copiar(DR.$('#corAsunto').value).then(function () { DR.toast('Asunto copiado.'); });
  };
  DR.$('#corCopiar').onclick = function () {
    var prev = DR.$('#corPrev');
    var html = '<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#1F1F1F">' + prev.innerHTML + '</div>';
    UI.copiarHtml(html, prev.innerText).then(function () { DR.toast('Correo copiado: pégalo en Outlook con Ctrl+V.'); })
      .catch(function (e) { DR.toast('No se pudo copiar: ' + e.message, 'error'); });
  };
  DR.$('#corImg').onclick = function () {
    CORREO.copiarImagen(d.imagen).then(function () { DR.toast('Imagen copiada.'); })
      .catch(function () { INF.descargar(CORREO.blobDe(d.imagen), INF.nombreArchivo(['Resultados 5S', d.g.area, S5.fecha(d.g.fecha).replace(/\//g, '-')], 'png')); DR.toast('Tu navegador no copia imágenes: se descargó el PNG.'); });
  };
  DR.$('#corPdf').onclick = function () {
    RESUL.informe = { area: String(d.g.area_id), fechas: [d.g.fecha] };
    RESUL.generarPdf.call(this);
  };
};

/* ------------------------------------------------------------ cuerpo del correo (HTML con estilos en línea, compatible con Outlook) */
CORREO.cuerpoHtml = function (d, saludo) {
  var g = d.g, e = CORREO.esc, m = S5.madurez(g.pct), colM = INF.MADUREZ[m] || '#6B5D51';
  var p = function (t, extra) { return '<p style="margin:0 0 10px;' + (extra || '') + '">' + t + '</p>'; };
  var celda = 'padding:5px 10px;border:1px solid #D9D2CA;font-size:10.5pt;';
  var filas = [1, 2, 3, 4, 5].map(function (s) {
    var v = g.porS[s], ms = S5.madurez(v);
    return '<tr><td style="' + celda + '"><b style="color:' + S5.COLORES[s] + '">' + s + 'S</b> · ' + S5.NOMBRES[s] + '</td>' +
      '<td style="' + celda + 'text-align:center"><b>' + S5.pct(v) + '</b></td>' +
      '<td style="' + celda + 'text-align:center;color:#FFFFFF;background:' + (INF.MADUREZ[ms] || '#A89A8C') + ';font-weight:bold;font-size:9pt">' + (ms || '—') + '</td></tr>';
  }).join('');
  return p(e(saludo)) +
    p('La semana ' + e(g.semana) + ' se realizó la ' + CORREO.ordinal(g.numero_auditoria).toLowerCase() + ' auditoría 5S de <b>' + e(g.area) + '</b>' +
      (d.planta ? ' en ' + e(d.planta) : '') + ' (' + S5.fecha(g.fecha) + '). Se adjuntan los resultados de su área para su revisión.') +
    p('Los resultados que se muestran indican el porcentaje obtenido por S, además del nivel de madurez de la zona de producción. ' +
      'Cabe resaltar que se evaluaron las 5 S: Seleccionar, Ordenar, Limpiar, Estandarizar y Disciplina.') +
    p('<b>Puntaje del área: <span style="color:' + colM + '">' + S5.pct(g.pct) + '</span></b> · nivel de madurez <b style="color:' + colM + '">' + (m || '—') + '</b> · ' +
      g.completas + ' de ' + g.totalZonas + ' zonas evaluadas · ' + d.obs + ' observaciones (' + d.abiertas + ' abiertas' + (d.cerradas ? ', ' + d.cerradas + ' cerradas' : '') + ').') +
    '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 12px;font-family:Calibri,Arial,sans-serif">' +
      '<tr><th style="' + celda + 'background:#5D4835;color:#FFFFFF;text-align:left">S</th><th style="' + celda + 'background:#5D4835;color:#FFFFFF">Puntaje</th><th style="' + celda + 'background:#5D4835;color:#FFFFFF">Madurez</th></tr>' +
      filas +
      '<tr><td style="' + celda + 'background:#F7F2EC"><b>Total del área</b></td><td style="' + celda + 'background:#F7F2EC;text-align:center"><b>' + S5.pct(g.pct) + '</b></td>' +
      '<td style="' + celda + 'text-align:center;color:#FFFFFF;background:' + colM + ';font-weight:bold;font-size:9pt">' + (m || '—') + '</td></tr>' +
    '</table>' +
    p('<b>Comparto el INFORME DE AUDITORÍA DE 5S:</b><br>📄 <u style="color:#0563C1">' + e(CORREO.nombrePdf(d)) + '</u> (adjunto)') +
    '<p style="margin:0 0 12px"><img src="' + d.imagen + '" width="640" alt="Resultados 5S ' + e(g.area) + '" style="width:640px;max-width:100%;border:1px solid #E3DCD5;border-radius:6px"></p>' +
    p('Escala de madurez: EXCELENTE 90% a 100% · BIEN 77% a 89% · REGULAR 65% a 76% · CRÍTICO menos de 65%.', 'font-size:9pt;color:#7A6D62') +
    p('Quedo atento a sus comentarios.') +
    p('Saludos cordiales,<br><b>' + e((AT.perfil && AT.perfil.nombre) || '') + '</b><br>Ingeniería de Procesos · Don Ricardo');
};

/* ------------------------------------------------------------ imagen resumen (PNG, fondo blanco) */
CORREO.imagenResumen = function (d) {
  return new Promise(function (resolve, reject) {
    var radar = new Image();
    radar.onload = function () {
      var W = 1200, H = 640, c = document.createElement('canvas'), x = c.getContext('2d'), g = d.g;
      c.width = W; c.height = H;
      x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, W, H);
      ['#0097CE', '#EF7C3B', '#76B729'].forEach(function (col, i) { x.fillStyle = col; x.fillRect(i * W / 3, 0, W / 3, 8); });
      var txt = function (t, px, py, tam, col, peso, al) {
        x.font = (peso || 'normal') + ' ' + tam + 'px Helvetica, Arial, sans-serif';
        x.fillStyle = col; x.textAlign = al || 'left'; x.fillText(t, px, py);
      };
      txt('AUDITORÍA 5S · ' + [d.cul ? d.cul.nombre.toUpperCase() : '', g.codigo, S5.fecha(g.fecha), 'SEMANA ' + g.semana].filter(Boolean).join(' · '), 40, 50, 17, '#EF7C3B', 'bold');
      txt(g.area + ' · Auditoría N° ' + g.numero_auditoria, 40, 90, 32, '#2B2119', 'bold');
      txt([d.planta, g.tipo, g.campana].filter(Boolean).join(' · '), 40, 120, 17, '#7A6D62');
      txt('INGENIERÍA DE PROCESOS · DON RICARDO', W - 40, 50, 15, '#5D4835', 'bold', 'right');

      // KPIs
      var m = S5.madurez(g.pct), colM = INF.MADUREZ[m] || '#6B5D51';
      var kpis = [
        ['PUNTAJE DEL ÁREA', S5.pct(g.pct), m || 'Sin puntajes', colM],
        ['ZONAS EVALUADAS', g.completas + ' de ' + g.totalZonas, 'completas', '#76B729'],
        ['OBSERVACIONES', String(d.obs), d.abiertas + ' abiertas' + (d.cerradas ? ' · ' + d.cerradas + ' cerradas' : ''), '#EF7C3B']
      ];
      kpis.forEach(function (k, i) {
        var kx = 40 + i * 190, ky = 150, kw = 178, kh = 112;
        x.fillStyle = '#F7F2EC'; x.fillRect(kx, ky, kw, kh);
        x.fillStyle = k[3]; x.fillRect(kx, ky, 6, kh);
        txt(k[0], kx + 18, ky + 28, 13, '#7A6D62', 'bold');
        txt(k[1], kx + 18, ky + 70, 34, '#2B2119', 'bold');
        txt(k[2], kx + 18, ky + 96, 14, i === 0 ? k[3] : '#7A6D62', 'bold');
      });

      // Barras por S
      txt('Puntaje por S', 40, 305, 19, '#5D4835', 'bold');
      [1, 2, 3, 4, 5].forEach(function (s, i) {
        var by = 330 + i * 56, v = g.porS[s], bw = 330;
        txt(s + 'S', 40, by + 22, 20, S5.COLORES[s], 'bold');
        txt(S5.NOMBRES[s], 78, by + 22, 16, '#2B2119');
        x.fillStyle = '#EDE7E0'; x.fillRect(200, by + 6, bw, 22);
        x.fillStyle = S5.COLORES[s]; x.fillRect(200, by + 6, Math.max(0, Math.min(1, Number(v) || 0)) * bw, 22);
        txt(S5.pct(v), 200 + bw + 10, by + 24, 17, '#2B2119', 'bold');
      });

      // Radar
      x.drawImage(radar, 640, 120, 520, 440);
      txt('Escala: EXCELENTE ≥ 90% · BIEN ≥ 77% · REGULAR ≥ 65% · CRÍTICO < 65%', W - 40, H - 22, 13, '#7A6D62', 'normal', 'right');
      resolve(c.toDataURL('image/png'));
    };
    radar.onerror = function () { reject(new Error('No se pudo dibujar el resumen.')); };
    radar.src = d.radar;
  });
};

CORREO.blobDe = function (dataUrl) {
  var b = atob(dataUrl.split(',')[1]), u = new Uint8Array(b.length);
  for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return new Blob([u], { type: 'image/png' });
};
CORREO.copiarImagen = function (dataUrl) {
  if (!(navigator.clipboard && window.ClipboardItem && window.isSecureContext)) return Promise.reject(new Error('sin portapapeles'));
  return navigator.clipboard.write([new ClipboardItem({ 'image/png': CORREO.blobDe(dataUrl) })]);
};
