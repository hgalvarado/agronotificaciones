# Maquinaria: paridad de funciones AgroNotificaciones → AGL (2026-12-07)

> Auditoría de SOLO LECTURA. Pedido del usuario: «las funcionalidades de AgroNoti tienen que estar en AGL; si me toca modificar un registro lo pueda hacer desde ticket, horómetros o labores; no quiero perder ninguna funcionalidad».
> Estado de AGL leído de `C:\HENRYALVARADO2022\AGLGestion_App` (rama local `main`, commit `87bb7c4` + archivos sin commit: `backend/maquinaria_edicion.py`, `frontend/js/views/maquinariaEdicion.js`, cambios en `server.py`, `maquinaria*.js`). AgroNoti leído en rama `desarrollo` (`13d40db`).
> «Maquinaria» = Tickets, Horómetros y Labores de maquinaria (`/tickets`, `/horometros`, `/labores`). **No** es «Labores culturales» (`/labores-culturales`, ya está en `/LC01`). Emplasticado/Plan solo como referencia.
> Leyenda: ✅ ya está en /MQ01 · 🔧 en construcción (agente de edición, sql/209 + `maquinaria_edicion.py`, **sin commit en AGL**) · ❌ falta · ➖ no aplica en AGL · ⚠ distinto.

---

## 0. Resumen ejecutivo

- AGL hoy es **lectura + análisis + (en construcción) edición de lo existente**. Cubre bien: ver, filtrar, calidad de datos, continuidad/comparativo, plan de horas, fichas con enlaces, y (🔧) mover proceso / cerrar / reabrir / editar horómetro / editar labor y renglones / eliminar, con permisos planos propios, concurrencia optimista y bitácora.
- **Lo que hoy NO podría hacer el usuario en AGL (y sí en AgroNoti)**: crear un ticket; agregar un horómetro o una labor a un ticket existente; duplicar horómetro/labor; importar el detalle de un ticket desde Excel y el histórico; **exportar para SAP (las 2 hojas que hoy se pegan al libro del mes)**; editar la fecha del ticket; editar en celda y en masa (horómetros: equipo, HI, HF, turno, operador, horas hombre, comentario; labores: lote, tarea, ciclo, mz, etapa, proveedores, horas notificadas); cambiar la temporada de varias líneas; separar una línea de lote del registro; contadores de equipo (cambio de tablero); costos y tarifas (editar); horas sin notificar (filtro); aviso de horómetro repetido/traslape/operador sugerido al capturar; notificaciones de ticket cerrado/a revisión/reabierto; reporte imprimible público; auditoría `log_auditoria` visible.
- **Pendiente de decisión del usuario**: si AGL debe poder CREAR tickets/horómetros/labores (recomendación §3: sí, pero solo como «corregir/completar» —agregar a ticket existente y ticket histórico—, no como captura diaria).
- **Falta verificar (yo no pude)**: que lo 🔧 funcione con clics y contra la base real (solo leí código y la prueba con RPC simulada `pruebas/prueba_maquinaria_edicion.py`, que no ejecuté); las políticas RLS exactas de cada tabla; el catálogo completo de acciones de la matriz de permisos en la base real.

---

## 1. INVENTARIO DE AGRONOTIFICACIONES

Convenciones: «Permiso» = `pantalla:acción` de la matriz (tabla de permisos de la base, evaluada con `canExecuteAction`/`fn_tiene_permiso`; nunca por nombre de rol). Cada acción se evalúa con tres ejes: acción concedida, **alcance** (dueño / zona / todo) y **condición** (proceso, estado del ticket). La base vuelve a validar con RLS y funciones `security definer`.

### 1.1 Tickets (`/tickets`, `/tickets/[ticketId]`)

| ID | Función | Dónde (archivo) | Quién / permiso | Tablas / funciones |
|---|---|---|---|---|
| T01 | Lista «Recientes» agrupada por día (mes en curso; en cambio de mes mínimo 10 días), «Ver anteriores», búsqueda en todo el historial | `components/ticket/ListaTickets.tsx`, `TicketsRecientes.tsx`, `ArbolTickets.tsx`, `lib/tickets/repositorio.ts` | `tickets:ver`; ver ajenos = `tickets:ver_todo` / zona | `tickets`, `fn_tickets_pagina`, `fn_tickets_resumen`, `fn_tickets_capturadores`, `fn_ve_ticket` |
| T02 | Filtros: Mes, Capturó, Proceso, Estado; se **recuerdan por usuario** (`useMemoria`) | `FiltrosTickets.tsx` | `tickets:ver` | `fn_tickets_capturadores` |
| T03 | «Mi trabajo»: jornada de hoy/ayer, tickets abiertos sin cerrar en 0 Registrado, «ya cerraste esta jornada» | `MiTrabajo.tsx` | capturador (`tickets:ver` + dueño) | `tickets`, `horometros(count)` |
| T04 | **Crear ticket** (fecha de la jornada = ayer por omisión, tope hoy; dueño = otra persona si tiene permiso; código `generarCodigoTicket`; aviso de jornada histórica; **un ticket «Registrando» por persona y día**: si existe, lleva a ese) | `NuevoTicketModal.tsx` | `tickets:crear` (+ alcance para elegir otro dueño) | `tickets`, `fn_un_ticket_registrando_por_dia` (sql/86), `fn_dueno_ticket` |
| T05 | **Editar ticket**: fecha y estado Activo/Inactivo (la fecha se propaga a horómetros y labores) | `AccionesTicket.tsx` (`EditarTicketModal`) | `tickets:editar` con condición de proceso (0 Registrado; en Revisando+ solo con «Editar en revisión») | `tickets`, `fn_propagar_fecha_ticket` |
| T06 | **Cerrar / Reabrir** ticket (reabrir se pregunta como «¿podría editarlo si estuviera abierto?») | `AccionesTicket.tsx` | `tickets:editar` | `cerrar_ticket`, `reabrir_ticket` (sql/89, definer) |
| T07 | **Eliminar ticket**: vacío o «con registros» (equipos y labores en cascada); individual y en masa | `AccionesTicket.tsx`, `ListaTickets.tsx` (`eliminarEnMasa`) | `tickets:eliminar` + `tickets:eliminar_con_contenido` si tiene equipos | `tickets` (delete), `fn_ticket_eliminar_solo_vacio` (sql/90) |
| T08 | **Flujo de proceso** 0 Registrado → 1 Revisando → 2 Pendiente Aprobación → 3 Notificado: barra de 4 pasos en el detalle, «→ siguiente» en cada fila, selección por paso («Todos en 1 · Revisando»), por día y «Todos los visibles»; confirmación solo para Notificado | `ProcesoTicketBarra.tsx`, `BotonesProceso.tsx`, `ListaTickets.tsx`, `lib/tickets/proceso.ts` | **`tickets:mover_proceso`** (da Torre de Control y Digitador Análisis en la config actual) + llave extra `aprobar` para destino 2 y `notificar` para destino 3; alcance sobre el dueño; Notificado es solo lectura para todos | `cambiar_proceso_ticket`, `actualizar_tickets_masivo(p_ticket_ids, p_estado, p_proceso)` |
| T09 | **Cambiar proceso/estado en lote** («Activar o cerrar N tickets»; `ProcesoEnLote` en /horometros y /labores: «Pasar sus N tickets a…» con los tickets de las líneas marcadas) | `ListaTickets.tsx` (modal), `ProcesoEnLote.tsx` | igual T08 | `actualizar_tickets_masivo` |
| T10 | Modo «Varios»: selección múltiple de tickets con acciones en masa decididas ticket por ticket (aviso de «lo que tu permiso no alcanza») | `ListaTickets.tsx` | por ticket según permiso | — |
| T11 | Detalle de ticket: datos, horómetros del ticket (tabla con «Duplicar» y «Eliminar»), labores del ticket (tabla con duplicar/eliminar), «Agregar equipo» (botón fijo en teléfono), volver al ticket | `tickets/[ticketId]/page.tsx`, `TablaHorometros.tsx`, `registro/TablaRegistros.tsx`, `VolverAlTicket.tsx` | `horometros:crear/editar/eliminar`, `labores:editar/eliminar` evaluados contra proceso/estado del ticket (`puedeEnTicket`) | `horometros`, `registros`, `registro_detalle` |
| T12 | **Importar detalle del ticket desde Excel/CSV/texto pegado** (plantilla **por ticket** con listas desplegables de equipos, operadores, labores, tareas SAP, implementos, lotes, proveedores, implementos físicos; valida columnas obligatorias; ignora columnas desconocidas) | `ImportarDetalleTicket.tsx`, `BotonImportarDetalle.tsx`, `lib/hojas.ts` | `horometros:importar` (condición de proceso) | `fn_importar_detalle_ticket` |
| T13 | Avisos de tickets (campana): ticket cerrado / a revisión / reabierto | `components/ui/CampanaNotificaciones.tsx` | quien deba ser avisado | `notificaciones`, `fn_notificar_ticket`, `fn_notificaciones_pendientes`, `fn_marcar_notificaciones_leidas` (sql/11) |
| T14 | «Dueño del ticket» y alcance: el capturador solo ve lo suyo; ver más = `ver_todo`; por zona (`fn_ve_zona`) | RLS + `lib/permisos/clientABAC.ts` | matriz | `fn_ve_ticket`, `fn_ve_horometro`, `fn_ve_registro`, `fn_dueno_ticket`, `fn_dueno_registro` |
| T15 | Precarga de /tickets, /horometros, /labores desde el menú (carga inmediata) y actualización silenciosa con Realtime | `AppShell`, `lib/datos/useConsultaViva`, `useAvisosCambios` | — | Realtime |

### 1.2 Horómetros (`/horometros`, formularios dentro del ticket)

| ID | Función | Dónde | Quién / permiso | Tablas / funciones |
|---|---|---|---|---|
| H01 | **Crear horómetro** (fecha del ticket, turno Diurno/Nocturno, equipo, operador, HI, HF, horas hombre —8 por omisión—, comentarios); vista previa de horas máquina en vivo | `components/horometro/HorometroForm.tsx`, `tickets/[ticketId]/horometros/nuevo` | `horometros:crear` (ticket abierto y en 0) | `horometros` (insert; trigger calcula `horas_maquina`) |
| H02 | **Validación de captura** (función pura): equipo obligatorio; HI y HF números (acepta coma); HI ≥ 0; HF ≥ HI; horas hombre > 0 y ≤ 24 | `lib/horometro/validacion.ts` (`validarHorometro`, `validarHorasHombre`) | todos | también reglas en base |
| H03 | **Continuidad al capturar**: al elegir el equipo propone el HI desde la última lectura final anterior a la FECHA del ticket (y turno); avisa sin bloquear si no sigue la secuencia («+N») | `HorometroForm.tsx`, `lib/horometro/repositorioLectura.ts` | todos | `fn_ultima_lectura_equipo` (sql/85) |
| H04 | **Operador sugerido** (último que manejó el equipo; no pisa elección manual; muestra desde cuándo) | `HorometroForm.tsx`, `repositorioSugerencia.ts` | todos | `fn_ultimo_operador_equipo` (sql/33) |
| H05 | **Registro repetido / traslape**: mismo equipo y día con las MISMAS lecturas (HI y HF) frena; salidas «Agregar labores a ese registro» o «Reportar horómetro malo y guardar» (marca `[Horómetro malo]` en el comentario); traslape de rangos solo avisa | `lib/horometro/repetido.ts`, `repositorioMismoDia.ts`, `HorometroForm.tsx` | todos | `fn_horometros_mismo_dia` (sql/88) |
| H06 | **Crear equipo u operador nuevo desde el formulario** (alta rápida, no se pierde lo escrito) | `HorometroForm.tsx` | permiso de catálogos | `equipos`, `operadores` |
| H07 | **Editar horómetro** (formulario completo) | `tickets/.../horometros/[id]/editar`, `HorometroForm.tsx` | `horometros:editar` (+ proceso/estado del ticket) | `horometros`; auditoría campo por campo |
| H08 | **Duplicar horómetro** | `TablaHorometros.tsx` | `horometros:crear` | `duplicar_horometro` |
| H09 | **Eliminar horómetro** (arrastra sus labores) individual y en masa | `TablaHorometros.tsx`, `ControlHorometros.tsx` | `horometros:eliminar` | `horometros` (delete) |
| H10 | **Reparto de horas** HF−HI entre labores y líneas: la suma por horómetro = lo que marcó; se re-reparte al cambiar horómetro, área o borrar línea | triggers en base | automático | `fn_prorratear_horas_horometro`, `fn_reprorratear_al_cambiar_horometro / _area / _al_borrar_linea` (sql/25, 34, 42) |
| H11 | **Vista de control /horometros**: tarjetas Registros / Horas máquina / **Con desfase** (+h de hueco) / **Horas sin notificar** (jornadas sin labores) / **Horómetro malo** (con equipos reportados), las 3 últimas son filtros rápidos; rango de fechas recordado; filtros por equipo, familia, proceso, operador, turno, etc. | `ControlHorometros.tsx`, `PanelFiltros`, `SelectorMultiple` | `horometros:ver` | `v_horometros_control`, `v_labores_control` |
| H12 | **Columnas del Data Grid** Fecha, Equipo, Familia, HI, HF, Turno, Ticket (enlace), Proceso, Operador, Horas, Labores (ver), H. hombre, Comentario, Capturó, Contador (si hay), **Comparativo** (HI de hoy − último HF anterior del mismo equipo, orden diurno antes que nocturno / secuencial, contador por vigencia) | `ControlHorometros.tsx` | `horometros:ver` | `v_horometros_control` (sql/38, 87) |
| H13 | **Edición inline** de equipo, HI, HF, turno, operador, horas hombre, comentario (valida igual; la celda vuelve a su valor si falla) | `ControlHorometros.tsx` (`guardarCelda`) | `horometros:editar` por fila | `horometros` (update) |
| H14 | **Edición en masa** (modal «Elige al menos un campo que cambiar») y **eliminación en masa** | `EditarHorometrosModal.tsx`, `ControlHorometros.tsx` | `horometros:editar / eliminar` | `horometros` (update/delete `in id`) |
| H15 | **Cambiar proceso de los tickets de las líneas marcadas** (`ProcesoEnLote`) | `ControlHorometros.tsx` | T08 | `actualizar_tickets_masivo` |
| H16 | **Exportar a Excel** (grid) y **Exportar para SAP** en UN libro con hojas Horómetros y Labores de lo que la tabla muestra; engranaje para activar/ordenar columnas por hoja (guardado en el navegador) | `ControlHorometros.tsx`, `ui/BotonExportarSap.tsx`, `lib/sap/exportacion.ts`, `lib/sap/columnas.ts` | `horometros:ver` (exportar) | lee `v_horometros_control` + `v_labores_control` |
| H17 | Auditoría de cambios de horómetros (valor anterior/nuevo, quién) | trigger `trg_audit_horometros` | automático | `log_auditoria` (sql/01) |
| H18 | Contador del equipo (cambio de tablero): el contador de cada fila se deduce de su fecha contra el historial; la fila que estrena contador no se compara | `lib/contadores/*`, columna «Contador» | ver abajo A04 | `contadores_equipo`, `v_contadores_equipo`, `fn_sincronizar_contador_equipo` (sql/38) |

### 1.3 Labores de maquinaria (`/labores`, formularios dentro del horómetro)

| ID | Función | Dónde | Quién / permiso | Tablas / funciones |
|---|---|---|---|---|
| L01 | **Crear labor** dentro de un horómetro: labor (con alta rápida si no existe), **tarea SAP a liquidar** (filtrada por la labor), **código físico del implemento** (completa el implemento), implemento, **etapa del plan** (obligatoria en Emplasticado), **horas de esta labor** (tope = horas del horómetro menos lo ya repartido), temporada (para alcanzar lotes de la anterior), **ciclo** (por lote o fijo), lotes con **área (mz) por línea**, lote partido en varias líneas (cada una con su proveedor de plástico y de manguera según la labor), «con moto», comentarios; «Guardar y agregar otra» | `registro/RegistroForm.tsx`, `DatosLote.tsx`, `tickets/.../registros/nuevo` | `labores:crear` (vía `puedeEnTicket`) | `registros`, `registro_detalle`; `fn_validar_horas_notificadas` (sql/14) |
| L02 | **Validaciones de captura**: horas no superan las del horómetro; Emplasticado: etapa y proveedor de plástico obligatorios (también trigger `trg_exigir_etapa_y_plastico`, sql/208); lote partido exige mz en cada línea; ciclo | `RegistroForm.tsx` (`validar`) + base | todos | sql/208 |
| L03 | **Editar labor** (modal con horómetro + labor + línea) | `registro/EditarLaborModal.tsx`, `.../registros/[id]/editar` | `labores:editar` | `registros`, `registro_detalle`, `horometros` |
| L04 | **Duplicar labor** | `TablaRegistros.tsx` | `labores:crear` | `duplicar_registro` (sql/03) |
| L05 | **Eliminar labor** completa o **línea(s)** de lote (si se borran todas las líneas, se borra la labor; re-reparte horas) | `TablaRegistros.tsx`, `ControlLabores.tsx` | `labores:eliminar` | `fn_eliminar_labor` (sql/12), `fn_reprorratear_al_borrar_linea` |
| L06 | **Vista de control /labores** (una fila = una línea de lote): columnas Fecha, Zona, Lote, UT, Tarea, Labor, Categoría, Ciclo, Mz, Equipo, H. máquina, **H. notificadas**, Puesto, Oper., Código impl., Implemento, Oper. impl., Operador, Turno, Ticket, Proceso, Etapa, Prov. plástico, Prov. manguera, Comentarios, Capturó, Temporada; filtros Zona/Labor/Lote/Ciclo/Equipo/Turno/Proceso/Temporada y rango de fechas; se recuerdan por usuario | `ControlLabores.tsx` | `labores:ver` | `v_labores_control` |
| L07 | **Edición inline por línea**: lote, tarea, labor, ciclo, mz, equipo, código implemento, etapa, proveedores, comentarios… Una línea editada de un registro con varios lotes **se separa del ticket** (los demás lotes quedan como estaban) | `ControlLabores.tsx` (`guardarCelda`) | `labores:editar` por fila | `fn_editar_linea_labor` (sql/31) |
| L08 | **Horas notificadas puestas a mano** por línea: el reparto ya no la toca y re-reparte el resto; vaciar vuelve al automático | `ControlLabores.tsx` | `labores:editar` | `fn_horas_de_linea` (sql/42) |
| L09 | **Edición en masa** de líneas (una llamada por línea) y **eliminación en masa** | `ControlLabores.tsx` | `labores:editar / eliminar` | `fn_editar_linea_labor`, `fn_eliminar_labor` |
| L10 | **Cambiar la temporada de las líneas marcadas** (reasigna el lote a su equivalente en otra temporada; informa movidos / sin cambio / faltantes) | `ControlLabores.tsx` (`reasignarTemporada`) | `labores:editar` + temporadas > 1 | `fn_reasignar_temporada_detalle` (sql/17) |
| L11 | **Exportar Excel y SAP** de labores (mismo libro que H16) | `ControlLabores.tsx` | `labores:ver` | `v_labores_control` |
| L12 | Panel de labores de un horómetro («Labores» en cada fila) | `PanelLaboresHorometro.tsx` | `labores:ver` | `registros`, `registro_detalle` |
| L13 | **Vinculaciones del catálogo de labores** (labor ↔ tareas SAP, implementos, implementos físicos, usa proveedor plástico/manguera) | `admin/VinculacionLabores.tsx` (`/admin/labores`) | `permisos`/catálogos | `labores_tareas`, `labores_implementos`, `labores_implementos_fisicos` |
| L14 | Plan de mecanización por proceso (`planes`): ver plan contra hecho, importar plan, imprimir reporte (**Emplasticado: solo referencia**; sql/207–208 y AGL `/EM01` los lleva otro agente) | `app/(app)/plan`, `components/plan/*` | `plan:*` | `planes`, `fn_avance_plan_por_labor`, `fn_plan_publicar` (sql/208) |

### 1.4 Costos, tarifas, reportes

| ID | Función | Dónde | Quién / permiso | Tablas / funciones |
|---|---|---|---|---|
| R01 | **Tarifas por puesto de trabajo** (costo por hora, moneda, vigente desde/hasta; cerrar la anterior; importar Excel de tarifas) | `admin/GestionTarifas.tsx` (`/admin/tarifas`) | admin / permiso de tarifas | `tarifas_puesto`, `fn_cerrar_tarifa_anterior`, `fn_tarifa_vigente`, `fn_tarifa_puesto`, `fn_tarifa_equipo_dia`, `fn_tasa_de_temporada` |
| R02 | **Costo de una labor = DOS líneas** (tractor + implemento) con horas notificadas × tarifa; costo por ticket, por categoría, por lote | base | — | `fn_costo_ticket`, `fn_costo_hora_puesto`, `fn_costos_por_categoria`, `v_costos_labores` (sql/11, 164 sin función por fila) |
| R03 | Pantallas **Costos** y **Avance** (fueron retiradas de la UI en el bloque 1l; queda `lib/tablero/*` sin pantalla) | — | — | `fn_tablero_por_lote` |
| R04 | **Reporte público de notificación de maquinaria** (sin login, imprimible horizontal, filtros por fecha, tabla de horómetros + detalle por labor, espacio de firma del notificador) | `app/reporte-maquinaria/page.tsx`, `components/reporte-maquinaria/*`, `lib/reporte-maquinaria/*` | enlace público; se configura en `/admin/reporte-publico` | `fn_reporte_maquinaria_horometros / _detalle / _filtros`, `fn_reporte_publico_config`, `reporte_publico_config` |
| R05 | **Exportación para SAP** (detalle de columnas en §3.A) | `lib/sap/exportacion.ts` | H16/L11 | — |
| R06 | Dashboard/KPI de maquinaria en AgroNoti | no existe pantalla (solo `lib/tablero`) | — | — |

### 1.5 Administración que toca maquinaria

| ID | Función | Dónde | Quién | Tablas |
|---|---|---|---|---|
| A01 | **Catálogos** de maquinaria (Equipos, Familias, Implementos, Códigos de implemento, Operadores, Labores…): alta, edición inline/masa, importar Excel con listas; Equipos y Familias ya «administradoEn» AGL (`/TL04`, `/PT01`) = solo lectura en AgroNoti | `admin/catalogos`, `components/catalogos/*` | `catalogos:*` | `equipos`, `familias_equipo`, `implementos`, `implementos_fisicos`, `operadores`, `labores`, `puestos_trabajo`… |
| A02 | **Importador histórico** (ticket + horómetros + labores completos con la agrupación correcta: llave horómetro = ticket+equipo+turno+HI+HF+operador) | `admin/ImportarHistorico.tsx` (`/admin/historico`) | admin | `fn_importar_historico` (sql/20) |
| A03 | **Lotes por temporada** (importar lotes, clonar de temporada, quitar lote) | `admin/LotesTemporada.tsx`, `ImportarLotes.tsx` | admin | `lotes_temporada`, `fn_clonar_lotes_temporada`, `fn_quitar_lote_de_temporada`, `fn_unica_temporada_activa` |
| A04 | **Contadores de equipo**: registrar cambio de tablero (equipo, contador anterior/nuevo, inicio/fin de vigencia, sin traslape), editar período, eliminar | `admin/GestionContadores.tsx` (`/admin/contadores`), `lib/contadores/*` | admin | `contadores_equipo`, `fn_cambiar_contador`, `fn_contador_sin_traslape` |
| A05 | **Permisos y usuarios** (matriz por pantalla, alcance por zona/dueño, varios roles por persona, delegación) | `admin/permisos`, `admin/usuarios` | admin / jefes de zona | `permisos`, `perfiles`, `seguridad.*` |
| A06 | **Bitácora de errores / salud** | `admin/errores` | admin | `registro_errores` |

### 1.6 Transversales

| ID | Función | Dónde |
|---|---|---|
| X01 | **Data Grid estándar** de AgroNoti: filtros (texto, checkboxes, rango de fechas), orden, agrupar, selección múltiple, edición inline, totales, exportar Excel, persistencia por usuario (`memoria`) | `components/ui/DataGrid.tsx` |
| X02 | **Captura móvil/PWA**: botones ≥44 px, «Mi trabajo», botón fijo «Agregar equipo», tema claro/oscuro, operable con teclado. **Tickets/horómetros/labores de maquinaria NO tienen cola sin señal** (solo Fertirriego, Motores, Inyección, Parámetros y Labores culturales la tienen; verificado por ausencia de cola en `lib/tickets` y `lib/horometro`) |  |
| X03 | **Zona horaria**: todas las fechas/horas en America/Tegucigalpa (UTC-6) (`lib/fechas`) |  |
| X04 | **Ayuda**: textos `ayuda=` en cada campo (p. ej. «Viene puesta la de ayer…», «Si la labor no está en la lista, créala aquí mismo»), «¿Cómo se usa?» general, manuales en `docs/manuales/` |  |
| X05 | **Auditoría**: `log_auditoria` (verificado el trigger de horómetros; otras tablas NO verificado) y `registro_errores`; la edición desde AGL agrega `maq_agl_operaciones` (sql/209) |  |

---

## 2. MATRIZ DE PARIDAD (estado en AGL hoy)

AGL = `/MQ01` (pestañas Resumen · Uso y plan de horas · Tickets · Horómetros · Labores · Catálogos · Historial de cambios). Los permisos de AGL son **planos y propios** (decisión del usuario): `maquinaria` (ver), `maquinaria_tickets_edicion`, `maquinaria_horometros_edicion`, `maquinaria_labores_edicion` (cada uno con Modificar/Eliminar) y `maquinaria_notificado`.

### 2.1 Tickets

| ID | Estado | Detalle |
|---|---|---|
| T01 | ⚠ | Lista en DataGrid de AGL con filtros globales (fecha desde/hasta, equipo, familia, operador, departamento, estado, proceso, calidad) y agrupar/ordenar; **no** agrupa por día ni tiene «Mi trabajo». Todo el histórico bajado (no hay ventana todavía). Búsqueda en grid. |
| T02 | ✅ | Barra de filtros global, recordada por usuario (`mq01_*` en localStorage). Falta filtro por «Capturó» como filtro global (sí está como columna «Registró»; usable con filtro de columna). |
| T03 | ➖ | «Mi trabajo» es del capturador móvil. |
| T04 | ❌ | AGL no crea tickets (ver §3, B-03). |
| T05 | ⚠ | 🔧 Cerrar/reabrir sí; **editar la fecha del ticket NO** (el formulario solo cambia proceso/estado; `fn_maq_agl_tickets_mover` solo mueve proceso/estado). |
| T06 | 🔧 | `fn_maq_agl_tickets_mover` (estado ABIERTO/CERRADO) + botón «Cerrar/Reabrir ticket» en la ficha y acciones masivas de la tabla. |
| T07 | 🔧 | `fn_maq_agl_eliminar` tipo `ticket` (pide `con_contenido` si tiene equipos; copia en bitácora). En la tabla solo de a uno (a propósito). Eliminar masivo ❌. |
| T08 | ⚠ | 🔧 Barra de pasos en la ficha («Cambiar proceso») y «→ proceso» en acciones masivas. **Diferencias**: AGL usa UN permiso (`maquinaria_tickets_edicion:Modificar`) en vez de `mover_proceso` + llaves `aprobar`/`notificar` por destino; Notificado exige `maquinaria_notificado`. No hay alcance por dueño/zona. Confirmación para Notificado: sí (diálogo «peligro»). |
| T09 | 🔧 | Mover en lote desde la tabla de Tickets (selección múltiple). **«Pasar los tickets de las líneas marcadas»** desde Horómetros/Labores (`ProcesoEnLote`) ❌: las tablas de Horómetros/Labores de AGL no tienen esa acción masiva. |
| T10 | ⚠ | Selección múltiple de filas en el DataGrid sí; el aviso «tu permiso no alcanza a N tickets» no existe: el resultado por ticket se muestra al terminar (`resultados` ok/error). |
| T11 | ⚠ | Ficha lateral con horómetros y labores del ticket y enlaces (✅). Sin «Agregar equipo», sin duplicar, sin «volver al ticket» como flujo de captura. |
| T12 | ❌ | No hay importación de detalle ni plantilla Excel de maquinaria en AGL (sí hay plantilla del **plan de horas**: `maquinaria_plan.py`). |
| T13 | ❌ | No se baja `notificaciones` ni hay avisos de ticket en AGL (el aviso al capturador seguiría saliendo en AgroNoti solo si el cambio de AGL dispara `fn_notificar_ticket`; **no verificado** si `fn_maq_agl_tickets_mover` lo llama). |
| T14 | ⚠ | AGL no filtra por dueño ni por zona del usuario (permiso único `maquinaria`: ve todo o nada). |
| T15 | ✅ | `precalentar()` en memoria, sincronizador único cada 15 min y botón; refresco por canal `maquinaria`. |

### 2.2 Horómetros

| ID | Estado | Detalle |
|---|---|---|
| H01 | ❌ | AGL no crea horómetros. |
| H02 | ⚠ | 🔧 La función de edición replica las reglas (HF ≥ HI, horas hombre >0 y ≤24, equipo/operador existentes) y el formulario valida que no esté vacío. La validación de **coma decimal** y mensajes por campo no está igual. |
| H03 | ❌ | El formulario de edición no propone HI ni muestra «sigue la secuencia / +N»; solo avisa después de guardar (`avisos` de `fn_maq_agl_horometro_editar`: «No sigue la secuencia…»). La **ficha** sí muestra lectura anterior/siguiente y la diferencia. |
| H04 | ❌ | Sin operador sugerido (no aplica al editar; sí aplicaría al crear). |
| H05 | ⚠ | Detección de «Lectura repetida» como calidad de datos (`duplicado`) ✅; no hay frenado ni «Reportar horómetro malo y guardar» (captura). El filtro «Horómetro malo» ✅ (calidad `malo`). |
| H06 | ❌ | Alta de equipo/operador: en AGL se hace en `/TL04` (equipos) y catálogos de maquinaria (🔧 otro agente); operadores aún no. |
| H07 | 🔧 | `fn_maq_agl_horometro_editar`: equipo, turno, HI, HF, operador, comentario, horas hombre; recalcula y re-reparte; avisos; concurrencia optimista. |
| H08 | ❌ | Duplicar. |
| H09 | 🔧 | `fn_maq_agl_eliminar` tipo `horometro` (con labores). |
| H10 | ✅ | Lo hace la base (la función llama `fn_prorratear_horas_horometro`); AGL solo recibe las filas ya cambiadas. |
| H11 | ⚠ | KPI y tarjetas en Resumen con clic a filtro: ✅ «Problemas de datos» (calidad), «con desfase» = calidad `hueco/retroceso/error_captura`, ✅ «Horómetro malo». ❌ **«Horas sin notificar / jornadas sin labores»** como filtro rápido (la regla `labores_no_cuadran`/`sin_horometros` es parecida pero no igual). |
| H12 | ⚠ | Columnas: Fecha, Equipo, Turno, HI, HF, Horas, **Continuidad**, **Diferencia vs final anterior**, Operador, Ticket, Proceso, Familia, Problemas, Horas hombre, Comentario ✅. Falta **columna Contador**, **Capturó**, **cantidad de labores** y «ver labores». La regla de continuidad es la **de Torre de Control** (mismo día manda la lectura, dedazo aislado) ⚠ distinta del `comparativo` SQL por contador de AgroNoti (AGL no usa `contadores_equipo` para cortar la cadena: **no verificado** que un cambio de contador no salga como «error de captura»). |
| H13 | ❌ | Edición inline en las tablas de AGL: no configurada (el DataGrid de AGL la soporta; la edición va por modal). |
| H14 | ❌ | Edición en masa de horómetros. |
| H15 | ❌ | Ver T09. |
| H16 | ❌ | **Exportar para SAP** no existe en AGL. Exportar Excel genérico de la tabla ✅ (DataGrid, con permiso `exportar`). |
| H17 | ⚠ | AGL guarda bitácora local (`bitacora_ediciones.json`) y la base `maq_agl_operaciones` + `log_auditoria` («AGL <usuario>»); **no se baja `log_auditoria`** ni se ve la historia de un horómetro de la app. La pestaña «Historial de cambios» muestra solo lo hecho desde AGL. |
| H18 | ⚠ | `contadores_equipo` se baja (tabla en `TABLAS_CON_ID`) pero **no hay pantalla** ni se muestra; `contador_sap` solo como columna de Catálogo de equipos. |

### 2.3 Labores

| ID | Estado | Detalle |
|---|---|---|
| L01 | ❌ | Crear labor. |
| L02 | ⚠ | La base conserva `trg_exigir_etapa_y_plastico` y `fn_validar_horas_notificadas`, así que **una edición desde AGL no puede romper esas reglas** (rechaza con mensaje). El formulario de AGL no avisa antes. |
| L03 | 🔧 | `fn_maq_agl_labor_editar` (en sitio, conserva ids) con formulario: labor, tarea SAP, código físico, horas notificadas, comentarios y renglones (lote, ciclo, etapa, mz). ⚠ **Campos que la función acepta pero el formulario NO muestra**: implemento, `con_moto`, proveedor de plástico, proveedor de manguera, comentario por renglón, horas por renglón (`horas_maquina`/`horas_manual`). Sin ellos no se puede corregir un Emplasticado (etapa/plástico). |
| L04 | ❌ | Duplicar labor. |
| L05 | 🔧 | `fn_maq_agl_eliminar` tipos `registro` y `detalle` (no deja quitar el único renglón; re-reparte). |
| L06 | ⚠ | Tabla Labores: Fecha, Labor, Categoría, Equipo, Implemento, Lotes (UT), Avance, Horas máquina, Operador, Ticket, Proceso, Tarea, Familia, Comentarios ✅. Faltan columnas de línea: **ciclo, etapa, proveedores, horas notificadas por línea, puesto/operación del equipo e implemento, zona, temporada, turno, capturó**. La tabla es **una fila por labor** (lotes concatenados), no una fila por línea de lote como `/labores` de AgroNoti. |
| L07 | ❌ | Edición inline por línea y separación de línea. (El modal edita el registro completo y los renglones: cubre el efecto pero no la «separación».) |
| L08 | ⚠ | Horas notificadas del registro ✅ (campo en el modal); **horas por línea a mano (`fn_horas_de_linea`)** ❌ (la función SQL acepta `horas_manual` por renglón; falta UI). |
| L09 | ❌ | Edición/eliminación en masa de líneas. |
| L10 | ❌ | Cambiar temporada de líneas (`fn_reasignar_temporada_detalle`). Se puede lograr cambiando el lote del renglón uno por uno. |
| L11 | ❌ | Exportar SAP (ver H16). |
| L12 | ✅ | Ficha del horómetro con «Labores de esta lectura». |
| L13 | ⚠ | Vínculos labor↔tarea/implemento se ven en Catálogo «Labores» (solo lectura). Edición en AGL: marco de catálogos (otro agente, `catalogos_maquinaria.py`: hoy departamentos, puestos+familias, equipos). Labores/implementos/operadores/tarifas aún no. |
| L14 | ✅ ref. | `maquinaria_plan.py` (plan de horas) ✅; Emplasticado `/EM01` en construcción por otro agente. |

### 2.4 Costos, reportes, administración, transversales

| ID | Estado | Detalle |
|---|---|---|
| R01 | ⚠ | Tarifas visibles en Catálogos (solo lectura). Editarlas, cerrar la anterior e importar Excel: ❌ (en AgroNoti es admin; en AGL falta catálogo «tarifas» en el marco de publicación). |
| R02 | ❌ | AGL no calcula costo de maquinaria (horas notificadas × tarifa por las 2 líneas). Existe el costo en SQL (`fn_costo_ticket`, `v_costos_labores`) pero `v_costos_labores` no se baja. |
| R03 | ➖ | La pantalla ya no existe en AgroNoti. |
| R04 | ❌ | Reporte público imprimible con firma: no está en AGL (AGL es escritorio; el reporte público sigue siendo útil para quien notifica). Decidir si se conserva en AgroNoti. |
| R05 | ❌ | Ver H16. |
| R06 | ✅ | AGL ya supera a AgroNoti aquí (Resumen, tendencias, rendimiento, uso y plan). |
| A01 | ⚠ | Catálogos: Equipos, Operadores, Labores, Implementos, Puestos, Tarifas, Lotes visibles (solo lectura). Publicación a campo hoy solo departamentos/puestos/familias/equipos (🔧 otro agente). Falta: operadores, labores (+vínculos), implementos y físicos, tarifas, proveedores. |
| A02 | ❌ | Importación histórica. |
| A03 | ➖ | Lotes por temporada son de AGL (Plan de Siembra/Trasplante) y ya se publican (sql/202 para labores culturales; sql/105). |
| A04 | ❌ | Contadores (ver H18). |
| A05 | ⚠ | AGL tiene sus permisos planos (`/SE01`); no hay alcance por zona. Los roles de AgroNoti no se leen. |
| A06 | ➖ | Es de campo. |
| X01 | ⚠ | DataGrid de AGL: filtros, orden, agrupar, selección múltiple, totales, exportar, persistencia, doble clic = ficha. Inline y masa **disponibles en el componente pero no usados** en /MQ01. |
| X02 | ➖ | AGL es solo escritorio. Sin señal: AGL es «solo con internet» (error claro y no cambia nada; decisión documentada en el docstring de `maquinaria_edicion.py`). |
| X03 | ✅ | Fechas de campo ya son del día; marcas de tiempo se muestran en UTC-6 (`cuando`). |
| X04 | ❌ | Ayuda contextual (`ayuda=`) y manual de Maquinaria en AGL: no hay (solo textos de aviso en formularios). |
| X05 | ⚠ | Ver H17. |

---

## 3. BRECHAS PRIORIZADAS (qué falta y cómo construirlo)

### 3.A Exportación SAP (ALTO: hoy es el uso diario del usuario)

Hoy se exporta desde `/horometros` y `/labores` un libro con **dos hojas** que se pega al libro mensual («documento eliminado 2026-12-12 (ver git)»). AGL debe producir **exactamente las mismas columnas y filas**:

- **Hoja «Labores»**, columnas en este orden: `Fecha · Ticket · Ubicación Técnica · Tarea · Operación · Equipo · Horas Notificadas · Labor · Ciclo`. **Dos filas por línea de lote**: la operación del tractor (`operacion_equipo`, 4 dígitos con ceros: 0050) y la del implemento (`operacion_implemento`, 0300), con **el mismo equipo (el del horómetro) y las mismas horas de la línea**; la fila del implemento se omite si no hay implemento. `Ubicación Técnica` y `Tarea` van **solo con el código** (corta en `·`, `—`, `–`, `|` o `/`; respeta el guion corto de `1002-110`). Horas = `horas_linea` (prorrateada) → `horas_costeadas` → `horas_maquina`.
- **Hoja «Horómetros»**: `Fecha · Equipo · Horómetro Inicial · Horómetro Final · Turno · Ticket · Departamento · Operador` (operador = «código nombre»).
- Origen del código: `lib/sap/exportacion.ts`; la configuración de columnas (activar/ordenar por hoja) hoy se guarda en el navegador (`lib/sap/columnas.ts`).
- **Cómo construirlo**: `backend/maquinaria_sap.py` que arma las 2 hojas desde la copia local (`data/maquinaria`: `registro_detalle` + `registros` + `horometros` + `puestos_trabajo` para la operación del equipo y del implemento) respetando los **filtros actuales de la pestaña** (igual que «lo que la cuadrícula enseña») y devuelve `.xlsx` (reutilizar el patrón de `maquinaria_plan.py`); botón «Exportar para SAP» en las pestañas Horómetros y Labores con el engranaje de columnas (guardado por usuario). **Prueba de aceptación clave**: mismo filtro en AgroNoti y en AGL → mismas filas y mismas sumas de horas. Dato a confirmar: de dónde sale `horas_linea` y `operacion_equipo/implemento` en la copia de AGL (están en `v_labores_control`, que **no** se baja; hay que recalcularlas desde `registro_detalle.horas_maquina`/`horas_manual` + `puestos_trabajo`/`familias_equipo`/`implementos` — **no verificado** que las tablas bajadas alcancen). Si no alcanza: agregar `v_labores_control` (o `fn_maq_exportar_sap(fecha desde, hasta)`) a la exportación 206.

### 3.B ALTO

| # | Brecha | Cómo construirlo |
|---|---|---|
| B-01 | **Agregar un horómetro a un ticket existente** (y su duplicado) | `fn_maq_agl_horometro_crear(p)`: mismas validaciones que `validarHorometro`, `op` idempotente, `esperado` = `updated_at` del ticket, no permite ticket Notificado sin permiso, devuelve filas 206. Botón «Agregar equipo» en la ficha de ticket + formulario con **continuidad**: propone HI desde la lectura anterior de la copia local (lógica ya existente en `maquinaria.clasificar_continuidad`) y avisa repetido/traslape (portar `revisarRepetido`). Permiso plano nuevo o el mismo `maquinaria_horometros_edicion:Agregar`. |
| B-02 | **Agregar una labor a un horómetro** (y duplicar) | `fn_maq_agl_labor_crear(p)`: registro + renglones; respeta `fn_validar_horas_notificadas`, etapa/plástico y re-reparto. Formulario = el de editar con renglones vacíos, **más los campos hoy ausentes** (B-04). |
| B-03 | **Crear ticket nuevo desde AGL** | **Recomendación: SÍ, acotado.** No como captura diaria (sigue en el teléfono) sino para corregir/completar: «jornada olvidada» (el capturador no la registró) o ticket histórico. `fn_maq_agl_ticket_crear(p)`: elige fecha, dueño (catálogo `perfiles` bajado), departamento; respeta «un ticket Registrando por persona y día» (si existe, devuelve ese); usa la misma generación de código que `generarCodigoTicket`. Lo ya existente `fn_importar_historico` resuelve el caso masivo (B-06). |
| B-04 | **Formulario de labor completo** | Agregar al editor de AGL los campos que `fn_maq_agl_labor_editar` ya acepta: implemento, `con_moto`, proveedor de plástico/manguera (visibles según `labores.usa_proveedor_*` y Emplasticado), comentario por renglón, **horas por renglón con «a mano»/automático** (`horas_manual`). Sin esto no se puede corregir un Emplasticado ni el reparto de horas. |
| B-05 | **Exportación SAP** | ver §3.A |
| B-06 | **Importar detalle de ticket (Excel) e histórico** | `fn_maq_agl_importar_detalle(p)` envolviendo `fn_importar_detalle_ticket` / `fn_importar_historico` (mismas llaves: horómetro = ticket+equipo+turno+HI+HF+operador). En AGL: generar la **plantilla .xlsx con listas desplegables (Data Validation)** desde los catálogos bajados (equipos, operadores, labores, tareas, implementos, lotes, proveedores, físicos) —patrón ya hecho en la plantilla del plan—, vista previa y confirmar. |
| B-07 | **Mover proceso: llaves por destino y alcance** | En `mover_tickets`: permisos planos adicionales `maquinaria_aprobar` (destino 2) y `maquinaria_notificado` (destino 3; ya existe) y opción «solo los de mi zona». Confirmar con el usuario si basta un solo permiso (hoy lo decidió así: permisos planos). |
| B-08 | **Líneas de labor como unidad** | Tabla «Labores» de AGL por **línea de lote** (con ciclo, etapa, proveedores, horas notificadas, operación equipo/implemento, zona, temporada, turno, capturó) + edición **inline** y **en masa** de línea (usa el DataGrid de AGL, que ya soporta `editable` y `accionesMasivas`) llamando a `fn_maq_agl_labor_editar` (un renglón) / nueva `fn_maq_agl_linea_editar`; «cambiar temporada» = `fn_maq_agl_reasignar_temporada` envolviendo `fn_reasignar_temporada_detalle`. |

### 3.C MEDIO

| # | Brecha | Cómo construirlo |
|---|---|---|
| B-09 | Editar la **fecha del ticket** (se propaga a horómetros y labores) | Agregar `fecha` a `fn_maq_agl_tickets_mover` (o `fn_maq_agl_ticket_editar`) llamando a `fn_propagar_fecha_ticket`; validar que no choque con «un ticket por persona y día». |
| B-10 | **Horómetros: edición inline y en masa**, `ProcesoEnLote` desde Horómetros y Labores | Marcar columnas `editable` en `pintarHorometros` → `Servicio.editarHorometro`; acción masiva «Pasar sus tickets a…» (usa `moverTickets` con los `ticket_id` de las filas). |
| B-11 | **Eliminar en masa** (tickets, horómetros, líneas) | Acciones masivas con confirmación que cuenta lo que se lleva (`contenido_de` ya existe). |
| B-12 | **Contadores de equipo** (cambio de tablero) | Pestaña/ficha «Contadores» desde `contadores_equipo` (ya bajada) + `fn_maq_agl_contador_cambiar` envolviendo `fn_cambiar_contador` (sin traslape); **y** que la continuidad de AGL corte la cadena en el cambio de contador (hoy no verificado). Permiso plano propio. |
| B-13 | **Horas sin notificar** (jornadas sin labores) como filtro rápido, y tarjetas «Con desfase / Horas sin notificar / Horómetro malo» en Horómetros | Calidad `sin_labores` (horas del horómetro − horas de sus labores > 0) + KPI con clic (ya existe el patrón de `verCalidad`). |
| B-14 | **Costos**: horas notificadas × tarifa (2 líneas: tractor + implemento), por lote/labor/ticket | Calcular en AGL con `tarifas_puesto` (ya bajada) o bajar `v_costos_labores`; mostrar en Resumen/Labores. Es la base del futuro «costos plan vs real» (visión pendiente, no empezar sin orden del usuario). |
| B-15 | **Tarifas** (editar, cerrar vigencia, importar) | Catálogo «tarifas» en `catalogos_maquinaria` (AGL dueño) + `fn_agl_publicar_tarifas`; hasta entonces ✅ solo lectura. |
| B-16 | **Catálogos** de operadores, labores (+vínculos tarea/implemento/físico), implementos, físicos, proveedores | Una entrada más en `CATALOGOS` de `catalogos_maquinaria.py` y su `fn_agl_publicar_*` (patrón sql/210); editor en AGL con SmartSelect + Excel con listas. |
| B-17 | **Avisos al capturador** (ticket cerrado / a revisión / reabierto) cuando el cambio viene de AGL | Verificar que `fn_maq_agl_tickets_mover` invoque `fn_notificar_ticket`; si no, agregarlo (los avisos del teléfono son parte de «no perder funcionalidad»). |
| B-18 | **Auditoría completa**: ver la historia de un registro (campo por campo, también lo hecho en campo) | Bajar `log_auditoria` (con filtro por ticket) y mostrarla en la ficha («Historia»); hoy el «Historial de cambios» solo muestra lo hecho desde AGL. |
| B-19 | **Alcance por zona/dueño** en AGL | Decidir si hace falta (hoy `maquinaria` ve todo). Si sí: permisos por zona del módulo (patrón `/LC01` con alcance por zona). |

### 3.D BAJO

| # | Brecha | Nota |
|---|---|---|
| B-20 | Reporte público imprimible con firma del notificador | Seguirá viviendo en AgroNoti mientras alguien lo use; alternativa: «Imprimir reporte de notificación» en AGL con el mismo filtro. |
| B-21 | Ayuda contextual y manual «Maquinaria en AGL» | Textos de ayuda por campo (copiar los `ayuda=` de §1) + sección en el manual; los «?» no entran en Tab. |
| B-22 | Duplicar horómetro/labor | `fn_maq_agl_*_duplicar` o simplemente «Agregar» con valores precargados. |
| B-23 | Operador sugerido, alta rápida de equipo/operador | Solo aplica si se implementa crear (B-01/B-03). Equipos ya se crean en `/TL04`. |
| B-24 | Confirmar `St = NOT` (columna del libro «notificado» por lectura) | Pregunta abierta del análisis CO12; define si hace falta marca de «notificado en SAP» **por lectura/línea** además del proceso del ticket. |
| B-25 | Ventana de visibilidad / archivo + purga + rehidratar | Es la fase 2 del diseño (`docs/superpowers/specs/2026-12-03-maquinaria-a-agl-design.md`), no es paridad; **ojo**: cuando exista purga, editar desde AGL algo ya purgado deberá rehidratar primero. |

### 3.E Reglas que AGL debe respetar al editar (revisar que estén completas)

1. Ticket **Notificado = solo lectura** salvo permiso propio (✅ en sql/209 y en el formulario).
2. Concurrencia: `updated_at` visto por AGL (`MQ409`); en lote de tickets no se compara (decisión documentada).
3. Idempotencia por `op` (UUID): un reintento no repite el cambio ✅.
4. Después de cualquier cambio: re-reparto de horas ✅ (la base).
5. **Reglas pendientes de verificar en la base**: que el cambio desde AGL de `fecha` (B-09), `estado` y `proceso` respete «un ticket Registrando por persona y día» y «Eliminar solo vacío» (sql/86 y 90) — la 209 declara su propio camino de eliminación con `con_contenido`.

---

## 4. LISTA DE PRUEBAS DE ACEPTACIÓN PARA EL USUARIO (en AGL, marcar al confirmar)

Antes: AGL publicado, conexión «Integración AGL» guardada en `/SE03`, sql/209 corrida en la base, sincronizado (barra superior). Permisos planos de `/MQ01` dados a tu rol. Usa un **ticket de prueba** (o estaciones/departamento de prueba) y compáralo con AgroNoti abierto en otra ventana.

**Ver y encontrar**
- [ ] Tickets: filtrar por fecha, estado, proceso, departamento; agrupar; buscar un código; la cantidad coincide con `/tickets` de AgroNoti para el mismo rango.
- [ ] Horómetros: mismos totales de horas que `/horometros` para un mes (suma de «Horas máquina»).
- [ ] Labores: horas y mz por labor coinciden con `/labores` (suma por labor/mes).
- [ ] Una ficha de ticket muestra sus horómetros y labores y los enlaces funcionan (ticket → horómetro → labor → equipo).
- [ ] «Con desfase / Horómetro malo»: el filtro de calidad lista los mismos equipos que las tarjetas de AgroNoti.
- [ ] Horas sin notificar (jornadas sin labores): ❌ pendiente B-13.

**Procesos**
- [ ] Pasar un ticket 0 → 1 → 2 desde la ficha y mirar el cambio en `/tickets` de AgroNoti (sin recargar a mano: ≤ 1 min).
- [ ] Pasar varios tickets de la tabla (selección múltiple) a «Revisando».
- [ ] Intentar pasar a «Notificado en SAP» sin el permiso `maquinaria_notificado`: debe rechazar con mensaje.
- [ ] Cerrar y reabrir un ticket.
- [ ] Un usuario sin permiso de edición no ve botones de editar/eliminar.

**Editar**
- [ ] Editar un horómetro (HI/HF/operador): las horas de máquina y las de sus labores se recalculan; sale aviso si no sigue la secuencia.
- [ ] Editar una labor: cambiar labor, tarea SAP, horas notificadas, un renglón (lote, ciclo, etapa, mz); los ids de los renglones no cambian.
- [ ] Editar un Emplasticado (etapa y proveedor de plástico): ❌ pendiente B-04.
- [ ] Dos personas editando lo mismo: la segunda recibe «cambió en campo, vuelve a bajar» y no se pierde nada.
- [ ] Sin internet: el cambio se rechaza con mensaje claro y no se guarda nada.
- [ ] «Historial de cambios»: aparece cada edición con quién, cuándo, antes → después.

**Eliminar**
- [ ] Eliminar una labor de prueba; eliminar un horómetro con labores (avisa cuántas se lleva); eliminar un ticket vacío y uno con equipos (pide «con contenido»).

**Crear / completar (después de construir B-01…B-03)**
- [ ] Agregar un horómetro a un ticket existente (propone el HI desde la lectura anterior; avisa repetido).
- [ ] Agregar una labor a ese horómetro con varios lotes y etapa/plástico.
- [ ] Crear un ticket de una jornada olvidada y que no se dupliquen «Registrando» por persona y día.
- [ ] Importar el detalle de un ticket desde Excel con listas desplegables.

**Exportar (después de B-05)**
- [ ] Exportar para SAP Labores y Horómetros del mismo rango que en AgroNoti: mismas columnas, mismo orden, **2 filas por línea (0050 y 0300)**, mismas horas, mismo total; pegar en el libro del mes y que las fórmulas resuelvan igual.
- [ ] Exportar Excel de cada tabla (DataGrid) con los filtros activos.

**Catálogos y administración**
- [ ] Catálogos visibles: equipos, operadores, labores, implementos, puestos, tarifas, lotes.
- [ ] Contadores de equipo y tarifas: ❌ pendientes (B-12, B-15).
- [ ] Reporte público imprimible: decidir (B-20).

---

## 5. NO PUDE VERIFICAR (declarado)

1. **Nada se ejecutó**: ni AGL con clics, ni sql/209 contra la base real, ni la prueba `pruebas/prueba_maquinaria_edicion.py`. El estado 🔧 sale de leer el código; `backend/maquinaria_edicion.py` y `frontend/js/views/maquinariaEdicion.js` están **sin commit** y pueden cambiar mientras el agente termina.
2. **Acciones y permisos reales de la matriz** (`tickets:*`, `horometros:*`, `labores:*`): los nombres salen del código (`canExecuteAction`) y de las migraciones 86/90; no consulté la tabla de permisos de producción ni qué roles las tienen.
3. **Políticas RLS exactas** de `tickets`, `horometros`, `registros`, `registro_detalle` (solo leí migraciones 14, 42, 86, 89, 90 por encabezado).
4. Si `fn_maq_agl_tickets_mover` dispara `fn_notificar_ticket` (avisos a capturadores).
5. Que `v_labores_control` (horas por línea, operaciones del equipo e implemento, zona) pueda reconstruirse con las 27 tablas bajadas (si no, la exportación SAP necesita una función nueva).
6. Que la continuidad de AGL maneje el **cambio de contador** como lo hace el comparativo SQL de AgroNoti.
7. Qué hace exactamente `ProcesoEnLote` sobre la vista (leí su cabecera y el uso, no el cuerpo completo) y los filtros avanzados del DataGrid de AGL.
8. `log_auditoria`: solo verifiqué el trigger de horómetros.
9. Estado del trabajo de Emplasticado (`/EM01`) y de catálogos (`catalogos_maquinaria.py`): solo referencias; los leí por encabezado.
