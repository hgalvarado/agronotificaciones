# Zonas viejas (7) y oficiales (4) · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Registros, lotes, estaciones, turnos y permisos con las 7 zonas viejas; reportes y cifras gerenciales con las 4 oficiales, sin que ningún total cambie.

**Architecture:** El catálogo `zonas` de AGL gana `zona_oficial` (relación a sí mismo). Un módulo único de AGL resuelve «zona → oficial» y todo reporte gerencial agrupa con él; el paquete a Supabase lleva el mapeo y AgroNotificaciones lo usa igual. **Orden de seguridad:** primero los reportes pasan a agrupar por oficial (mientras los datos aún tienen 4 zonas, la oficial es la misma y las cifras no cambian); recién después se cambian los datos a las 7.

**Tech Stack:** AGL (Python embebido `engine\python.exe`, JSON por catálogo en OneDrive, JS), AgroNotificaciones (Next.js 16 + Supabase/Postgres), `pruebas/prueba_*.py` en AGL y `pruebas/unit/*.test.mjs` en AgroNoti.

**Spec:** `docs/superpowers/specs/2026-12-12-zonas-viejas-y-oficiales-design.md` (aprobado 2026-12-12).

## Global Constraints

- Mapeo oficial (verbatim): Zona-1→Zona-1; Zona-2A→Zona-2A; Zona-2B→Zona-3A; Zona-2C→Zona-2A; Zona-3A→Zona-3A; Zona-3B→Zona-3B; Zona-3C→Zona-3B; `(I+D)`→`(I+D)`.
- Nombres con guion («Zona-2B»). Producción de Supabase ya trae zonas inactivas «Zona 2B/2C/3C» (con espacio): renombrar y activar, no duplicar.
- No tocar históricos (temporada 2025-2026 y anteriores); sus reportes mapean al leer.
- Sin zona vieja: las órdenes de servicio (Api, Comb, Fito, INO, LC, Lancha, Meca, Taller, «Fertirriego Zona-X», `BOMBA-6_(I&D)`); La Vega-1/2/3 se quedan en Zona-1; Zamora-3/4 no se crean.
- Ramas: commits en `desarrollo` (AgroNoti) y `main` local (AGL). Producción solo con «pasa a producción»; AGL lo publica el usuario («AGL listo para publicar»). SQL ≥223, idempotente, todo UPDATE/DELETE con WHERE, probar órdenes de corrida, desarrollo primero y producción ×2 después de que Vercel publique.
- Datos reales de AGL: solo lectura hasta la orden explícita del usuario; los scripts de datos se ensayan en copia aislada con `--dry-run`. Respaldos en `C:\AGL_Respaldos` (nunca en OneDrive). Sin roles hardcodeados. Fechas UTC-6. Textos cortos, en español.
- Antes de abrir SAP (tarea 8) avisar al usuario.

## Review Focus

- Zona desconocida o nula en un reporte: debe aparecer como «Sin zona» (no esconderse ni romper totales).
- Total general por zona oficial = suma de las zonas viejas (ninguna fila se pierde ni se cuenta doble).
- Un lote/turno con zona vieja pero cuya vieja no existe en el catálogo (p. ej. «2B» en texto histórico): se mapea por nombre normalizado («2B», «Zona 2B», «Zona-2B»).
- Usuario con zona pero sin estaciones, o con la zona inactiva «Zona 2C»: no puede quedar sin acceso ni con más acceso del que tenía.
- Paquete a Supabase sin `zona_oficial` (AGL viejo publicado antes que el SQL): AgroNoti debe usar la propia zona como oficial, sin romper.

## Estructura de archivos

- Crear `AGL/backend/zonas_oficiales.py` — mapeo y resolución (única fuente en código).
- Crear `AGL/backend/datos_zonas_viejas.py` — scripts de datos (lotes, estaciones, turnos, registros) con `--dry-run`.
- Modificar `AGL/backend/catalogos.py` (esquema `zonas`), `arranque.py`, `catalogos_campo.py`, `catalogos_maquinaria.py`, `emplasticado.py`, `labores_culturales.py`, `labores_lotes.py`, `agrometricas_analisis.py`/`_resumen.py`, `motores_costos.py`, `motores_analisis.py`, `salidas_sap.py`, `tablero_ordenes.py`, `fertirriego_analisis.py`, `fertirriego_cubo.py`.
- Crear `AGL/pruebas/prueba_zonas_oficiales.py`; foto: `AGL/pruebas/foto_zonas.py`.
- Crear `AgroNoti/sql/223_zonas_oficiales.sql` y `224_permisos_zona_por_estaciones.sql`; modificar `src/lib/tablero/agrupacion.ts`, `src/app/(app)/plan/[proceso]/reporte/page.tsx`, `src/components/fertirriego/VistaGeneralCapacidad.tsx`; pruebas `pruebas/unit/zona_oficial.test.mjs`.

---

### Task 1: Foto de cifras por zona (chequeo 1)

**Files:** Create `AGL/pruebas/foto_zonas.py`; salida `C:\AGL_Respaldos\foto_zonas_ANTES.json`.

**Interfaces:** Produces `tomar_foto() -> dict[str, dict[str, float]]` (reporte → zona → cifra) y `comparar(a, b) -> list[str]` (diferencias; lista vacía = iguales).

- [ ] **Step 1:** Escribir `tomar_foto` leyendo con las funciones del backend (solo lectura) las cifras que hoy agrupan por zona: Emplasticado `por_zona`, Labores Culturales `por_zona` y demanda de personal, motores `por_zona`, costo por zona de `/OS05` (`salidas_sap`/`tablero_ordenes`), AgroMétricas resumen y Fertirriego análisis, más conteos de lotes y área por zona del catálogo.
- [ ] **Step 2:** Test `test_comparar_detecta_cambio`: dos fotos que difieren en una cifra → `comparar` devuelve 1 línea; fotos iguales → `[]`.
- [ ] **Step 3:** Ejecutar contra la copia aislada de datos (receta QA AGL del seguimiento §5); guardar `foto_zonas_ANTES.json`. Expected: archivo con todas las secciones y ≥1 zona por sección.
- [ ] **Step 4:** Commit `test: foto de cifras por zona (chequeo 1)`.

### Task 2: Catálogo `zonas` con «zona_oficial» + módulo de resolución

**Files:** Modify `AGL/backend/catalogos.py:120-131`, `AGL/backend/arranque.py:229-230`; Create `AGL/backend/zonas_oficiales.py`; Test `AGL/pruebas/prueba_zonas_oficiales.py`.

**Interfaces:** Produces en `zonas_oficiales`:
`normalizar(nombre: str|None) -> str|None` («2b», «Zona 2B», «ZONA-2B» → «Zona-2B»; `(I+D)` igual; vacío → None);
`oficial_de(zona: str|None) -> str` (nombre normalizado → nombre oficial; None o desconocida → «Sin zona»; usa el catálogo `zonas` con su `zona_oficial`, y la tabla fija del spec solo como respaldo si el campo está vacío);
`agrupar(filas, campo, sumar) -> list[dict]` (suma por zona oficial, orden alfabético, «Sin zona» al final).

- [ ] **Step 1:** Tests: `test_normaliza_variantes`, `test_mapeo_de_las_7` (cada vieja → su oficial del spec), `test_none_y_desconocida_son_sin_zona`, `test_agrupar_total_igual_a_suma`.
- [ ] **Step 2:** Ver que fallan (módulo no existe).
- [ ] **Step 3:** Agregar a `zonas` el campo `{"clave":"zona_oficial","etiqueta":"Zona oficial","tipo":"relacion","catalogo":"zonas","mostrar":"nombre"}`; implementar `zonas_oficiales.py` (lectura con `catalogos.listar("zonas")`, caché invalidada al actualizar el catálogo).
- [ ] **Step 4:** Pruebas pasan. En la copia aislada crear Zona-2B/2C/3C con `catalogos.crear` y llenar `zona_oficial` de las 8 filas; verificar con `listar`.
- [ ] **Step 5:** Respaldo previo de `data\catalogos\zonas` y `lotes`; commit.

### Task 3: Reportes de AGL agrupan por zona oficial (con los datos aún en 4 zonas)

**Files:** Modify `emplasticado.py:442-448,528` (+ `por_zona` del front `emplasticadoResumen.js:100` solo si cambia la forma), `labores_culturales.py:230,312`, `labores_lotes.py`, `agrometricas_analisis.py:893-915` (`_zona_historica` → `zonas_oficiales.oficial_de`) y filtros 734-742, `agrometricas_resumen.py:208-212`, `motores_costos.py:187,229,301`, `motores_analisis.py:677,722`, `salidas_sap.py:427,466`, `tablero_ordenes.py:229`, `fertirriego_analisis.py:517-535,635,678`, `fertirriego_cubo.py:185`.

**Interfaces:** Consumes `zonas_oficiales.oficial_de`, `agrupar`. Produces: los mismos JSON de hoy, con la zona ya oficial en los campos de agrupación; el detalle por fila conserva `zona` (vieja) y suma `zona_oficial`.

- [ ] **Step 1:** Por cada archivo, test que arma filas con zonas 2B/2C/3C y espera 4 grupos y el total igual (`test_<reporte>_agrupa_oficial`).
- [ ] **Step 2:** Ver fallar. **Step 3:** Cambiar solo la clave de agrupación; no tocar el detalle.
- [ ] **Step 4:** `foto_zonas.py` con los datos aún en 4 zonas y `comparar(ANTES, AHORA)` = `[]`.
- [ ] **Step 5:** Commit por grupo de archivos.

### Task 4: Puente a Supabase y AgroNotificaciones (reportes)

**Files:** Modify `AGL/backend/catalogos_campo.py:81` (agregar `"zona_oficial": <nombre oficial>` a cada zona) y `catalogos_maquinaria.py:124`; Create `AgroNoti/sql/223_zonas_oficiales.sql`; Modify `src/lib/tablero/agrupacion.ts:81-190`, `plan/[proceso]/reporte/page.tsx:218-270` (y `fn_avance_por_zona_etapa` en el SQL), `VistaGeneralCapacidad.tsx:55`; Test `pruebas/unit/zona_oficial.test.mjs`.

**Interfaces:** Produces SQL `zonas.zona_oficial_id uuid references zonas(id)` y `fn_zona_oficial(zona_id uuid) returns uuid` (la propia zona si el campo es nulo); TS `zonaOficialId(zona: {id: string; zona_oficial_id?: string|null}): string`.

- [ ] **Step 1:** Test TS: `zonaOficialId` con y sin `zona_oficial_id` (sin él devuelve la propia).
- [ ] **Step 2:** `223`: agregar columna (idempotente), renombrar/activar «Zona 2B/2C/3C» → «Zona-2B/2C/3C» con WHERE, llenar `zona_oficial_id` por nombre, función; el sincronizador de catálogos acepta el campo nuevo.
- [ ] **Step 3:** Probar en la réplica `pg_qa` y en desarrollo dos veces seguidas (sin error ni cambio en la 2.ª).
- [ ] **Step 4:** Agrupar por oficial en los tres puntos de reporte; detalle sigue con la zona vieja.
- [ ] **Step 5:** `node --test pruebas/unit/*.test.mjs`, `npx tsc --noEmit`; commit en `desarrollo`.

### Task 5: Lotes, estaciones y turnos a zona vieja (datos de AGL)

**Files:** Create `AGL/backend/datos_zonas_viejas.py`.

**Interfaces:** Produces `plan_lotes(excel_path) -> list[Cambio]`, `plan_estaciones() -> list[Cambio]`, `plan_turnos() -> list[Cambio]`, `aplicar(cambios, perfil, dry_run=True)`; `Cambio = (catalogo, id, campo, valor_antes, valor_despues)`.

- [ ] **Step 1:** Tests con copia aislada: `test_lotes_desde_excel` (108 filas, los 8 sin zona y `(I+D)` no cambian, La Vega queda Zona-1, solo cambian los de 2B/2C/3C), `test_estaciones` (Rubio, Zamora→2B; Espino Laguna, Espino Mendez→2C; Sierra, Estacion-C→3C; el resto igual), `test_turnos_siguen_a_su_estacion` (13 → 2B, 12 → 2C, 19 → 3C; turnos sin transacción: derivar de sus lotes en la Plantilla, si no hay dato salen en un informe aparte y NO se tocan), `test_idempotente`.
- [ ] **Step 2:** Implementar; `aplicar` usa `catalogos.actualizar` y escribe un informe antes/después en `C:\AGL_Respaldos`.
- [ ] **Step 3:** `--dry-run` en la copia: el informe lista exactamente los cambios esperados; el usuario lo revisa.
- [ ] **Step 4:** Con la orden del usuario, aplicar en los datos reales (respaldo previo); `foto_zonas` y `comparar(ANTES, AHORA)` = `[]` (**chequeo 2**: mismas cifras por oficial, detalle con 7).
- [ ] **Step 5:** Commit.

### Task 6: Registros ya guardados a zona vieja

**Files:** Modify `datos_zonas_viejas.py` (+ funciones `plan_registros_turnos`, `plan_registros_campo`); SQL `AgroNoti/sql/225_registros_zona_vieja.sql`.

- [ ] **Step 1:** Test: en `Temporada_Temporada_2026-2027.xlsx` (copia) `Cabecera_Turnos.Zona` de 164 filas pasa a la zona vieja de su turno; `Detalle_Lotes` no cambia; históricos intactos.
- [ ] **Step 2:** Implementar con `--dry-run`; para Supabase, `225` actualiza `zona_id` de los registros de la temporada 2026-2027 (`agrometricas_registros`, `mot_tanques`, tablas con `zona text` de sql/12, 13, 15 solo de esa temporada) según su estación/turno, con WHERE y respaldo previo en esquema `respaldo`.
- [ ] **Step 3:** Probar en desarrollo; informe de conteos antes/después. Producción solo con «pasa a producción».
- [ ] **Step 4:** Commit.

### Task 7: Permisos por zona según estaciones

**Files:** Create `AgroNoti/sql/224_permisos_zona_por_estaciones.sql`.

**Interfaces:** Produces `respaldo.perfiles_zonas_20261212` (copia previa) y vista `respaldo.v_permisos_zona_diff` (perfil, zonas antes, zonas después, motivo).

- [ ] **Step 1:** Test en la réplica con perfiles ficticios: con estaciones en Rubio y Zamora → solo «Zona-2B»; con zona 3A y sin estaciones → 3A y 2B y aparece como «revisar»; con la zona inactiva «Zona 2C» → pasa a «Zona-2C»; sin filas (ve todas) → sin cambio.
- [ ] **Step 2:** Implementar con `perfiles_estaciones` y `estaciones_riego.zona_id` (ya en zona vieja tras la tarea 5); `delete`/`insert` con WHERE y `on conflict do nothing`.
- [ ] **Step 3:** Correr la lectura del diff en producción (solo lectura) y mostrar al usuario el antes/después de los 38 usuarios; aplicar solo con su visto bueno.
- [ ] **Step 4:** Commit.

### Task 8: SAP, semillas y puente final

**Files:** Modify `AGL/backend/turnos_sap_escritura_lista.py:23`, `turnos_sap_lectura.py:402-420`.

- [ ] **Step 1:** Avisar al usuario y leer en SAP (solo lectura) cómo se llama el encabezado de zona en la tabla de /AGRI/TURNOS para un turno 2B/2C/3C.
- [ ] **Step 2:** Test del formateo («Zona-2B» → encabezado correcto según lo leído, o conservar el de la oficial si SAP solo conoce 4); correr `prueba_turnos_sap.py` (95) y `prueba_turnos_sap_etapas34.py` (34).
- [ ] **Step 3:** `catalogos_campo` publica el paquete completo con `zona_oficial` (probar contra Supabase desarrollo; con AGL viejo sin el campo, AgroNoti usa la propia zona).
- [ ] **Step 4:** Commit; avisar «AGL listo para publicar».

### Task 9: Chequeo final (QA con agente nuevo)

- [ ] **Step 1:** Brief autocontenido para un agente sin contexto: pantallas y reportes de las tareas 3–7 en AGL (copia aislada) y AgroNoti (worktree + `next start -p 3100`, 412 px claro/oscuro): ningún reporte gerencial muestra 2B/2C/3C; detalle, selectores y captura muestran las 7; Rubio/Zamora/Espino/Sierra con su zona vieja; `foto_zonas` ANTES = DESPUÉS; permisos de un usuario de cada caso.
- [ ] **Step 2:** Atender el informe completo (causa raíz, sin parche por parche) y una sola QA final.
- [ ] **Step 3:** Actualizar `proyecto-seguimiento.md` (ambas copias), borrar el punto Q al aprobarse, esperar «pasa a producción»; orden de pase: código → Vercel → SQL 223 ×2 → AGL → 225 ×2 → 224 ×2 (ver runbook de pase a producción) → verificar.
