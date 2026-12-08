# Maquinaria + Emplasticado: pendientes y plan de trabajo (2026-12-07)

Tablero único para ir resolviendo juntos. Estados: ✅ hecho · 🔧 en curso · ⏳ por hacer · ❓ decide el usuario.
Nada de esto está en producción salvo lo marcado. Producción solo con «pasa a producción».

## A. Ya hecho (en `desarrollo` / AGL `main` local, sin publicar)
- ✅ Análisis de la carpeta de notificaciones SAP: `docs/maquinaria-sap-co12-analisis.md`.
- ✅ `sql/206` `fn_maq_exportar` (solo lectura, 27 tablas, huella sha256). Corrida ×2 en DESARROLLO.
- ✅ AGL `/MQ01` v1 (bajada + lectura) commit `d0051d3`; 17/17 pruebas.
- ✅ Análisis de Emplasticado: `docs/emplasticado-a-agl-analisis.md`.
- ✅ `sql/207` avance por zona y etapa sin duplicar lotes con 2 filas de plan (corrida ×2 en DESARROLLO; resultado idéntico al anterior en los datos de hoy).

## B. En curso (agente AGL, mismo trabajo)
- 🔧 Rehacer /MQ01: filtros globales, análisis con propósito, tablas, panel de detalle, claro/oscuro, rendimiento.
- 🔧 Pestaña «Uso y plan de horas» (temporada 01-ago a 31-jul según la tabla `temporadas`; plan por equipo/familia y mes, real vs plan, proyección, ociosos).
- 🔧 Continuidad de horómetro con la regla de Torre de Control (hoy daba 173 «saltos» de 1.489: verificar cuántos son reales).
- 🔧 Líneas fantasma: lo eliminado/editado en campo debe salir de AGL (marcar `_en_campo:false`, no contarlo).
- 🔧 Auditoría visual de las pantallas de análisis de AGL (lista priorizada) y un componente común de gráficos.

## C. Problemas de datos / calidad encontrados (Emplasticado y Maquinaria, producción)
| # | Hallazgo | Acción propuesta | Estado |
|---|---|---|---|
| 1 | 127 de 200 líneas de Emplasticado (770,94 mz) con fecha anterior al 1-ago (inicio de temporada) | Decidir si el emplasticado de jun–jul pertenece a la temporada (probable) y cómo se cuenta | ❓ |
| 2 | 20 líneas sin etapa desde noviembre | Hacer la etapa obligatoria al registrar Emplasticado; completar las 20 | ⏳ |
| 3 | 15 líneas sin proveedor de plástico | Obligatorio cuando la labor usa proveedor de plástico; completar | ⏳ |
| 4 | 7 lotes con avance en 2 etapas y plan de 1 | Decidir si el plan tiene una fila por etapa | ❓ |
| 5 | Plan intercambiado 1002-040 / 1002-045; 5 planes en 0 mz | Corregir el plan (cuando AGL mande el plan, desde AGL) | ❓ |
| 6 | BOMBA-6 con tarea «SERVICIO» (9,14 mz) suma avance sin plan | Excluir tareas de servicio del avance de Emplasticado | ⏳ |
| 7 | 24 casos mismo lote/día/mz en 2 equipos del mismo ticket (hasta 147 mz) | Revisar: ¿lote dividido entre 2 equipos o doble registro? | ❓ |
| 8 | 28 % de los registros sin notificar en SAP | Se ataca con la notificación CO12 desde AGL (fase posterior) | ⏳ |
| 9 | Editar una labor borra y reinserta el detalle con ids nuevos | AGL ya lo trata (B); en AgroNoti, mejor actualizar en sitio conservando ids | ⏳ |
| 10 | Plan de Emplasticado = área bruta, no neta (66 de 75 coinciden) | Confirmar que es lo deseado | ❓ |

## D. Decisiones del usuario (con recomendación)
1. Emplasticado como módulo propio en AGL `/EM01` (recomendado) vs pestaña de /MQ01.
2. Permisos de /MQ01: ¿quien tiene Planificador ve tickets y horómetros? (recomendado: no; dar el permiso expreso por rol).
3. Bajada de Maquinaria: manual con botón (hoy) o automática en la PC del dueño (recomendado: automática cada 15 min + botón).
4. Plan de horas anual: ¿metas por equipo o por familia primero? (recomendado: por familia con ajuste por equipo).
5. Orden de las fases que siguen: ver §E.

## E. Hoja de ruta
1. 🔧 /MQ01 «belleza operativa» (filtros, análisis, plan de horas, calidad de datos) → revisión con el usuario.
2. ⏳ Emplasticado en AGL (`/EM01`): pantalla de avance plan vs real + publicar el plan de AGL a Supabase.
3. ⏳ Operaciones de las órdenes (el usuario las baja al Gestor de Órdenes) → llave orden+operación+puesto en AGL.
4. ⏳ Editar/cerrar ticket y cambiar proceso desde AGL (cola de órdenes AGL→Supabase con la cuenta «Integración AGL»).
5. ⏳ Catálogos de maquinaria a AGL como dueño (M0–M9 de `maquinaria-fase1-analisis.md`).
6. ⏳ Archivo con huella + purga de Supabase + ventana de visibilidad y rehidratación.
7. ⏳ Notificación CO12 desde AGL (mecanización y mano de obra, verificación por fila, crea órdenes faltantes con CO01).
8. ⏳ Conciliación (KSB1, planilla) y reportes.

## F. Pendientes del usuario
- Decir «pasa a producción» cuando quiera (orden: código → Vercel → `sql/206` y `sql/207` ×2; luego publicar AGL y pulsar «Bajar de AgroNotificaciones»).
- Bajar las operaciones de las órdenes al Gestor de Órdenes.
- Dar en Permisos la pantalla «Labores culturales» a los roles; menú /SE02 con /LC01 y /MQ01; «Publicar a campo» en /LC01.
- Resolver las decisiones de §C y §D.

## G. Decisiones del usuario (2026-12-07, respuestas a §C y §D)
1. **Emplasticado antes del 1-ago:** está bien registrado en la temporada 2026-2027, pero **no cuenta para el plan de horas de la maquinaria**: las labores se miden en fases/etapas; la maquinaria se mide por FECHAS (temporada = 01-ago a 31-jul). Plan de horas = solo lecturas de horómetro con fecha dentro de la ventana de la temporada.
2. **24 casos de posible doble conteo:** el usuario los revisa y confirma.
3. **Lote en dos etapas:** es normal (clima, lote…): un lote iniciado en una etapa puede terminar en la siguiente. El avance de Emplasticado se compara **por lote** (total del lote), no se rechaza avance en etapa distinta a la del plan; la etapa es un atributo del avance. Los 7 lotes NO son error.
4. **Emplasticado = módulo propio en AGL (`/EM01`).**
5. **Permisos propios y planos, nunca anidados** (sin herencias entre módulos). Maquinaria sin herencia de Planificador.
6. **Sincronizador único:** automático cada 15 min (o el intervalo del sincronizador), TODAS las bajadas en la misma vuelta, un solo botón y un solo lugar (barra global); nada de sincronizar módulo por módulo. 🔧 en curso (agente).

## H. ESTADO PARA RETOMAR EN OTRA SESIÓN (2026-12-07, noche) — leer primero
### H1. Qué hay en producción
- AgroNoti `main` = `c19e014`. SQL **206–212 corridos ×2 en producción** (206 exportar, 207 avance sin duplicar, 208 plan Emplasticado desde AGL + SERVICIO fuera + etapa/plástico obligatorios, 209 editar desde AGL `fn_maq_agl_*`, 210–212 marco de catálogos AGL→campo y solo lectura). Próximo SQL libre: **213** (reservado por el agente de edición en cuadrícula si hace falta; 220+ catálogos bloque 2).
- AGL: el usuario ya publicó una versión (su AGL real en `http://localhost:5000`, datos en OneDrive `Torre Control dv\data`; 8.406 filas de maquinaria bajadas, 2.107 horómetros, 298 tickets). Lo posterior a esa publicación vive en `main` local de AGL (ver H2).
### H2. AGL `main` local, SIN publicar (el usuario publica con `Publicar_Produccion.bat` y corre `arranque.py`)
- `6553528` se retiró «Exportar para SAP» (la notificación a SAP se integrará desde AGL).
- `10372a7` `/SY01` agregado al catálogo de T-Codes de /SE02 (por eso no aparecía) y enlaces nuevos `/SY01` y `/EM01`.
- EN CURSO (sin commit/commits parciales): (a) agente `aab8…`: control ÚNICO de sincronización en la barra superior (cápsula «● Sincronización con campo · hace N min» + ícono de sincronizar dentro; panel con botón «Sincronizar todo»; unificar cualquier otro botón de sincronizar campo; NO toca «Sincronizar Excel»). (b) agente `ab7d…`: /MQ01 y módulos nuevos — rendimiento, scroll (encabezado sticky, un solo scroll), `VentanaFlotante.js` (ventanas grandes, arrastrables, redimensionables, recuerdan tamaño), edición EN CUADRÍCULA con las reglas de AgroNoti (editable solo si el ticket NO está notificado a SAP, salvo permiso `maquinaria_notificado`; filas bloqueadas con candado), marcas de falta de continuidad en toda la fila + filtro rápido, columna «Labores» por horómetro, paridad de funciones, y SEGMENTADORES (filtros de botón/chip de un clic, estilo slicer de Excel; pedido del usuario).
### H3. Módulos de AGL nuevos de esta sesión (archivos clave)
- /MQ01 Maquinaria: `backend/maquinaria.py`, `maquinaria_bajada.py` (copia en `data/maquinaria/`, fantasmas `_en_campo:false`), `maquinaria_plan.py` (plan de horas por temporada: ventana por FECHAS 01-ago a 31-jul de la tabla `temporadas`), `maquinaria_edicion.py` (llama `fn_maq_agl_*`), `frontend/js/views/maquinaria*.js`, `utils/graficosAnalisis.js`.
- /EM01 Emplasticado: `backend/emplasticado*.py` (plan propio de AGL en `data/emplasticado/plan/`, publica con `fn_plan_publicar`; avance POR LOTE sumando etapas; dos equipos distintos en un lote/día es válido).
- /PT01 + /TL04/EQ01 catálogos: `backend/catalogos_maquinaria.py` (marco `CATALOGOS`; publicar departamentos → puestos → equipos con vista previa+huella), doc `docs/maquinaria-catalogos-marco.md` (AgroNoti).
- /SY01 + barra: `backend/sincronizacion.py` (7 fuentes, automático cada 15 min solo PC dueña, un fallo no detiene a las demás), `frontend/js/sincronizacionCampo.js`.
- Permisos planos (sin herencias) en /SE01: `maquinaria`, `maquinaria_tickets_edicion`, `maquinaria_horometros_edicion`, `maquinaria_labores_edicion`, `maquinaria_notificado`, `maquinaria_aprobar`, `emplasticado`, `catalogos_maquinaria`, `catalogos_maquinaria_publicar`, `sincronizacion`. El usuario técnico «Integración AGL» necesita Conexión AGL · publicar. Única herencia que queda: `labores_culturales` ← `planificador` (pregunta abierta al usuario).
### H4. Decisiones del usuario (no re-discutir)
AGL manda, Supabase intermediario; sincronizador ÚNICO (bajar y subir todo con un botón; automático 15 min); permisos propios y planos; Emplasticado módulo propio; plan de horas por fechas de temporada (no por etapa); un lote puede terminar en otra etapa; dos equipos distintos en un mismo lote es normal; T6410-A39 inactivo (no se usa); CAT-120G se AGREGA a AGL (/PT01 «Completar desde campo» o /TL04); la notificación a SAP (CO12) se integrará desde AGL (las órdenes están en el Gestor; el usuario baja las operaciones al Gestor); borrar archivos de prueba de `data/` del repo dev (HECHO).
### H5. Pedidos del usuario aún NO cumplidos (prioridad)
1. Ventanas flotantes grandes y cómodas en Maquinaria/Emplasticado/catálogos. 2. Edición en cuadrícula con permisos de AgroNoti (no editar notificados a SAP). 3. Marcar horómetros sin continuidad y ver cantidad de labores por horómetro. 4. Rapidez y scroll (encabezado de la tabla desaparece al hacer scroll; ~230 px de cabecera antes de la primera fila). 5. SEGMENTADORES (filtros de botón de un clic). 6. Control único de sincronización (cápsula). 7. Paridad total con AgroNoti (ver `docs/maquinaria-paridad-funciones.md`: 25 brechas). 8. PRUEBA EN PRODUCCIÓN pedida por el usuario: en su AGL real (`localhost:5000`) crear un ticket en falso, hacer cambios, borrarlo y comprobar fluidez; requiere que primero publique el AGL nuevo (hacerlo con Chrome: `http://localhost:5000/#/torre-control/maquinaria`, pestaña Tickets › «Nuevo ticket»; borrar el ticket de prueba al terminar y confirmar en AgroNoti que desapareció).
### H6. Siguiente ronda (después de lo anterior)
Notificación CO12 desde AGL (hoy; ver `docs/maquinaria-sap-co12-analisis.md`; crear órdenes faltantes con CO01; operaciones del Gestor), bloque 2 de catálogos (M4 labores/categorías/proveedores, M5 implementos, M6 operadores, M7 tarifas como vigencias, M8 objetivos), cola/archivo y purga de Supabase con huella + ventana de visibilidad, conciliación KSB1/planilla, migrar pantallas de análisis de AGL al componente de gráficos común (empezar por Fertirriego › Comparativo), limpieza M0 (tablas vacías que usan funciones de costos: redefinir antes de borrar), datos de Emplasticado (1002-040/045 intercambiados, 5 planes en 0 mz).
### H7. Reglas de trabajo vigentes
Español corto; sin publicar AGL (lo publica el usuario); AgroNoti a producción solo con «pasa a producción» (worktree desde origin/main + merge desarrollo + push, esperar Vercel, SQL ×2 con `psql -1`; ensayo previo con BEGIN…ROLLBACK); no tocar `menu_schema.json`; seguimiento en las DOS copias idénticas; agentes con `git add` por ruta; cada agente verifica con clics antes de devolver; los agentes pueden cortarse por el límite de uso de 5 h (reanudar con SendMessage).

### H8. Prueba en producción hecha (2026-12-07, 18:31–18:40, autorizada por el usuario)
En el AGL real (`localhost:5000`, versión publicada antes de los últimos arreglos) con Chrome: se CREÓ un ticket de prueba (fecha 02/08/2026, dueño Henry Alvarado, código `20260802-henry-alvarado-[28a0dc6f]`) → quedó en Supabase de producción (ABIERTO/REGISTRADO) → se cambió su proceso a «1 · Revisando» desde la ficha (confirmado en la base: REVISANDO) → se ELIMINÓ desde la ficha (confirmado: 0 restantes; total de tickets de vuelta a 298). La bitácora `maq_agl_operaciones` registró las 3 operaciones. Funciona de punta a punta con «Integración AGL». Hallazgos de UX vistos en esa prueba: el encabezado de la tabla no es sticky; al activar un filtro/búsqueda la barra de filtros empuja la tabla (salto de layout que hace fallar el siguiente clic); el código del ticket usa «henry-alvarado» (usuario con guion) a diferencia de los de campo («orlincruzaguilar»): es el usuario del perfil, no es error. Falta repetir la prueba con editar horómetro/labor (ticket con equipos) cuando el usuario publique la versión nueva.

## I. ACTUALIZACIÓN DE ESTADO (2026-12-07, ~19:00) — qué hace el agente de rediseño y dónde seguir
**Agentes:** (1) sincronizador único → TERMINADO, commit AGL `799f2a4` (cápsula «Sincronización con campo» de dos líneas + ícono; botón «Sincronizar todo» arriba del panel; textos unificados; pruebas CDP 61/61, 14/14, 4/4). Pendientes menores suyos: el ítem de menú «Fertirriego · Sincronizar con campo» (/FR01) viene de `menu_schema.json` (el usuario lo renombra en /SE02; luego cambiar el título en `backend/seguridad.py` línea ~62); los avisos persistentes de error pueden tapar «Reintentar» con el panel abierto (arreglar: que no tapen el panel). (2) rediseño de /MQ01 (agente id `ab7d70b44c5f49219`, brief completo en `docs/maquinaria-brief-rediseno.md`) → EN CURSO.
**Commits del rediseño ya en AGL `main` local (en orden):** `0243ce6` un solo scroll + encabezado de columnas fijo + cabecera compacta · `4a293d3` `VentanaFlotante.js` (arrastrable, redimensionable, recuerda tamaño, Esc/Ctrl+Enter) y editores de Maquinaria en ventana grande · `ebfa370` horómetros con `n_labores`, mz, continuidad, repetida, notificado; listas con ids para filtrar en memoria · `43eaa4f` segmentadores de un clic (filtro en memoria, contadores, «solo este», ventana), caché por rango, `cambiarFilas` en DataGrid, columna Labor · `e82b33d` prueba de listas · `c7b4747` edición en cuadrícula (horómetros y labores) con reglas de AgroNoti: filas notificadas con candado, masivo con confirmación.
**Falta del rediseño (verificar contra el brief, etapas):** 0 mediciones antes/después con datos reales; 4 marcas de fila completa por continuidad + filtro rápido «Solo sin continuidad» + contador + «Ver lectura anterior/siguiente» y columna «Labores» visible y filtrable (confirmar que quedó en pantalla); edición en cuadrícula de TICKETS y de renglones de labor; aplicar `VentanaFlotante` y segmentadores a /EM01, /PT01 y catálogos; 5 paridad (tarjetas «horas sin notificar»/«horómetro malo», duplicar, agregar horómetro/labor a ticket, fila rápida, alta rápida, tabla de Labores por línea de lote); pruebas y clics (ventanas, scroll, inline, continuidad, segmentadores) en claro/oscuro 1280/1600; informe con rendimiento antes/después y tabla regla→permiso.
**Cómo retomar:** si la sesión conserva al agente, `SendMessage` a `ab7d70b44c5f49219` («continúa donde quedaste; revisa `git log`/`git status` y `docs/maquinaria-brief-rediseno.md`»). Si no, lanzar un agente nuevo (Sonnet) con ese brief y decirle qué commits ya existen (arriba). Después: correr TODAS las pruebas de AGL (`prueba_maquinaria`, `_plan`, `_edicion`, `prueba_emplasticado`, `prueba_catalogos_maquinaria`, `prueba_sincronizacion`, `prueba_seguridad_capas`, `prueba_labores_culturales`, `prueba_motores_bajada`), commitear lo pendiente, pedir al usuario que PUBLIQUE AGL (Publicar_Produccion.bat + arranque.py + reiniciar) y entonces repetir en su AGL real (`localhost:5000`) la prueba con Chrome: crear ticket falso, «Agregar equipo», crear/editar horómetro y labor, editar en cuadrícula, cambiar proceso, eliminar todo al final (hoy ya se probó crear/cambiar proceso/eliminar sin equipos: OK, §H8).
**Orden recomendado al terminar el rediseño:** (a) notificación CO12 desde AGL (el usuario dijo «hoy integraremos las notificaciones desde AGL»; leer `docs/maquinaria-sap-co12-analisis.md`; las órdenes están en el Gestor, el usuario baja las operaciones al Gestor); (b) segunda ronda de paridad; (c) bloque 2 de catálogos M4–M8; (d) CAT-120G a AGL; (e) migrar gráficos de otras pantallas al componente común.
**Estado de producción (no cambió):** AgroNoti `main` `c19e014`, SQL hasta 212. Próximo SQL libre 213.

## J. CORTE POR LÍMITE DE USO (2026-12-07, ~19:30; uso al ~94 % del límite de 5 h) — instrucciones para la sesión siguiente
**Regla del usuario: Claude (esta sesión) NO corre más pruebas; las debe hacer la sesión siguiente.** Nada de lo de abajo se ha vuelto a probar tras los últimos commits del agente.
**Último commit del agente de rediseño en AGL `main` local: `1017cc7`** «QA de edición adaptada a ventanas flotantes y edición en celdas». Árbol de trabajo de AGL: solo `proyecto-seguimiento.md` modificado y `reporte_7AM.md` borrado (ambos NO son de este trabajo; no commitear). Es decir: todo el trabajo del rediseño hasta ese punto está commiteado; el agente `ab7d70b44c5f49219` puede seguir corriendo o haberse cortado: revisar `git log` de AGL antes de lanzar otro.
**Qué ya existe del rediseño (commits):** scroll único + encabezado fijo (`0243ce6`), `VentanaFlotante.js` y editores en ventana grande (`4a293d3`), horómetros con `n_labores`/continuidad/notificado (`ebfa370`), segmentadores de un clic con contadores y «solo este» (`43eaa4f`), edición en cuadrícula de horómetros y labores con candado en notificados (`c7b4747`), pruebas de edición adaptadas (`e82b33d`, `1017cc7`).
**PRUEBAS QUE LA SESIÓN SIGUIENTE DEBE CORRER (en este orden; no se corrieron tras los últimos commits):**
1. Python AGL (cwd AGL, `set PYTHONIOENCODING=utf-8`): `pruebas/prueba_maquinaria.py`, `prueba_maquinaria_plan.py`, `prueba_maquinaria_edicion.py`, `prueba_emplasticado.py`, `prueba_catalogos_maquinaria.py`, `prueba_sincronizacion.py`, `prueba_seguridad_capas.py`, `prueba_labores_culturales.py`, `prueba_motores_bajada.py`. Esperado antes de estos commits: 28, 24, 25/26, 18, 27, 27, 93, 38, 31 OK.
2. Clics (Edge/CDP, copia aislada puerto 5094–5099, base falsa): `pruebas/ui/cdp_maquinaria_edicion.mjs` (adaptado a ventanas y edición en celdas), `cdp_sincronizacion.mjs`, `cdp_catalogos_maquinaria.mjs`; más lo que falte crear: ventanas flotantes (arrastrar, redimensionar, recordar tamaño, Esc con confirmación, Ctrl+Enter), scroll (encabezado sticky, un solo scroll), edición inline (guardar, cancelar, rechazo del servidor, fila notificada con candado, masivo), segmentadores (multiselección, «solo este», contadores, persistencia), continuidad (marca de fila completa, filtro «Solo sin continuidad», contador N de M), columna «Labores» por horómetro. Claro y oscuro, 1280 y 1600 px.
3. Rendimiento con la copia SOLO LECTURA de `data\maquinaria` del AGL real (8.406 filas): abrir pestaña <200 ms, filtrar <100 ms, scroll fluido con 5.000+ filas; anotar antes/después.
4. AgroNoti (solo si se toca): `npx tsc --noEmit` (ignorar errores viejos de `.next/types`), `node --test pruebas/unit/*.test.mjs` (519 esperados).
5. Producción (solo cuando el usuario publique el AGL nuevo y la sesión lo autorice por su pedido «prueba en producción»): en `http://localhost:5000/#/torre-control/maquinaria` con Chrome: crear ticket falso (fecha 02/08/2026 u otra sin ticket, dueño Henry Alvarado), «Agregar equipo», crear/editar horómetro y labor, editar en cuadrícula, cambiar proceso, ELIMINAR TODO AL FINAL y confirmar en Supabase (lectura: `PGOPTIONS=-c default_transaction_read_only=on`) que el total de tickets vuelve a 298 y que no quedan horómetros/labores de prueba.
**Pendiente del rediseño (de la lista del brief):** medir antes/después (etapa 0); marcas de fila completa por continuidad + filtro rápido + «Ver lectura anterior/siguiente» + columna «Labores» confirmadas en pantalla (etapa 4); edición en celda de TICKETS y de renglones de labor (etapa 3); VentanaFlotante y segmentadores en /EM01, /PT01 y catálogos (etapas 1b/2); paridad etapa 5 (tarjetas «horas sin notificar» y «horómetro malo», filtro por notificación SAP, duplicar horómetro/labor, agregar horómetro/labor a ticket, fila rápida, alta rápida equipo/operador, tabla de Labores por línea de lote); informe con tabla regla→permiso.
**Después:** que el usuario publique AGL (Publicar_Produccion.bat + arranque.py + reiniciar) → prueba en producción (punto 5) → notificación CO12 desde AGL → segunda ronda de paridad → catálogos bloque 2 → archivo/purga de Supabase.
