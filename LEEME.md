# Integra · Don Ricardo — Tiempos de Ciclo + Reubicación de Personal

Sitio único en **Azure Static Web Apps** (HTML/CSS/JS plano, sin build, anime.js UMD;
se publica solo con cada push a `main` mediante GitHub Actions,
`.github/workflows/azure-static-web-apps-*.yml`)
respaldado por **Supabase** (Postgres + Auth + Edge Functions + Vault + pg_cron).

## Estado actual

- **Proyecto Supabase** `agritracer-don-ricardo` (ref `ptsvriudoilsyofgccsb`) con
  migraciones `supabase/migrations/0001..0053` aplicadas (0012: Auditoría 5S,
  0013: Auditoría 5S por cultivo, 0014: observaciones 5S por área,
  0015: Revisión del plan de mantenimiento, 0016: Satisfacción del cliente
  interno y cultivo en los tiempos de ciclo, 0017: acceso por correo —retirado
  en la app, se volvió a usuario y contraseña—, 0018: fundos por usuario,
  0019: evolución semanal y plantas/áreas por evaluador en Cliente interno,
  0020-0023: áreas propias de Cliente interno, 0024: accesos por usuario,
  0025: cada usuario ve sus encuestas —reemplazada por 0026—, 0026: Cliente interno
  por área evaluada, cultivo «-» en 5S, hasta 6 fotos y Excel de avance;
  0046: Estudio de cosechador TOP; 0047: cosechadores por Excel, material y lotes en cosecha; 0048: encuesta de factores de rendimiento y borrado de evaluaciones; 0049: horario de acceso por módulo; 0050: el horario se define en Config › Accesos; 0051: Estudio TOP, checklist ergonómico solo con los problemas detectados; 0052: Estudio TOP, jornada fija, etapas secuenciales con tiempo muerto, etapas nuevas con sustento y rondas; 0053: Tiempo de ciclo Uva unificado APK + Integra + Planta).
- **Edge Functions desplegadas** (código en `supabase/functions/`):
  - `admin-usuarios` — crear usuarios, restablecer contraseñas, cambiar rol, desactivar.
  - `sync-sheets` — espejo de auditoría hacia Google Sheets.
- **Sincronización automática**: `pg_cron` revisa cada 5 min y dispara
  `sync-sheets` cuando pasaron los minutos configurados (60 por defecto).
- **Google Sheet destino configurada**: «ADR_ Proyecto AGRITRACER», compartida
  como Editor con la cuenta de servicio (verificado).
- **Vercel no necesita variables de entorno**: las funciones de administración
  viven en Supabase.

## Nombre y dirección web

- La app se llama **Integra** (antes AgriTracer). Se renombró solo lo visible: títulos,
  portada, manifiesto, informes y mensajes. Quedan con el nombre anterior, a propósito,
  los identificadores técnicos: el dominio interno de las cuentas `@agritracer.interno`
  (cambiarlo rompería todos los ingresos), las claves de guardado del celular
  (`agritracer.*`, conservan borradores), el proyecto Supabase y el cron.
- Todos los enlaces internos son relativos, así que cambiar la dirección en Vercel
  (Settings → Domains) no rompe nada. El ingreso con usuario y contraseña no depende de
  la URL; conviene igual actualizar *Site URL* en Supabase → Authentication → URL
  Configuration. Quien tenga la app «instalada» en el celular debe volver a agregarla
  desde la nueva dirección.

## Áreas de Cliente interno (Config → Áreas, migración 0022)

- **Catálogo propio** `sci_areas`, solo para Satisfacción del cliente interno. Auditoría 5S
  sigue con `s5_areas`, sin cambios. Permite separar lo que en 5S es una sola área
  (Producción → Producción Cítricos, Producción Arándano, Producción Uva Limpieza).
  Se creó con los mismos id y nombres que ya tenía el módulo, así que las encuestas y
  permisos anteriores siguen igual.
- Agregar y desactivar: `rpc_sci_guardar_area`. Renombrar (también cambia lo ya registrado):
  se editan todos los nombres y se guardan juntos con «Guardar cambios»
  (`rpc_sci_guardar_areas`, migración 0023): una sola transacción, o se guardan todos o
  ninguno, y admite intercambiar nombres entre dos áreas. Si falla, lo escrito sigue en
  pantalla y se marca la fila con el problema.
- El nombre anterior queda en `sci_areas.alias` para el importador de Excel. Otra área puede
  tomar ese nombre anterior: el nombre pasa a ella y se quita del historial de la primera.
- **Su área** por usuario (`perfiles.sci_area`, en Cliente interno → Evaluadores): queda
  fija como área evaluadora de sus encuestas (lo exige `trg_sci_permisos`).
- **Encuesta**: campaña por defecto «<Cultivo> <año actual>» (ej. Arándano 2026), evaluador
  = nombre del usuario, planta/áreas según Evaluadores, sub-área solo si el dato ya la
  trae. Las tres sugerencias son obligatorias y cada ítem en «En desacuerdo» o
  «Totalmente en desacuerdo» exige su mejora (`sci_encuestas.mejoras_items`; también se
  agrega como línea en «Aspectos a mejorar»). Lo valida `rpc_sci_guardar_encuesta`.

## Portada por grupos

Mismo orden del organigrama de Ingeniería de Procesos (lista `GRUPOS` en `index.html`):

- **Ingeniería · Campo**: **Toma de tiempos campo** abre `#campo` con un acceso por
  cultivo: **Arándano** (los tiempos de ciclo de siempre, `ciclos/`) y **Uva**
  (`campo/uva/`, en definición). `ciclos_cosecha.cultivo` (0016) separa los cultivos;
  todo lo registrado hasta hoy es Arándano (valor por defecto y trigger).
- **Ingeniería · Planta**: Reubicación de personal.
- **Gestión de Procesos**: Auditoría 5S, Revisión plan de mantenimiento y
  Satisfacción del cliente interno.
- **Usuarios y configuración**: apartado propio, solo administradores.
- Mover una tarjeta de grupo = cortar su línea `{ href: … }` y pegarla en la lista
  `modulos` del grupo destino (no hay pantalla para esto). `#campo`, `#planta` y
  `#gestion` en la dirección abren o desplazan a ese grupo.
- El ícono de cultivo vive en `DR.iconoCultivo` (`js/nucleo.js`); 5S lo reutiliza.

### Pendiente (lo hace un admin desde la app, una sola vez)

1. **Contraseña del admin**: `admin` / `DonRicardo2026` sigue siendo temporal.
   Al entrar, la app pide crear una propia (esa pantalla antes quedaba invisible
   por un error, ya corregido).
2. **Clave de Google**: `Config → Sheets → Subir clave JSON` (archivo de la
   carpeta `JSON/`). Queda cifrada en Supabase Vault. Apenas se sube, la hoja se
   llena sola.
3. **Datos históricos del Excel**: `Config → Ajustes → Importar histórico desde
   Excel` → elegir `5.1. TIEMPO DE CICLO ACTUALIZADO.xlsx` → **Importar 234 ciclos**.

## Cómo crear usuarios

1. Entra con una cuenta **admin** → tarjeta **Usuarios y configuración**.
2. Escribe el **nombre completo**; el usuario se sugiere solo (ej. `juan.perez`).
3. Elige qué podrá hacer: **Captura en campo**, **Solo consulta** o **Administrador**.
4. **Crear usuario** → aparece su usuario y una contraseña temporal con botones
   **Copiar** y **Enviar por WhatsApp**. No se vuelve a mostrar.
5. La persona entra a la página de inicio y crea su propia contraseña.

Desde la misma lista: *Accesos*, *Fundos*, *Nueva contraseña*, cambiar rol o *Desactivar*.

**Accesos por usuario** (migración 0024): al crear el usuario («¿Qué podrá ver?») o con
el botón *Accesos* se marcan los grupos (Ingeniería · Campo, Ingeniería · Planta, Gestión
de Procesos) y, dentro de cada módulo, las funciones: ej. en Auditoría 5S solo *Auditar*
y no *Resultados*. «Todo el grupo» marca un grupo entero; **Acceso completo** = todo,
incluidos los módulos que se agreguen después.

- `perfiles.accesos`: claves `grupo.modulo.funcion` (catálogo en `AT.ACCESOS`,
  `js/supabase-cliente.js`). `NULL` = acceso completo: así quedaron los usuarios que ya
  existían. Al crear uno nuevo hay que marcar al menos una función o «Acceso completo».
- El **rol** sigue decidiendo si registra (Captura) o solo consulta; los accesos solo
  reducen lo que ve. Las funciones con ✎ registran datos. Los administradores ven todo.
- La portada muestra solo las tarjetas asignadas y cada módulo solo sus pestañas.
  La base además impide registrar en un módulo no asignado (`fn_exigir_acceso` en
  ciclos, 5S, mantenimiento y cliente interno); la lectura no se restringe en la base.
- Módulo nuevo: agregarlo a `AT.ACCESOS` y ponerle `acceso: '…'` a su tarjeta en `index.html`.

**Horario de uso** (migraciones 0049, 0050 y 0059): pestaña **Config › Accesos**. Por cada módulo,
«Todo el día» o «⏰ Con horario» con hora de inicio y fin (hora de Perú); vale para todo el
personal (quién ve cada módulo se sigue eligiendo en Usuarios › Accesos). Al activar el horario
se propone el sugerido (`horario` en `AT.ACCESOS`): **Arándano 07:00–18:00 · Uva 06:00–18:00**.

- `parametros.HORARIOS_ACCESO` (texto JSON): `{ "campo.arandano": { "desde": "07:00", "hasta": "18:00" } }`;
  módulo ausente = todo el día. Desde > hasta cruza la medianoche. Los administradores no tienen horario.
- Fuera de horario la portada muestra el acceso cerrado («desde 07:00») y el módulo vuelve a
  la portada (`AT.vigilarHorario`, revisa cada minuto). Si el horario termina con un ciclo sin
  guardar, solo avisa: la base acepta registros hasta 30 min después del cierre
  (`fn_fuera_de_horario` dentro de `fn_exigir_acceso`).
- **Excepciones** (0059): a la derecha de la hora de fin, el desplegable «Excepciones» elige los
  usuarios con acceso al módulo que entran todo el día. Se guardan en el mismo parámetro
  (`"excepciones": ["<perfiles.id>", …]`) y las respetan `AT.horarioDe` y `fn_fuera_de_horario`.
- Reubicación no se limita por horario (abre sin sesión). `perfiles.horarios` (0049) quedó sin uso.

**Fundos asignados** (migración 0018): al crear el usuario o con el botón *Fundos*
se marcan uno o más fundos. En Captura solo verá y podrá elegir esos fundos, y
solo verá los ciclos en curso de esos fundos. Sin marcar ninguno = todos. La base
lo hace cumplir (trigger `trg_ciclo_fundo_permitido`), no solo la pantalla.
Los administradores siempre ven todos.

## Datos históricos del Excel (actualización repetible)

`Config → Ajustes → Importar histórico desde Excel` lee la hoja **BD** del Excel
en el propio dispositivo, muestra un resumen (ciclos, fechas, fundos y si los
tiempos coinciden con los del Excel) y recién entonces importa.

- Se puede repetir cada vez que el Excel tenga filas nuevas: **no duplica**. Cada
  fila se identifica por `FUNDO | LOTE | INICIO COSECHA`; si ya existe se actualiza.
- Nunca modifica ciclos capturados en la app (origen `app`).
- Los importados reciben código `H-00001…`; semana y tramos los recalcula la BD
  con las mismas fórmulas del Excel (validado: 234/234 tiempos de ciclo idénticos).
- No aparecen como "en curso" en Captura; sí en Resumen y en Google Sheets.
- Valores nuevos de fundo, variedad, calibre y presentación se agregan a las
  listas de captura. Las tareadoras llegan **inactivas** (el Excel trae variantes
  del mismo nombre): actívalas en `Config → Listas`.

## Borrar datos de prueba sin riesgo

**Nunca borres filas desde el panel de Supabase.** Usa la app:

1. Entra como **admin** → **Captura** → toca el ciclo de prueba (o ábrelo desde
   "Cerrados recientemente").
2. Al final de la pantalla: **Eliminar este ciclo** → escribe el motivo → **Mover a
   la papelera**.
3. Si te equivocas: **Config → Ajustes → Papelera de ciclos → Restaurar**.

Protecciones en la base de datos (migración 0011):
- Cualquier ciclo borrado, incluso desde Supabase, se copia a la papelera.
- Vaciar tablas (TRUNCATE) está bloqueado en ciclos, parámetros, listas, bitácora,
  perfiles y personal.
- `parametros` (configuración) y `bitacora` (auditoría) no permiten borrar filas.
- Los ciclos importados del Excel no se eliminan desde la app: se corrigen en el
  Excel y se vuelve a importar.

## Captura de tiempos

- **Ciclos en curso** aparecen al abrir Captura, con barra de progreso de 7 etapas.
- **Asistente por etapas**: Cosecha → Jabero → Motocarga → Traslado C.A. →
  Descarga C.A. → Carga camión → Traslado planta.
- Cada hora tiene su botón **Ahora**; el botón grande inferior indica qué toca
  marcar y **Guardar y continuar** pasa sola a la siguiente etapa.
- Cada marca con **Ahora** se guarda de inmediato.
- Avisa horas en el futuro o fuera de orden antes de avanzar.
- **Varios ciclos a la vez y entre varias personas**: cualquier usuario de captura
  sigue un ciclo que abrió otro (de sus fundos). Cada ciclo en curso tiene en la
  lista el botón **Marcar … ahora** para su siguiente hora sin entrar. Dentro de un
  ciclo ya no está la franja «Ir a» (confundía: se marcaban horas en un ciclo ajeno);
  para cambiar de ciclo se vuelve a la lista. Al abrir un ciclo se traen sus datos
  del momento, al guardar solo se envían los campos que tocó esa persona (no se
  pisa lo que marcó otra) y la pantalla se refresca sola cada 20 s.
- **Resumen → Evolución semanal por fundo** (`ciclos/js/evolucion.js`, `fn_evolucion_semanal`):
  gráfico de líneas por semana. Se elige el **tiempo de operación** (total del ciclo o
  cualquier tramo) y los **fundos** (cada uno agrega su línea y su leyenda; «Todos los
  fundos» = promedio ponderado, línea punteada). Misma regla que el resumen: cerrados
  y bajo el umbral. Tocar el gráfico muestra los valores de esa semana; debajo, la tabla.
- **Modo claro**: botón ☀/☾ de la barra superior; se recuerda en cada celular
  (`localStorage` `integra.ciclos.tema`, atributo `data-tema="claro"` en `css/estilos.css`).
- **Comentario en cada etapa y placa del camión en «Carga al camión»** (migración 0033):
  columnas `obs_cosecha`, `obs_moto`, `obs_traslado_ca`, `obs_camion`; en Resumen → muestras
  se ven todos en la columna Comentarios.
- **Guardar y cerrar** en Traslado a C.A. y Traslado a planta (con el inicio marcado; botón bajo la
  hora de inicio y en la barra inferior): cierra la pantalla del ciclo, vuelve a la lista y confirma
  que quedó guardado; el ciclo sigue en curso hasta que otra persona marque el fin.
- **Lista de Captura con filtros de día y fundo** (abre en hoy si hay ciclos con esa fecha).
- **Resumen por día, semana o todas las semanas** (migración 0034: `fn_dias_disponibles`,
  `fn_resumen_dia`, `fn_resumen_lotes`): encima de «Promedio por fundo» va el panel **Minutos por
  tramo** (tiempo de ciclo, ciclos válidos y barras por tramo). Al tocarlo se ve el **resumen por
  lote** y, al tocar un lote, sus muestras. Misma regla del umbral que el resto del resumen.
- **Meta de tiempo de ciclo** (`META_TIEMPO_CICLO_MIN`, 120 por defecto, Config → Ajustes):
  línea punteada del gráfico de tiempo de ciclo total. Solo se muestra; el umbral (480) sigue
  excluyendo los atípicos de los promedios, pero ya no se dibuja.
- **Mapa de lotes en el Resumen** (`ciclos/js/mapa.js`, Leaflet 1.9.4 local en `vendor/leaflet/`):
  polígonos de arándano de Agritracer (`ciclos/data/lotes_arandano.geojson`) pintados con las mismas
  filas de `fn_resumen_pivot_vivo` que la tabla dinámica, así que sigue el filtro de semana, día y
  fundo. Verde = promedio del lote ≤ meta, naranja = sobre la meta, azul = solo ciclos en curso,
  gris = sin ciclos; borde blanco pulsante = ciclos en curso (en vivo). Cruce: fundo + lote guardado
  contra `lote_clave` del polígono; si no hay polígono exacto se usa la base (YA1C, YA1D → YA1).
  Lo que no cruza (VA1, YA12, lotes vacíos…) se lista debajo del mapa. El mapa se crea una sola
  vez y el refresco en vivo solo cambia colores, sin perder el zoom. Para actualizar los polígonos:
  `python extraer_geojson.py --integra` en `ADR\10. Mapa Carencias GeoJSON`.
- **Lote guardado en mayúsculas** (migración 0045): «Ca 1», «CA1 » → `CA1` también en la tabla
  (306 ciclos corregidos el 23/10, respaldo en `ciclos_lote_respaldo_0045`) y un trigger lo
  normaliza al guardar. Google Sheets se reescribe completo en cada sync, así que `Ciclos_BD`
  quedó corregido hacia el pasado tras el sync forzado.

## Tiempo de ciclo Uva unificado (APK + Integra + Planta, migración 0053)

- **Una sola base** `uva_ciclos` (un registro por pallet, ID del celular): `UV-EQ-…` viene de la APK
  Android (`Tiempo_Ciclo_Uva`), `UV-IN-…` de Integra (`campo/uva/`, iPhone y web) y `UV-PL-…` se inicia
  en planta (`planta/uva-recepcion/`). Upsert por ID: nunca se duplica ni choca.
- **Las dos apps siguen válidas**: la APK sigue guardando en su Google Sheet y su dashboard igual. Su
  Apps Script (`Code.gs`) además reenvía el mismo paquete a `rpc_uva_desde_apk` (token de Vault
  `uva_apk_token`; el admin lo ve en `campo/uva/` › Config). Si Integra no responde queda en la hoja
  «Integra pendientes» y se reintenta cada 5 min; la APK no se entera. Menú: Configurar Integra…,
  Enviar todo a Integra.
- **Dueño de cada dato**: la parte de campo solo la escribe su origen (una subida tardía de la APK no
  borra lo de planta); la parte de planta solo Planta. Borrar en campo un ciclo ya continuado en planta
  no lo borra.
- **Llegada del camión compartida** (migración 0054): fin de la etapa 8 de campo = «Llegada del camión»
  de planta, una sola hora en `hora_llegada`. Vale la primera marca (un «Ahora» del otro lado no la
  pisa, `llegada_nueva`); una corrección a mano de cualquiera la reemplaza. `llegada_campo` = lo último
  que mandó campo, `llegada_por` = quién puso la vigente. Integra campo recibe la de planta
  (`rpc_uva_campo_llegadas`, cada 2 min) y completa su etapa 8; la APK solo envía (no la recibe).
- **`campo/uva/`** es la APK portada tal cual (mismo `datos.js`, `registrar.js`, metas y cálculos);
  cambian `integra.js` (en lugar de `sheets.js`: `rpc_uva_guardar_campo` con el mismo paquete),
  `permisos.js` (catálogo de `uva_catalogo` + `parametros.UVA_CONFIG` vía `rpc_uva_config`) y el
  arranque (sesión de Integra; sin señal entra con el último perfil guardado). Service worker propio
  (`campo/uva/sw.js`) para abrir sin señal.
- **Planta** (`planta/uva-recepcion/`, acceso `planta.uva`): busca por placa los ciclos de campo **del
  mismo día** con placa y los **continúa** (`rpc_uva_planta_iniciar`), o inicia uno nuevo. 5 marcas
  en secuencia: llegada del camión → recepción → inicio descarga → fin descarga → inicio
  abastecimiento; causa y comentario por marca. La **línea** no se pide al iniciar: se indica (obligatoria)
  al marcar el inicio de abastecimiento, que es cuando se sabe. Cola sin señal en `localStorage`.
- **Ámbito**: `Campo` (no continuado), `Ciclo completo` (continuado en planta), `Planta` (iniciado en planta).
- **Sheets** (`sync-sheets` v13): `UVA_Registros` (mismas columnas y orden que `Registros` de la APK +
  columnas de planta) y `UVA_Etapas` (8 etapas + 5 de planta, N° 9–13). Solo van los de Integra y los de
  la APK continuados en planta (mismo ID). En el dashboard de la APK, si existe una pestaña
  `UVA_Registros` (IMPORTRANGE) `datosDashboard` la suma y, si un ID está en ambas, vale la de Integra.

## Estudio de cosechador TOP (módulo `campo/estudio-top/`, migración 0046)

Ingeniería · Campo. Sustento técnico para actualizar el estándar de cosecha de arándano a
partir del personal TOP (todos los evaluados ya son TOP: no se registra producción).
Fuentes: «Evaluación Líderes TOP.xlsx» (instructivo, LUP, formato y lista de actividades)
y «FORMATO REBA Y CHECKLIST ERGONOMÍA - COSECHA ARÁNDANO.xlsx».

- **Evaluar** (`campo.top.evaluar`, rol Captura): una evaluación por cosechador/día/lote/
  material (código `TOP-0001`…), creada solo con toques (migración 0047):
  - *Cosechador*: se elige de `top_cosechadores`, que se carga en **Evaluar › Cosechadores**
    con la plantilla Excel descargable (DNI · NOMBRES Y APELLIDOS · FUNDO · LÍDER; se
    actualiza por DNI, nadie se borra). El DNI y el líder se completan solos.
  - *Lote*: chips del mapa de calor (`ciclos/data/lotes_arandano.geojson`); arriba los lotes
    con ciclos de los últimos 14 días (`fn_top_lotes_en_cosecha`), que traen su material y
    variedad.
  - *Material*: presentaciones de Tiempos de ciclo (Jarra 0.5 kg, Bandeja 2–5 kg, Bulk 3.5).
    `presentacion` guarda la familia del estándar: jarra → JARRA; bandeja y bulk → BANDEJA (granel).
  Secciones de la ficha:
  - *Tiempos* (0052): **Inicio y Fin de jornada son marcas fijas** de la evaluación
    (`jornada_inicio` / `jornada_fin`, `rpc_top_guardar_jornada`), no actividades (3 y 11 quedan
    inactivas). Dentro de la jornada las etapas son **secuenciales**: se inicia, se termina y se
    inicia la siguiente. El lapso entre etapas (y antes de la primera) se abre solo como
    **«Tiempo muerto»** (actividad 20, clase espera) con nota opcional; se cierra al iniciar la
    etapa siguiente o el fin de jornada (menos de 5 s sin nota no se guarda). **Etapa nueva**:
    el auxiliar crea una etapa que no está en la lista con su sustento obligatorio
    (`rpc_top_crear_actividad`, ids desde 100); sale en Resumen y en la hoja «Etapas nuevas» del
    Excel. Relojes en `integra.top.reloj.<id>`, jornada sin subir en `integra.top.jornada.<id>`,
    tomas sin señal en `integra.top.pend.<id>`.
  - *Estándares*: C / NC / NA, observación, **«Cómo lo hace el TOP»** (estándar descubierto)
    y hasta 3 fotos (bucket privado `estudio-top`). Borrador local hasta «Guardar». **3 rondas por
    día** (`top_cumplimiento.ronda`); al guardar una ronda se ofrece hacer la siguiente.
  - *REBA*: imágenes de la hoja (`campo/estudio-top/img/`), tablas A/B/C y nivel de riesgo;
    el servidor recalcula el puntaje (`fn_top_reba_puntaje`). **Hasta 3 por día** (el servidor lo exige).
  - *Ergonomía*: checklist SI/NO/NS con diagrama corporal y momentos de dolor. Solo las secciones
    con problemas detectados (0051): 1. Puesto de trabajo, 2. Síntomas, 3. Fatiga física y
    8. Traumatismos repetidos; 4 a 7 se retiraron (también de las evaluaciones pasadas).
  - *Encuesta* (0048): «ENCUESTA AL COSECHADOR · FACTORES DE RENDIMIENTO», 10 preguntas con
    toques y palabras clave. Una por evaluación; como hay una evaluación por cosechador y día
    (índice `top_evaluaciones_cosechador_dia`), la encuesta queda 1 vez por día. Alimenta el
    Resumen (factores que quitan tiempo 3/2/1 pts, trucos, mejoras), las sugerencias de la
    Propuesta, la hoja «Encuesta» del Excel y el PDF.
  - *Datos*: anular (deja de contar) o **borrar definitivamente** (`rpc_top_borrar_evaluacion`:
    borra todo el detalle y sus fotos; pide escribir el código para confirmar).
- **Resumen** (`campo.top.resumen`): tiempo estándar por actividad = mediana TOP × (1 +
  suplemento %), distribución de la jornada (productiva / soporte / espera / personal, la
  clase está en `top_actividades.clase`), % de cumplimiento por ítem con las prácticas TOP,
  REBA y ergonomía. Exporta **Excel** (datos crudos) e **informe técnico PDF**.
- **Propuesta** (`campo.top.propuesta`): sugerencias calculadas → propuestas
  (mantener / modificar / eliminar / nuevo / reducir) con sustento; solo un admin aprueba.
- Escritura solo por `rpc_top_*`; solo quien creó la evaluación (o un admin) la edita.
  Para cambiar el catálogo de actividades o de ítems se edita `top_actividades` /
  `top_estandar_items` (desactivar con `activo = false`, no borrar).

## Estudio de podador (módulo `campo/estudio-poda/`, migración 0081)

Ingeniería · Campo. Mismo método que Estudio TOP aplicado al podador de arándano, con datos
aparte (tablas `poda_*`, nada se mezcla con `top_*`). Fuentes: «Evaluación Podadores.xlsx»
(hojas SEGUIMIENTO y ENCUESTA) y «Bimanual Poda Arándano.xlsx» (hoja «PODA - ARÁNDANO» y
«Lista Pasos App»). El frontend es una copia de `campo/estudio-top/` que conserva los nombres
internos (`TOP`, `EVAL`, `TIEMPOS`, `REBA`, `ENC`, `RES`, `REPORTE`) para que un arreglo de un
módulo pase al otro con un diff pequeño; el almacenamiento local usa el prefijo `integra.poda.`.
Las imágenes REBA y `top.css` se toman de `../estudio-top/`; lo propio va en `css/poda.css`.

- **Accesos**: `campo.poda` con `campo.poda.evaluar` (registra) y `campo.poda.resumen`. No es
  `campo.top.poda` porque el acceso por prefijo lo mostraría dentro de TOP.
- **Evaluar** (`campo.poda.evaluar`, rol Captura): una evaluación por podador y día (código
  `PODA-0001`…, índice `poda_evaluaciones_podador_dia`):
  - *Podador*: de `poda_podadores`, cargado en **Evaluar › Podadores** con la plantilla Excel
    (DNI · NOMBRES Y APELLIDOS · FUNDO · SUPERVISOR).
  - *Lote* (opcional): chips del mapa (`ciclos/data/lotes_arandano.geojson`) o escrito a mano.
  - *Herramienta*: 1 o 2 entre Tijera, Tijerón ASR M, Tijerón ASR L y Tijerón Barnel L
    (`herramientas text[]`; el servidor rechaza 0 o 3).
  - *Más datos*: fecha, SUPERVISOR, n.° de campañas (`campana`), rendimiento AR / MR / BR y
    observaciones.
  Pestañas de la ficha (no hay Estándares, Ergonomía ni Propuesta):
  - *Tiempos*: igual que TOP (jornada fija, etapas secuenciales, «Tiempo muerto» = actividad 20,
    etapas nuevas desde el id 100, sustento opcional). Productivas: 1 poda con tijera y 2 poda
    con tijerón, con un botón por cada herramienta elegida al inicio del registro (p. ej. «Poda con
    Tijerón ASR L»); la herramienta exacta queda en `poda_tiempos.herramienta` y el Resumen y el
    Excel separan el tiempo por herramienta. Sin jornada iniciada, la primera etapa la inicia. Mientras el
    estudio está en evaluación, quien registra (o un admin) puede editar las etapas.
  - *Bimanual*: diagrama bimanual cronometrado en milisegundos (`js/bimanual.js`): pasos en
    `poda_bim_pasos` (tipo O/T/D/S por mano, herramienta TIJERA/TIJERON/GENERAL, frecuencia
    CICLO/OCASIONAL), muestras en `poda_bim_muestras` (uuid generado en el celular: reintentar la
    subida no duplica; `descartada` en vez de borrar) y tiempos en `poda_bim_tiempos` (copia del
    tipo y la descripción al medir). En «Pasos» la herramienta va como título de grupo, solo
    cuando cambia, y cada grupo se numera desde 1. Se sube por `rpc_poda_guardar_muestra`, una llamada por
    muestra; sin señal queda en cola en el celular. Ninguna muestra se marca incompleta aunque
    falten o se salten pasos (los pasos cambian mientras se mapean); el ciclo promedio es Σ T̄ de
    los pasos de ciclo. «Corregir tiempos» (en Tomar y en Resumen) cambia, quita o agrega tiempos
    de la muestra en curso o de una ya guardada, y la vuelve a subir.
  - *REBA*: idéntico a TOP; el trigger usa `fn_top_reba_calcular` (compartida). Hasta 6 por día.
  - *Encuesta*: «ENCUESTA – SEGUIMIENTO AL PODADOR», 11 preguntas (experiencia, método,
    herramientas, tiempo perdido con el top 3 en orden, aprendizaje, trucos y mejoras). La
    herramienta se precarga desde la evaluación.
  - *Datos*: anular o borrar definitivamente (`rpc_poda_borrar_evaluacion`, pide el código).
- **Resumen** (`campo.poda.resumen`): tiempo por actividad, distribución de la jornada, REBA por
  podador, bimanual por herramienta (por muestra y general, con la tabla RESUMEN O/T/D/S) y
  encuesta. Filtros: fechas, fundo, semana, supervisor, podador, herramienta y rendimiento.
  Exporta Excel auditable, informe PDF y los Excel del bimanual (por muestra y general).
- Escritura solo por `rpc_poda_*` (security definer); solo quien creó la evaluación (o un admin)
  la edita. Fotos REBA en el bucket privado `estudio-poda`.

## Auditoría 5S (módulo `auditoria5s/`, migraciones 0012, 0013, 0014 y 0026)

Réplica del proceso de los Excel «TERCERA AUDITORIA 5S - <ÁREA>» (hojas CHECK LIST,
BD, Observaciones y Resultados), con el mismo estilo secuencial de Captura.

- **Por cultivo** (0013): Arándano, Uva y Cítrico tienen cada uno su campaña, su
  planta y sus propias zonas por área (verificado contra los 21 Excel de
  `Ejemplo/<CULTIVO>`). Resultados, observaciones, informes y Sheets **nunca
  mezclan cultivos**. Nuevos cultivos, con ícono y color, en Catálogo.
- **Cultivo «-»** (0026): para áreas sin cultivo asociado, como **Servicios
  Generales** (ícono propio «servicios»: edificio con escoba). La migración pasa sus
  zonas, auditorías y observaciones a «-».
- **Auditar** (admin y captura): Nueva auditoría (cultivo → área → zonas, con
  «+ Agregar área» y «+ Agregar zonas» antes de iniciar; Opinada/Inopinada, N°,
  fecha, campaña y planta del cultivo) → N° de zona → 1S → 2S → 3S → 4S → 5S →
  resumen de la zona → siguiente zona → cerrar auditoría. Los pasos se tocan para
  regresar. Los auditores pueden **agregar** áreas y zonas; renombrar, renumerar o
  desactivar es solo de administradores.
- **Observaciones en tabla** con las columnas de la hoja Observaciones y botón
  **Descargar Excel** con el formato manual: «Evidencia Fotográfica», colores y
  anchos originales, color por estado, filtros, fotos Antes/Después incrustadas,
  una hoja por área y hoja BD.
- **Informe PDF** (Resultados): elige área y una o más fechas → resultado por S,
  gráfico radar, detalle por área o zona y, como **última hoja (apaisada)**, la tabla
  con el formato de la hoja Observaciones: abiertas del área + las registradas en
  esas fechas, con la celda de evidencia **dividida** entre las fotos «Antes»
  (banda superior) y «Después» (banda inferior). Logo y paleta Don Ricardo ·
  Ingeniería de Procesos. Librerías locales: `vendor/jspdf.umd.min.js`
  y `vendor/exceljs.min.js` (se cargan solo al generar).
- Checklist de 26 ítems (5-5-6-5-5), puntaje 0 · 1 · 1.5 · 2 por ítem.
  `% de la S = SUMA / (n° de ítems × 2)`; zona = promedio de las 5 S; madurez
  ≥ 90 % EXCELENTE · ≥ 77 % BIEN · ≥ 65 % REGULAR · resto CRÍTICO
  (validado contra la auditoría 3 de Producción: 0.80 · 0.80 · 0.75 · 0.80 · 0.70 → 0.77 BIEN).
- Cada S se guarda al continuar; cada toque queda además en el celular y se
  recupera si se va la señal o se cierra la app.
- **Observaciones por área** (0014): la observación **vive en la zona**, no en la
  auditoría: persiste entre auditorías y la auditoría queda solo como *origen*
  (trazabilidad y checklist que sustenta). Se pueden registrar desde la pestaña
  Observaciones eligiendo área y zona, sin auditoría abierta. N° correlativo por
  zona que continúa entre auditorías. Al entrar a una zona se avisan las
  observaciones abiertas anteriores.
- **Hasta 6 fotos «Antes» y 6 «Después»** (0026; antes 3) (`fotos_antes`/`fotos_despues`, arrays);
  `foto_antes`/`foto_despues` se mantienen como foto principal (primera del array)
  por un trigger, para que Sheets y el Excel manual sigan igual. Se comprimen en el
  celular y se ven en galería con visor navegable.
- **Seguimiento**: nuevo estado (Pendiente, En ejecución, Cerrado, Cancelado,
  Stand By, Recomendación), nota, foto «Después» y **corrección del puntaje en
  formato checklist**. Se conserva el puntaje original, quién, cuándo y la nota.
- **Plazo**: `S5_DIAS_CORRECCION` (3) días desde la **fecha de registro de la
  observación** para el rol captura; después solo admin (mismo criterio para editarla
  y para corregir su puntaje). Una zona completa solo se reescribe directo el
  mismo día de la auditoría; luego, únicamente por seguimiento.
- **Panel de fotos al puntuar** (`panel-fotos.js`): en el checklist y en el resumen de la
  zona, la pestaña **Fotos** del borde derecho abre un panel con las observaciones de la
  zona (o de toda el área) y sus fotos Antes/Después. Desde ahí se **agregan fotos** a una
  observación (sin plazo: solo suma evidencia, queda en su seguimiento) o se registra una
  nueva. En pantallas anchas el panel no tapa el checklist.
- **Excel de avance** (`avance.js`, auditores y admin): «Subir Excel de avance» en
  Auditar o «Actualizar con Excel de avance» dentro de una auditoría. Se elige la
  auditoría y se sube un Excel con la estructura de «Descargar Excel» (hojas del área +
  BD). Antes de aplicar muestra qué cambia:
  - Hoja BD: fecha, tipo, campaña y planta; **nombre de la zona** (SUB ÁREA, por N° de
    zona; si el N° no existe la crea) y **puntajes** (`rpc_s5_importar_avance`). En
    curso se escriben como originales y la zona queda completa con las 5 S; una
    auditoría **cerrada** solo la actualiza un admin y el cambio queda como corrección.
  - Hojas de observaciones: texto, acción correctiva, **notas « // »** nuevas (cada una
    queda como seguimiento), estado, fecha de cierre y **fotos nuevas** en las celdas
    Antes/Después (`rpc_s5_obs_actualizar`). Lee fotos flotantes y las «imagen en celda»
    de Excel 365, y las compara por huella con las de la app: solo sube las que faltan.
    Filas nuevas con foto «Antes» se registran como observaciones nuevas. Los textos
    respetan el plazo de `S5_DIAS_CORRECCION` para el rol captura.
- **Catálogo** (admin): parámetros, áreas, zonas numeradas, textos del checklist y
  reabrir/anular auditorías. Nada se borra: se desactiva o se anula.
- Fotos en Storage privado `auditoria-5s` (la app usa URLs firmadas temporales).

## Revisión del plan de mantenimiento (módulo `mantenimiento/`, migración 0015)

Réplica de la revisión mensual del Excel «Plan de <mes>.xlsx» (hoja del mes +
tabla dinámica Hoja1) y del correo de resultados.

- **Cargar plan** (admin y captura): se elige el Excel y se lee en el dispositivo.
  Se toma la **primera hoja cuyo nombre es un mes** (MARZO, «Abril 2026»…); las demás
  (Hoja1, OT (2)…) se ignoran. La fila de encabezados se busca en las 10 primeras
  filas (`# OT` y `RESPONSABLE` obligatorias; PLANTA, UBICACIÓN, SUB-EQUIPOS,
  DESCRIPCIÓN, PERSONAS y las 4 fechas plan/real). El año sale de las fechas reales.
  Se muestra la tabla dinámica para compararla con Hoja1 y al confirmar se crea la
  revisión `RPM-00001…`. **Cada carga es una revisión nueva**: los hallazgos de
  revisiones anteriores no pasan a la nueva; el histórico se acumula.
  (Validado con `Plan de marzo`: 64 OT, mismos conteos que Hoja1.)
- **Revisar**: lista de revisiones → tabla dinámica Planta > Responsable (# OT,
  revisadas, observaciones, NC) → tocar un encargado → una tarjeta por OT con
  **checks** en # OT, Descripción, Sub equipo, Personas y las 4 fechas. Los checks
  son **solo ayuda visual** (localStorage del dispositivo): no van a la BD y se borran
  al cerrar la revisión. Aviso si las fechas reales salen del rango del plan.
  «Siguiente encargado» recorre la tabla en orden.
- **Hallazgo por OT**: observación y/o no conformidad (ambas opcionales) y hasta
  3 fotos (Storage privado `plan-mantenimiento`, ruta `rpm/<revisión>/<ot>-…`).
- **Resultado** = 100 % − **0,5 %** por no conformidad (`fn_mp_puntaje`; 3 NC → 98,5 %).
  Por encargado se **consolida entre plantas** (RENZO suma PDC-A, PDC-U y PYA); también
  global de la revisión. Pestaña Resultados: KPIs, barras y tabla por encargado,
  detalle de hallazgos con el formato del correo, histórico de las últimas 12
  revisiones y **Copiar resumen para correo** (tablas en HTML para Outlook).
- **Cerrar** (admin/captura) bloquea los hallazgos; **reabrir** y **anular** solo admin.
- Tablas `mp_revisiones` y `mp_ot` (el hallazgo vive en la fila de la OT); RPC
  `rpc_mp_crear_revision`, `rpc_mp_guardar_hallazgo`, `rpc_mp_cerrar_revision`,
  `rpc_mp_reabrir_revision`, `rpc_mp_anular_revision`; lecturas `fn_mp_tabla` y
  `fn_mp_resultados`. Bitácora con módulo `REVISION_PLAN_MTTO`.

## Satisfacción del cliente interno (módulo `satisfaccion/`, migración 0016)

Réplica de los Excel «Encuesta NPS - <Área evaluada> - <Evaluador>.xlsx» (hoja
ENCUESTA) y de la presentación «Evaluación Cliente Interno - <Área>».

- **Fórmulas** (validadas contra la presentación de Manejo de Información):
  cada ítem vale Totalmente en desacuerdo 4 % · En desacuerdo 6,5 % · De acuerdo 8,5 % ·
  Totalmente de acuerdo 10 %; resultado = suma de los 10 ítems; % de un criterio =
  suma de sus ítems / (n° de ítems × 10). Criterios: Atención y trato (1-2),
  Tiempo de respuesta (3-4), Comunicación (5-6), Calidad de servicio (7-10).
  **Ponderado** del área evaluada = promedio por encuesta.
- **Cargar histórico** (admin y captura): varios Excel o una carpeta completa. El
  lector ubica los ítems por el N° de la columna D (sirve para las dos variantes de
  la plantilla, con o sin fila Cargo) y valida contra el resultado del Excel
  (28/28 archivos idénticos). La planta (PDC, PLM…) y la sub-área (Limpieza,
  Packing…) se sugieren desde el nombre del archivo; todo se corrige en la vista
  previa. Avisa duplicados (mismo contenido en dos carpetas) y campos faltantes.
  También acepta la BD en formato largo que descarga la app.
- **Repetible sin duplicar**: clave cultivo | área evaluada | área evaluadora |
  sub-área | planta | fecha. Reimportar actualiza; nunca pisa lo registrado en la
  app ni revive una encuesta anulada.
- **Encuesta** (admin y captura): asistente de 4 pasos para registros futuros; el
  borrador queda en el celular hasta guardarlo.
- **Resultados**: filtros por cultivo (o todos), campaña, fechas y área evaluada;
  ponderado, matriz de evaluaciones por planta y grupo («PDC - Prod. Limpieza»),
  radar, sugerencias, encuestas (anular: solo admin) e histórico por campaña.
- **Descargas**: BD para Power BI (`.xlsx`, hoja «Data Power BI» con la tabla
  `TablaSCI`, una fila por ítem, + hoja «Resultados») y **presentación `.pptx`**
  (PptxGenJS local `vendor/pptxgen.bundle.js`, radar nativo editable, imágenes en
  `satisfaccion/plantilla/`): portada, objetivo, estructura, RESULTADOS, matriz,
  consolidado y una diapositiva por planta con 2 grupos.
- **Áreas**: catálogo `s5_areas` (compartido con 5S; 0016 activa Ingeniería y crea
  PCP). **Planta**: `listas_maestras.codigo` del fundo (DON CARLOS → PDC,
  LA MAQUINA → PLM, YANCAY → PYA), editable en `Config → Listas → Códigos de planta`.
  En este módulo PLM se muestra como **Los Molinos** (`SCI.NOMBRE_PLANTA` en
  `comun.js`); «La Máquina» queda solo para campo (tiempos de ciclo).
- **Evaluadores** (pestaña solo admin, migración 0019): áreas que cada
  usuario puede evaluar (`perfiles.sci_areas`, vacío = todas).
  En la encuesta solo ve esas opciones; la base lo hace cumplir (`trg_sci_permisos`)
  para lo registrado en la app. El histórico importado de Excel no se restringe.
- **Planta según cultivo** (migración 0031): el admin ya no asigna plantas. En la
  encuesta la planta se filtra por el cultivo elegido (`SCI.PLANTAS_CULTIVO` en
  `comun.js`: Arándano → PDC, Uva → PDC/PLM/PYA, Cítrico → PCCH; otro cultivo = todas).
  La encuesta ya no pide el cargo (la columna se conserva para el histórico).
- **Quién ve qué** (migración 0026, reemplaza la regla de 0025): el admin ve todas las
  encuestas; los demás ven solo las **evaluaciones hechas a su área** («Su área» en
  Evaluadores, `perfiles.sci_area`). Sin área asignada no ven resultados. Lo hace
  cumplir el RLS de `sci_encuestas`; la hoja de Google sigue recibiendo todo.
- **Recibidas / realizadas** (migración 0032): en Resultados, el selector «Ver» muestra las
  evaluaciones recibidas por mi área, las realizadas por mi área (`area_evaluadora_id`) o las
  realizadas por mí (`creado_por`); el admin además ve todas. Cada encuesta indica quién evaluó
  (evaluador y, si es otro, el usuario que la registró).
- **Resultados** abre por defecto en el **año actual (2026)**; el filtro Año permite
  ver otro o todos.
- Tablas `sci_criterios`, `sci_items`, `sci_encuestas`, `sci_respuestas`; RPC
  `rpc_sci_importar`, `rpc_sci_guardar_encuesta`, `rpc_sci_anular_encuesta`;
  lecturas `fn_sci_resultados` y `fn_sci_bd`. Bitácora con módulo `SATISFACCION_CI`.

## Conectar Google Sheets (referencia)

Pestañas que la app sobrescribe: `Ciclos_BD`, `Resumen_Semanal`,
`Personal_Reubicacion`, `Auditoria_Escaneos`, `5S_BD` (mismas 19 columnas de la
hoja BD), `5S_Observaciones` (formato de la hoja Observaciones, con miniaturas
Antes/Después que se renuevan en cada sincronización), `5S_Resumen`,
`PM_Revisiones`, `PM_Hallazgos` (una fila por observación / no conformidad, con
miniaturas), `PM_Resultados` (resultado por encargado y revisión), `SCI_BD`
(satisfacción del cliente interno en formato largo, fuente para Power BI),
`SCI_Resultados` (una fila por encuesta) y
`Sync_Info` (horas de Lima).
Tus otras pestañas no se tocan. Estado, frecuencia y "Sincronizar ahora" en
`Config → Sheets`.

## Recomendado (Supabase Dashboard)

- **Authentication → desactivar "Allow new users to sign up"**.
- **Authentication → Password security → activar "Leaked password protection"**.

## Estructura del repo

```
index.html               Login + selector de módulo
css/estilos.css          Sistema visual único (colores oficiales Don Ricardo)
img/fondo.jpg, icono.svg Foto del fundo e isotipo
js/nucleo.js             Utilidades DR.* (animaciones, toasts, isotipo, íconos)
js/supabase-cliente.js   Cliente Supabase + sesión + RPC + Edge Functions (AT.*)
vendor/                  anime.js, supabase-js, html5-qrcode, jsQR, jsPDF 2.5.2, ExcelJS 4.4.0 (UMD)

ciclos/                  Tiempos de Ciclo (Resumen · Captura · Config)
  js/captura.js          Asistente secuencial por etapas
  js/config.js           Usuarios · Listas · Google Sheets · Ajustes/Importar Excel
  js/importar-excel.js   Lector del Excel histórico (hoja BD)

reubicacion/             Reubicación de Personal (Escanear · Personal · Datos)

auditoria5s/             Auditoría 5S (Resultados · Auditar · Observaciones · Catálogo)
  js/catalogo.js         Catálogo, parámetros y fórmulas del CHECK LIST
  js/auditar.js          Asistente secuencial: área → zona → 1S…5S
  js/observaciones.js    Observaciones, seguimiento y corrección de puntajes
  js/fotos.js            Cámara, compresión y Storage privado
  js/informes.js         Excel de observaciones (formato manual) e informe PDF con radar
  js/resultados.js       Resultados por cultivo, radar e informe PDF por fechas
  js/config.js           Catálogo: cultivos, áreas, zonas por cultivo, checklist, auditorías

mantenimiento/           Revisión plan de mantenimiento (Resultados · Revisar · Cargar plan)
  js/comun.js            Puntaje, tabla dinámica, checks locales y lectura de datos (MP.*)
  js/importar.js         Lector del Excel del plan (hoja del mes)
  js/cargar.js           Vista previa y creación de la revisión
  js/revisar.js          Tabla dinámica, OT por encargado con checks y hallazgos con fotos
  js/resultados.js       Resultado por encargado, hallazgos, histórico y resumen para correo

satisfaccion/            Satisfacción del cliente interno (Resultados · Encuesta · Cargar histórico)
  js/importar.js         Lector de los Excel de encuesta y de la BD larga (sin DOM, probado en Node)
  js/comun.js            Catálogos, fórmulas, consolidado y radar de 4 criterios (SCI.*)
  js/cargar.js           Vista previa editable, duplicados e importación por lotes
  js/encuesta.js         Asistente de registro en 4 pasos
  js/resultados.js       Matriz, consolidado, detalle por planta, histórico y BD para Power BI
  js/pptx.js             Presentación .pptx (PptxGenJS)
  plantilla/             Imágenes de la presentación

campo/uva/               Toma de tiempos campo · Uva (en definición)

supabase/migrations/     Esquema SQL completo (ya aplicado)
supabase/functions/      Edge Functions admin-usuarios y sync-sheets (ya desplegadas)
JSON/                    Clave de Google — ignorada por git, NUNCA subir
```

## Notas de seguridad

- Toda escritura sensible pasa por RPC que validan el rol con `exigir_rol()`;
  sin sesión o sin perfil activo → "No autorizado".
- Solo `rpc_registrar_escaneo` es pública a propósito (escaneo sin login).
- La clave de Google vive en Vault y solo la lee `service_role` (Edge Function).
