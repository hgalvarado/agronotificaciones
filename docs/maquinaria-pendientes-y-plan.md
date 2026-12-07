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
