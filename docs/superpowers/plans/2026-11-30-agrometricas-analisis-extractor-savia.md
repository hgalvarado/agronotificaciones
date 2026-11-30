# AgroMétricas · Análisis de extractor y savia · Plan de construcción

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Módulo de análisis de extractor y savia (Seguimiento, Muestras, Resultados + informe, Configuración) en AgroNoti y uno igual en AGL, reemplazando RegistroAnalisis de AppSheet.

**Architecture:** Mismo camino que Registros de parámetros (sql/122, 125, 158): la muestra vive en Supabase mientras el turno está activo, AGL la baja con huella sha256 y la purga al Terminar ciclo. La configuración (tipos, DDT plan, rangos) vive en AGL, se publica a Supabase y también se edita desde campo con bitácora que AGL adopta (patrón sql/162). La lógica de evaluar rangos, seguimiento y lectura agronómica es pura (TS en AgroNoti, Python en AGL) y se prueba con los mismos casos.

**Tech Stack:** Next.js 16 + Supabase (PL/pgSQL), TypeScript; AGL Python (`engine\python.exe -I`) + JS vanilla, parquet por mes.

**Spec:** `docs/superpowers/specs/2026-11-30-agrometricas-analisis-extractor-savia-design.md`

## Global Constraints
- SQL nueva = **171**; idempotente; todo UPDATE/DELETE con WHERE; corre en DESARROLLO ×2 (Claude); producción solo con «pasa a producción».
- Sin roles hardcodeados: pantalla `agrometricas_analisis`, acciones `ver`, `registrar`, `ver_resultados`, `configurar`; admin por `public.fn_es_admin()`; no se concede a ningún rol.
- Alcance de lectura: zonas de la persona o todas (`perfiles.todas_las_zonas`), reusar `fn_agm_puede_zona`.
- `docs/reglas-velocidad.md`: sin función por fila, sin `select('*')`, paginar, rangos por join.
- Fechas UTC-6 (America/Tegucigalpa). Catálogos únicos (turnos, lotes, variedades, zonas por id).
- UI con componentes del proyecto (`docs/guia-ui-ux.md`), 412 px claro/oscuro, textos cortos, botones ≥44 px.
- Valores de arranque: DDT plan 24,29,35,41,45,49,55 (todas las variedades); Savia DDT 0–61: Ca 300–1000, K 1500–5000, NO3 3000–5000, Na 100–800, pH 6.5–7, CE 4–6, P 30–80; Extractor sin rangos.
- Encabezado del informe: «Agropecuaria Montelíbano S.A.» / «Laboratorio Nutrición Valle | Temporada <elegida>» / «Reporte de resultados de análisis». Carta vertical, 1 hoja por turno (máx. 2).
- AGL: escribir solo si cambió (`storage.escribir_json`), estado técnico en `_estado`, vista declara `canales`; no se toca producción de AGL (5000/5001); lo publica el usuario.
- Sonnet escribe; **solo Opus ejecuta pruebas** (Tarea 7, tope 25 min).

## Review Focus
1. Muestra sin rango para su DDT o elemento vacío → «sin referencia» / «no medido», nunca «fuera de rango» ni error.
2. Dos tramos de DDT que se tocan (0–30, 30–61) → el DDT 30 usa uno solo, el de `ddt_desde` mayor.
3. Cambio de configuración en campo y luego «Publicar a campo» de AGL → el cambio de campo no se pierde.
4. Turno con varias variedades → DDT plan de la PRIMERA (orden de `turno_lotes`), igual en TS y Python.
5. Persona con «ver_resultados» de Zona-1 no ve muestras ni informe de Zona-2 (RLS y función, no solo pantalla).

---

### Task 1: sql/171 — tablas, permisos, configuración y muestras
**Files:** Create `sql/171_agrometricas_analisis.sql`, `pruebas/sql/171_agrometricas_analisis.sql`.
**Produces:**
- Tablas: `agm_analisis_tipos(codigo pk, nombre, activo, orden)`, `agm_analisis_elementos(codigo pk, nombre, unidad, orden)`, `agm_analisis_ddt_plan(variedad text, ddt int, pk(variedad,ddt))` con variedad `'*'` = todas, `agm_analisis_rangos(id, tipo, elemento, ddt_desde, ddt_hasta, minimo, maximo)`, `agm_analisis_config_cambios(id, objeto, antes jsonb, despues jsonb, cambiado_por, cambiado_en)`, `agm_analisis(id uuid pk, tipo, turno_ciclo_id, fecha, ddt, ca, k, na, no3, ph, ce, p numeric, observacion text, origen, id_appsheet, creado_*, editado_*, eliminado_*)` con índice (turno_ciclo_id, fecha).
- `alter table turno_lotes add column if not exists variedad text, add column if not exists orden int`; `fn_agm_publicar_turno_lotes` acepta y guarda ambos (parchar, no redefinir a ciegas).
- RPC: `fn_agm_analisis_config()` → jsonb {tipos, elementos, ddt_plan, rangos}; `fn_agm_analisis_config_guardar(p jsonb)` (acción `configurar`; escribe y anota en cambios); `fn_agm_analisis_guardar(p jsonb)` (acción `registrar` en la zona del turno; ddt = fecha − siembra; idempotente por id); `fn_agm_analisis_editar(p)`, `fn_agm_analisis_eliminar(p)` (lógico, motivo); `fn_agm_analisis_listar(p jsonb)` → {filas, total} paginado con filtros zona/turnos/tipo/ddt/variedad/temporada y por fila `turno, zona, ciclo, variedad (primera), lotes`, sin función por fila; `fn_agm_analisis_seguimiento(p_lunes date)` → turnos activos visibles × tipo activo × DDT plan en la semana con la muestra más cercana (±3 días).
- AGL: `fn_agm_analisis_exportar()`, `fn_agm_analisis_confirmar(jsonb [{id,huella}])`, `fn_agm_analisis_publicar_config(jsonb, leido_at)` (no pisa cambios de campo posteriores a `leido_at`), `fn_agm_analisis_cargar_appsheet(jsonb)`; purga al Terminar ciclo + confirmado (como 125), extender `fn_agm_purgar_bajadas` o función propia.
- Semillas: tipos EXTRACTOR, SAVIA; elementos CA,K,NA,NO3,PH,CE,P; ddt_plan '*' con los 7; rangos de Savia del arranque (solo si la tabla está vacía).
- Menú: activar pantalla `agrometricas_analisis` (en_menu false; entra por la ficha de Campo).
- [ ] Escribir `pruebas/sql/171_*.sql` (réplica `pg_qa`): guardar calcula DDT; idempotencia; zona ajena rechazada al leer y registrar; rango solapado toma ddt_desde mayor; publicar_config no pisa cambio de campo; exportar/confirmar/purga; corrida 171>171 sin error.
- [ ] Escribir la 171. Correr en DESARROLLO ×2 (Claude). Commit.

### Task 2: lógica pura AgroNoti
**Files:** Create `src/lib/agrometricas/analisisPuro.ts`, `pruebas/unit/agrometricas_analisis.test.mjs`.
**Produces:**
- `rangoPara(rangos: Rango[], tipo: string, elemento: string, ddt: number): Rango | null` (ddt_desde mayor gana).
- `evaluar(valor: number|null, rango: Rango|null): { estado: 'dentro'|'bajo'|'alto'|'sin_referencia'|'no_medido'; desviacionPct: number|null }` — % respecto al límite más cercano, 1 decimal.
- `ddtPlanDe(plan: DdtPlan[], variedad: string|null): number[]` (variedad propia o `'*'`).
- `lecturaAgronomica(serie: {ddt:number; elemento:string; estado:string; valor:number|null}[]): string[]` — frases cortas: fuera de rango por elemento, tendencia (sube/baja en las 3 últimas), «N muestras seguidas fuera».
- Pruebas: Review Focus 1, 2, 4; desviaciones exactas (Ca 1200 con 300–1000 → alto +20,0 %; pH 6.2 con 6.5–7 → bajo −4,6 %).
- [ ] Prueba primero, luego código. Commit.

### Task 3: pantalla AgroNoti — Muestras y Configuración
**Files:** Create `src/app/(app)/agrometricas/analisis/page.tsx`, `src/components/agrometricas/analisis/{PantallaAnalisis,FormMuestra,ListaMuestras,ConfigAnalisis,EditorObservacion}.tsx`, `src/lib/agrometricas/analisis.ts` (llamadas RPC); Modify `src/lib/campo/fichas.ts` (ficha `analisis_savia`: pantalla `agrometricas_analisis`, ruta `/agrometricas/analisis`, sin `proximamente`, `tambien: ['ver_resultados','registrar','configurar']`).
- Pestañas visibles según acción (Seguimiento `ver`, Muestras `registrar`, Resultados `ver_resultados`, Configuración `configurar`; quien solo ve no ve botones de guardar).
- FormMuestra: tipo, ciclo → turno (filtrado por ciclo, temporada activa, zonas), fecha (por defecto hoy UTC-6, editable), lotes/variedad/DDT de solo lectura, 7 campos numéricos (coma o punto), EditorObservacion (botones Negrita/Cursiva/Título/Lista → markdown; vista previa con `lib/manual/markdown.tsx`). Semáforo en vivo contra la configuración. Sin señal: «Necesitas señal para guardar».
- ConfigAnalisis: DDT plan por variedad (chips), rangos por tipo × elemento con varios tramos (agregar/quitar), tipos de muestra (agregar). Guardar → `fn_agm_analisis_config_guardar`.
- [ ] Commit (sin correr pruebas).

### Task 4: AgroNoti — Seguimiento, Resultados e informe
**Files:** Create `src/components/agrometricas/analisis/{Seguimiento,Resultados,GraficaElemento}.tsx`, `src/app/(app)/agrometricas/analisis/informe/page.tsx`, `src/components/agrometricas/analisis/InformeAnalisis.tsx`.
- Seguimiento: semana con flechas, filas turno × tipo × DDT plan con fecha y estado (hecho/pendiente/atrasado); tocar → Muestras lleno.
- Resultados: filtros (zona, turnos múltiple, DDT múltiple, variedad, tipo) con selector con búsqueda y única/múltiple; por turno: tabla por DDT (elemento, resultado, referencia, desviación, semáforo), observación técnica, gráficas por elemento (línea + banda de rango, reusar `GraficaLinea`), lectura agronómica. Botón «Informe gerencial».
- Informe: encabezado del Global Constraints; por turno detalle vertical (ciclo, turno, área, variedades, responsables), por DDT tabla + notas, gráficas al final; CSS de impresión carta vertical, `break-inside: avoid` por DDT, salto de página por turno; botón «Imprimir o guardar PDF».
- [ ] Commit.

### Task 5: AGL backend
**Files (AGL):** Create `backend/agrometricas_analisis.py`, `backend/agrometricas_analisis_puro.py`, `pruebas/prueba_agrometricas_analisis.py`; Modify `backend/server.py` (rutas `/api/agrometricas/analisis` GET listar/seguimiento, `/config` GET/POST, `/bajar`, `/publicar-config`, `/importar-appsheet`), `backend/seguridad.py` (submódulo `agrometricas_analisis` con ver/registrar/ver_resultados/configurar), publicación de lotes de turno con `variedad` y `orden`.
- Puro = mismas funciones y casos que la Tarea 2 (`rango_para`, `evaluar`, `ddt_plan_de`, `lectura_agronomica`).
- Bajada: `data/agrometricas_analisis/AAAA-MM.parquet`, verifica huella, confirma; estado en `data/agrometricas_analisis/_estado`. Escribe solo si cambió.
- Configuración: `data/agrometricas_analisis/config.json`; antes de publicar lee `config_cambios` de campo y los aplica; luego publica con `leido_at`.
- Importador: hoja «RegistroAnalisis» de `data_importar/DBAgroMetricas-Agrolibano.xlsx` (excluye hoja Usuarios y columnas de contraseña, como `agrometricas_importar.py`), sin mín./máx., enlace de turno como allí, banderas; temporada 2026-2027 también se sube con `fn_agm_analisis_cargar_appsheet`. `simular=True` no escribe.
- [ ] Commit en AGL `main` (sin publicar).

### Task 6: AGL vista
**Files (AGL):** Create `frontend/js/views/agrometricasAnalisis.js` (+ css), registrar en menú/T-Code y `canales: ['agrometricas_analisis']`; informe `frontend/reporte-analisis.html` + js (mismo diseño que AgroNoti, como `reporteTrasplante.js`).
- Mismas 4 pestañas; selector de temporada (incluye las pasadas); botón «Bajar de campo», «Publicar a campo», «Importar de AppSheet» (con simular primero). Escritorio solamente.
- [ ] Commit en AGL.

### Task 7: Pruebas (solo Opus, tope 25 min)
- AgroNoti: `npx tsc --noEmit`; `node --test pruebas/unit/agrometricas_analisis.test.mjs` y todo `pruebas/unit`; réplica `pg_qa` (`-c fsync=off`) con 171 y órdenes 125>171, 171>171, 158>171; clics a 412 px claro/oscuro en worktree (registrar, configurar, seguimiento, resultados, informe, usuario solo-ver sin botones, zona ajena).
- AGL: `prueba_agrometricas_analisis.py` en copia aislada, bajada contra desarrollo, importador simulado con el Excel real, vista e informe en Edge.
- Informe PASA/FALLA/SIN PROBAR; fallas vuelven a Sonnet.
