# AgroMétricas · Análisis de extractor y savia (diseño, 2026-11-30)

## Pedido y porqué
Reemplazar el registro «RegistroAnalisis» de AppSheet (2.460 filas; cada fila traía mín./máx., las gráficas iban a
Data Studio) por un módulo en **AgroNotificaciones** y uno **igual en AGL**. Se registra en AgroNoti; AGL baja todo y
manda. El histórico de AppSheet se conserva adaptado al formato nuevo. La ingeniera del laboratorio registra e informa;
los jefes de zona (o quien el usuario dé acceso) ven resultados; el usuario controla todo.

## Metas
Cuatro pestañas, iguales en AgroNoti (`/agrometricas/analisis`, ficha «Análisis de extractor y savia» de Campo, hoy
«Próximamente») y en AGL (vista nueva en AgroMétricas):

1. **Seguimiento** — MATRIZ sin semanas (rehecha el 2026-11-30, sql/172; la lista por semana «era interminable y
   confundía»). Todos los turnos activos de la temporada activa que la persona ve por zona, agrupados **Ciclo → Zona**
   (grupos plegables con «✓ hechos/total» y «⚠ pendientes»). Una fila por turno: **Turno** (fija a la izquierda en el
   teléfono) · Fecha de siembra (dd/mm/aaaa) · Lote(s) (nombres) · Variedad (primera) · DDT actual (hoy UTC-6 − siembra) ·
   una columna por DDT plan (unión de los DDT plan; 24, 29, 35, 41, 45, 49, 55 por defecto). Arriba: botones por tipo
   (Savia | Extractor; un tipo a la vez), Zona (selector con búsqueda, única/múltiple), «Solo con pendientes» y leyenda.
   Celda (misma regla en la base, `estadoCelda` en TS y `estado_celda` en AGL):
   ✓ verde **hecho** = muestra de ese tipo a ±3 días del DDT plan (tocar → fecha, DDT y resultados con semáforo);
   ⚠ rojo **pendiente** = sin muestra y fecha plan + 3 < hoy (tocar → Muestras lleno con turno/tipo/fecha, solo con
   «Registrar»); ● ámbar **toca** = hoy dentro de fecha plan ± 3 (también abre Muestras); · gris **aún no** (title con
   la fecha plan); vacía = ese DDT no está en el plan de la variedad del turno. Se resalta, por fila, la celda del DDT
   plan más cercano al DDT actual (empate: el que viene). Turno sin siembra: DDT actual «—» y celdas «aún no».
2. **Muestras** — registrar: tipo (catálogo ampliable: Extractor, Savia), ciclo, fecha de muestra, turno (de los
   activos de la temporada activa en las zonas de la persona), lotes y variedad (solo lectura, del turno), DDT (lo
   calcula la base: fecha − siembra), Ca, K, Na, NO3, pH, CE, P (vacío permitido = no se midió), observación técnica
   con formato (negrita, cursiva, títulos, listas). Lista de lo registrado con Editar / Eliminar.
3. **Análisis de resultados** — por turno: tabla por DDT (elemento, resultado, referencia mín–máx, desviación:
   «dentro», «bajo −x %», «alto +x %») con semáforo; gráficas por elemento (línea de resultados por DDT y banda de
   rango); lectura agronómica automática y corta por turno (qué elementos salieron de rango, tendencia sube/baja,
   cuántas muestras seguidas fuera). Filtros: zona, turnos (uno o varios), DDT (uno o varios), variedad, tipo.
   **Informe gerencial (PDF por impresión del navegador, carta vertical)**: encabezado «Agropecuaria Montelíbano S.A. ·
   Laboratorio Nutrición Valle | Temporada <la elegida> · Reporte de resultados de análisis»; por turno: detalle vertical
   (ciclo, turno, área, variedades, responsables = quienes registraron), luego cada DDT con su tabla y las notas
   técnicas, y al final las gráficas. Objetivo 1 hoja por turno, máximo 2; letra legible antes que caber.
4. **Configuración** — (a) DDT plan por variedad (arranque para todas: 24, 29, 35, 41, 45, 49, 55); (b) referencias:
   por tipo de muestra × elemento, VARIOS tramos de DDT (desde–hasta) con mínimo y máximo. Arranque Savia (DDT 0–61):
   Ca 300–1000, K 1500–5000, NO3 3000–5000, Na 100–800, pH 6.5–7, CE 4–6, P 30–80. Extractor: vacío (lo llena el
   usuario). (c) tipos de muestra (agregar uno nuevo).

## Configuración: se edita en los dos, AGL manda (decisión del usuario 2026-11-30)
Mismo patrón que la capacidad de almacenaje (sql/162): AGL tiene la configuración y la publica a Supabase. La ingeniera
(o quien tenga «Configurar») también la cambia/agrega en AgroNoti: cada cambio queda en una bitácora (quién, cuándo,
antes, después); AGL lo baja, lo aplica a SU configuración y al publicar no pisa lo cambiado en campo después de su
última lectura. Resultado: una sola configuración, viva en AGL, editable desde ambos.

## Datos (sql/171, AgroNoti)
- `agm_analisis_tipos` (codigo, nombre, activo, orden) — Extractor, Savia.
- `agm_analisis_elementos` (codigo, nombre, unidad, orden) — Ca, K, Na, NO3, pH, CE, P (catálogo; no columnas fijas en
  la pantalla, pero la muestra los guarda como columnas numéricas para filtrar y graficar rápido).
- `agm_analisis_ddt_plan` (variedad, ddt) y `agm_analisis_rangos` (tipo, elemento, ddt_desde, ddt_hasta, minimo,
  maximo) — publicados por AGL; `agm_analisis_config_cambios` = bitácora de cambios hechos en campo.
- `agm_analisis` (id uuid del cliente, tipo, turno_ciclo_id, fecha, ddt, ca, k, na, no3, ph, ce, p, observacion
  markdown, origen CAMPO|APPSHEET, id_appsheet, creado/editado/eliminado como en la 125). Rangos NO se guardan en la
  muestra: se evalúan contra la configuración vigente.
- `turno_lotes` gana `variedad` (AGL la publica con los lotes; el selector y el informe la usan).
- Funciones como Registros de parámetros (125/158): guardar, listar paginado por zona, editar (autor, encargado de zona o
  admin), eliminar lógico, exportar a AGL con huella sha256, confirmar, cargar AppSheet. **Retención (opción A elegida):**
  la muestra de un turno activo se queda en Supabase; se purga al «Terminar ciclo» y confirmada por AGL.
- Permisos (pantalla nueva `agrometricas_analisis`, sin roles fijos): `ver` (Seguimiento), `registrar` (Muestras),
  `ver_resultados` (Análisis de resultados e informe; solo zonas de la persona), `configurar`. Administrador por
  `fn_es_admin()`. No se concede a ningún rol: lo reparte el usuario.
- `fn_agm_analisis_seguimiento(p jsonb {tipo?, zonas?})` (sql/172, reemplaza la de `p_lunes date`): una sola consulta
  (laterales y joins, sin función por fila) → {hoy, temporada, tipo, tipo_nombre, tipos, filas:[{turno_ciclo_id, agl_id,
  turno, ciclo, zona_id, zona, fecha_siembra, lotes, variedad, ddt_actual, puede_registrar, celdas:[{ddt, fecha_plan,
  estado, muestra_id, fecha_muestra, ddt_muestra, valores}]}]}. En desarrollo: ~15 kB y ~150 ms.
- Regla de velocidad: un listado paginado sin función por fila; la evaluación contra rangos es un join (rango por
  tipo+elemento+tramo de DDT), no una función por muestra.

## AGL
- Bajada `data/agrometricas_analisis/AAAA-MM.parquet` (o JSON por mes, como parámetros) + `_estado` fuera de la huella.
- Configuración en `data/agrometricas_analisis/config.json`; «Publicar a campo» manda tipos, elementos, DDT plan y
  rangos; lee y aplica los cambios de campo primero.
- Vista con las mismas 4 pestañas y el mismo informe; muestra todas las temporadas (la pasada solo existe aquí).
- Importador: hoja «RegistroAnalisis» del Excel de AppSheet → formato nuevo (sin mín./máx.; turno enlazado como en
  `agrometricas_importar.py`, banderas si no enlaza). Temporada 2026-2027 se sube también a Supabase (como la 125).

## Quién hace qué (aclaración del usuario 2026-11-30)
- La ingeniera del laboratorio (y el usuario) ALIMENTAN el módulo: registran muestras y configuración.
- Los demás SOLO VEN (Seguimiento, Resultados, informe). El usuario da a cada persona el alcance: **sus zonas** o
  **todas** (casilla «Todas las zonas» que ya existe en Usuarios, `perfiles.todas_las_zonas`). Sin permiso de
  registrar no aparece ningún botón de Guardar/Editar/Eliminar.

## No metas
- Guardar mín./máx. en cada muestra. Gráficas fuera de la plataforma. Captura sin señal (la ingeniera registra con
  señal; si no hay, «Necesitas señal»). Fotos de laboratorio (se puede agregar después).

## Decisiones de Claude (corregibles)
- Observación técnica: editor sencillo con botones Negrita / Cursiva / Título / Lista que guarda markdown; se pinta con
  el lector propio del proyecto (`lib/manual/markdown.tsx`), sin librerías nuevas.
- «Hecho» en Seguimiento = muestra del mismo tipo dentro de ±3 días del DDT plan.
- Desviación en % respecto al límite más cercano; «sin referencia» si no hay rango para ese DDT.
- Responsables en el informe = el encargado del turno que trae AGL (estacionero / jefe de zona); si no hay, la persona
  del laboratorio que registró.
- Informe por impresión del navegador (como Registros y el Reporte de Trasplante), no un PDF generado.

## Orden de construcción
1. sql/171 + AGL publicar configuración/lotes con variedad. 2. Muestras + Configuración en AgroNoti. 3. Seguimiento.
4. Análisis de resultados + informe. 5. AGL: bajada, vista igual, importador AppSheet. 6. Pruebas Opus (réplica,
unitarias, clics 412 px claro/oscuro; AGL copia aislada). Producción con «pasa a producción»; AGL lo publica el usuario.

## Arreglos de producción (2026-11-30 noche, sql/173)
Lo que se vio en producción y cómo quedó (AgroNoti + AGL):
- **DDT plan**: el plan general quedó en `('*', 0)` (AGL guardaba la casilla vacía como 0). Ahora el DDT va de **1 a 200**
  (ni vacío ni 0) en la base (check), en AgroNoti (`ddtValido`) y en AGL (`validar_config`, `leerDdts`). El plan «*» nunca
  queda vacío: si se borra vuelve al estándar 24, 29, 35, 41, 45, 49, 55. La 173 repara: borra DDT < 1 y repone «*».
- **Variedad del turno**: `turno_lotes.variedad` estaba vacía en producción (AGL publicó antes de que la base la guardara y la
  huella por turno ya no cambiaba). AGL sube la versión de la huella (`VERSION_LOTES = "v2|"`): la próxima publicación manda
  todos los turnos una vez. «Sincronizar todo» y cada bajada de AgroMétricas ya llaman a `publicar_lotes`.
- **Responsable = el del TURNO** (cabecera.responsable de /TR02), nunca quien registró. Columna nullable
  `turnos_ciclo.responsable` (tabla de turnos existente, sin tablas paralelas); AGL la manda en `fn_agm_publicar_turno_lotes`
  (`p.turnos[].responsable`). La huella de «Terminar ciclo» (sql/102) no usa `turnos_ciclo`. Se expone en turnos, listar y
  seguimiento; Resultados e informe (app y AGL) dicen «Responsable del turno»; si falta, «—».
- **Variedades excluidas** (p. ej. Honeymoon): `agm_analisis_variedades_excluidas` (nombre del catálogo, como el DDT plan).
  Se eligen del catálogo (selector con búsqueda, única/múltiple) en Configuración de la app y de AGL; bitácora con objeto
  `variedad_excluida` ({variedad, excluida}); AGL manda (`config.json › variedades_excluidas`, la publica). Un turno cuya
  PRIMERA variedad está excluida no sale en Seguimiento, selector de Muestras, Resultados, informe ni listado.
- **Temporada**: el módulo ya no tiene selector propio. AgroNoti: siempre la temporada activa (`fn_agm_analisis_listar` la pone
  si no se pide). AGL: la temporada GLOBAL de la barra superior (`temporadaGlobal.js`); la 2025-2026 se ve eligiéndola arriba.
- **AGL manda en la configuración** (regla `campo_hasta`): «Guardar» con un cambio real fija `campo_hasta = ahora` (UTC);
  publicar lo sube a `leido_at`; solo se adoptan cambios de campo con `cambiado_en > campo_hasta`, comparando instantes con
  zona (no textos). En la base, `fn_agm_analisis_publicar_config` solo repone lo de campo posterior a `leido_at`. Así lo que
  AGL borra no reaparece y lo de campo posterior a la última edición de AGL sí se adopta.
- **AGL**: «Importar de AppSheet» pasa a Configuración › «Herramientas · una sola vez».
- **Regla permanente (UI)**: los íconos de ayuda y los tooltips no entran en el orden de Tab (`tabIndex={-1}`; AgroNoti
  `components/ui/Ayuda.tsx`, AGL `components/InfoDetalle.js`); guía `docs/guia-ui-ux.md` (h2) y aviso `ayuda-en-tab`.
- Orden en producción: **173 ANTES de publicar AGL** (si AGL publica lotes antes, la base ignora el responsable y la huella v2
  lo da por enviado).
