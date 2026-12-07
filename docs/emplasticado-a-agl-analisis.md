# Emplasticado → AGL · análisis (solo lectura, 2026-12-07)

> Pedido: el usuario dice que Emplasticado se alimenta de Maquinaria y quiere llevarlo también a AGL (AGL dueño, Supabase intermediario).
> Todo lo de §3 se midió en **producción, solo lectura** (`default_transaction_read_only=on`). Lo que no se pudo verificar está marcado **[NO VERIFICADO]**.
> Relacionado: `docs/maquinaria-fase1-analisis.md` (§2.11 planes), `sql/206_maquinaria_exportar_agl.sql`, AGL `backend/maquinaria_bajada.py` y `maquinaria.py` (/MQ01).

## 0. Resumen en 10 líneas

1. Emplasticado **no es un módulo con tablas propias**: es una pantalla (`/plan/APS`) que mide el **plan por lote** (`planes`, 75 filas) contra lo que los capturadores registran en **Maquinaria** (`registro_detalle` de la labor «Emplasticado», 200 líneas). Todo cuelga de tablas que `fn_maq_exportar` (sql/206) **ya baja**.
2. Por eso, para tener Emplasticado en AGL **no falta ninguna tabla ni columna del lado de datos**: falta la **pantalla/cálculo en AGL** y la **vía del plan al revés** (AGL → Supabase), que hoy no existe (el plan se escribe en AgroNoti, por Excel o a mano).
3. Producción hoy: plan 2026-27 = **1.177,22 mz** en 75 lotes; avance Emplasticado = **1.117,31 mz** (94,9 %), 166 registros, 68 lotes, 81 días con trabajo, 1.131 h-máquina, rendimiento medio **1,01 mz/h**.
4. Hallazgos que conviene decidir antes de construir: (a) el plan es el **área bruta**, no la neta (66 de 75 filas); (b) 127 de 200 líneas (771 mz) tienen fecha **anterior al inicio de la temporada** 2026-27; (c) desde noviembre la **etapa** se deja en blanco (20 líneas); (d) 7 lotes avanzaron en dos etapas pero el plan tiene una sola; (e) dos lotes con plan **intercambiado** (1002-040 / 1002-045); (f) 24 grupos «mismo lote, día y mz» en dos equipos (¿división legítima o doble registro?).
5. **Riesgo técnico mayor para AGL**: al editar una labor, AgroNoti **borra y vuelve a insertar** el detalle (`RegistroForm.tsx` líneas 451–460) con ids nuevos, y la bajada de AGL es **upsert sin borrar**: las líneas viejas quedarían como fantasmas y el avance saldría inflado. Hay que marcarlas (ver §4.3).
6. Recomendación: **módulo propio «Emplasticado» en AGL** (no una pestaña de /MQ01), que reutiliza la bajada de /MQ01, con plan publicado por AGL a Supabase (patrón `fn_lab_publicar_lotes`) y AgroNoti calculando avance leyendo el plan publicado.

---

## 1. Qué es y cómo se usa hoy

### 1.1 Pantallas y rutas

| Ruta / archivo | Qué hace |
|---|---|
| `/plan` | Redirige a `/plan/APS` (`src/app/(app)/plan/page.tsx`). |
| `/plan/APS` (`plan/[proceso]/page.tsx` + `components/plan/PlanProceso.tsx`) | Título «Emplasticado · Preparación de suelo, proceso APS de SAP». Solo existe el proceso **APS** (`PANTALLA = { APS: 'plan_aps' }`; LEV y COS se retiraron). Temporada elegible (por omisión la activa), 4 tarjetas (Planificado, Ejecutado, Pendiente, % Avance) y 4 pestañas. |
| Pestaña **Plan vs avance** | «Avance por zona y etapa» (tabla con subtotal por zona), «Avance por etapa» (barras 1/2/3) y tabla «Resumen APS» por lote (UT, nomenclatura, zona, etapa, planificada, ejecutada, pendiente, %, proveedor plástico, fecha de inicio). Botón Exportar a Excel. |
| Pestaña **Avance diario** | Rango de fechas (por omisión últimos 30 días), una tarjeta por día con sus líneas (UT, tarea, proveedores, mz) y total del día. Exportar. |
| Pestaña **Por proveedor** | Área por (plástico, manguera) y «proveedor por lote» (cuando un lote llevó dos rollos). Exportar. |
| Pestaña **Editar el plan** | Tabla editable en línea: Etapa (1/2/3), Á. planificada, Con moto; área en blanco = el lote sale del plan; edición masiva y eliminar; botón **Importar** (`ImportarPlan.tsx`, plantilla Excel UT / Nomenclatura / Zona / Area Neta / Etapa / Area Plan / Con Moto). |
| `/plan/APS/reporte` (`reporte/page.tsx`) | **Reporte para gerencia** imprimible con identidad corporativa (membrete, KPI, avance por zona/etapa, lotes ejecutados, avance diario). Calcula **acumulado desde el inicio de la temporada hasta la fecha de corte** (`hasta`): reimprimir un correo viejo da los mismos números de ese día. |
| `/admin/catalogos` | Catálogo de Labores: casilla **«Seguimiento de emplasticado»** (`labores.seguimiento_emplasticado`) y casillas «proveedor de plástico/manguera» por labor. |
| Menú | `lib/navegacion/destinos.ts`: «Emplasticado» → `/plan/APS`, pantalla `plan_aps`. |

### 1.2 Permisos (matriz de la base, sin roles en el código)

Pantallas `plan_aps` («Plan de mecanización», acciones ver/crear/editar/eliminar/exportar) y `plan` (el grupo; la página acepta cualquiera de las dos). En **producción** hoy:

| Rol | `plan_aps` | `plan` |
|---|---|---|
| Torre de Control | ver, crear, editar, exportar | ver, crear, editar, exportar |
| Jefe de Zona | ver, exportar | ver |
| Digitador de Campo | ver | ver |
| Invitado | ver | ver |

Nadie tiene «eliminar» (quitar un lote del plan). La RLS de `planes` usa `fn_tiene_permiso('plan', …)`.

### 1.3 Qué se captura en campo (y dónde)

No hay formulario propio de Emplasticado. El capturador usa el formulario normal de **Labores** (`components/registro/RegistroForm.tsx`) dentro de un **ticket → horómetro → registro**:

1. Elige la **labor** «Emplasticado» (única con `seguimiento_emplasticado = true`, de 45 labores) y la **tarea SAP** (`T100`, proceso APS).
2. Agrega **ubicaciones técnicas** (lotes de la temporada). Por cada lote puede agregar **varias líneas**: una por proveedor, con su área.
3. Por línea guarda en `registro_detalle`: `avance_mz`, `ciclo`, `fecha`, y — **solo si la labor lo pide** — `proveedor_plastico_id` y `proveedor_manguera_id` (`usa_proveedor_plastico/manguera`).
4. **Etapa (1–3)**: un solo selector por registro, solo visible si la labor tiene el seguimiento. «Déjalo así y el avance se imputa a la etapa en que el lote está planificado» → **vacío = etapa del plan**.
5. **Horas**: el horómetro da `horas_maquina`; las labores del horómetro las reparten (`horas_notificadas`, `ajustarHorasDelHorometro`), proporcional a manzanas, y quedan en `registro_detalle.horas_maquina` (+ `horas_manual`). Un disparador impide que las labores sumen más horas que el horómetro.
6. `registro_detalle.con_moto` **existe pero el formulario no lo captura** (77 de 200 líneas en null, 121 en falso, 2 en verdadero). El «con moto» que se usa es el del **plan**.

**Quién lo mira:** Torre de Control (revisión por lotes en `/labores`, procesos del ticket Registrando → Revisando → Notificado en SAP), jefes de zona (solo consulta y Excel) y la gerencia (reporte imprimible). Estado de los 166 registros de Emplasticado: 119 NOTIFICADO (72 %), 4 REVISANDO cerrado, 18 REVISANDO abierto, 25 REGISTRADO.

---

## 2. Modelo de datos exacto

### 2.1 Tablas (producción)

| Tabla | Columnas relevantes | Filas |
|---|---|---|
| `planes` | `id, temporada_id, lote_temporada_id, proceso_id, etapa smallint (1–3), area_plan numeric, con_moto bool, comentario, created_by, created_at, updated_at`. Único `(lote_temporada_id, proceso_id, etapa)`. RLS por `fn_tiene_permiso('plan',…)`. | 75 (todas 2026-27, proceso APS, creadas el mismo instante 2026-09-07) |
| `registro_detalle` | `id, registro_id, lote_temporada_id, avance_mz, fecha, ciclo int, etapa smallint, con_moto, proveedor_plastico_id, proveedor_manguera_id, horas_maquina, horas_manual, comentarios, usuario_id, created_at, id_legacy` | 2.686 (200 de Emplasticado) |
| `registros` | `id, ticket_id, horometro_id, temporada_id, fecha, labor_id, tarea_id, implemento_id, implemento_fisico_id, horas_notificadas, comentarios, usuario_id…` | 2.181 |
| `horometros` | `equipo_id, fecha, turno, horometro_inicial/final, horas_maquina, horas_hombre, operador_id…` | — |
| `labores` | `…, seguimiento_emplasticado bool, usa_proveedor_plastico bool, usa_proveedor_manguera bool` (solo «Emplasticado» tiene las tres en true; «Troco Acarreo Materiales Emplasticado» NO tiene el seguimiento) | 45 |
| `proveedores` | `nombre, tipo ('PLASTICO'/'MANGUERA'), activo` | 6 (3 plástico: Olefinas S.A, Polytec, Shandong Sunburst; 3 manguera: Rivulis T-Tape, Greenplains Apollo China, Naandanjain-Shapin-Btf) |
| `procesos_sap`, `tareas_sap` | proceso `APS/LEV/CAT` (el nombre de código real de Cosecha es **CAT**, no COS); `tareas_sap.proceso_id` | 3 procesos |
| `lotes_temporada` | `lote_id, temporada_id, zona_id, area_bruta, area_neta, activo, ciclo` (los 75 lotes con plan tienen ciclo) | 94 en 2026-27 (93 activos) |
| `lotes`, `zonas`, `temporadas` | UT = `lotes.nomenclatura` («1001-010»); nombre = `lotes.nombre`; zona `responsable` = «encargado» | — |
| `equipos`, `perfiles`, `tickets` | para equipo, quién capturó, estado/proceso | — |

### 2.2 Funciones y vistas (definición vigente)

- `fn_labores_del_proceso(temporada, proceso)` → labores con avance en el proceso; la de `seguimiento_emplasticado` sale primero y es **la que se mide** (sql/21).
- `fn_plan_avance_lote(temporada, proceso, labor, hasta)` → **una fila por lote** con plan o avance (sql/15). *(Quedó también la sobrecarga vieja de 2 parámetros; inofensiva si nadie la llama.)*
- `fn_avance_por_zona_etapa(temporada, proceso, labor, hasta)` → por zona y etapa.
- `fn_avance_por_proveedor(temporada, proceso, labor)` y `fn_proveedor_por_lote(…)` → corte por proveedor (sql/13). **No filtran por fecha ni por labor «seguimiento» si `labor` es null.**
- `fn_avance_diario_emplasticado(temporada, labor, desde, hasta)` → una fila por lote y día con el texto de proveedores (con área de cada uno si hay más de uno) (sql/21).
- Vista `v_avance_diario` (security_invoker): línea de detalle con UT, zona, encargado, etapa, ciclo, labor, tarea, proceso, equipo, operador, proveedores, ticket y quién capturó.
- Otras que leen `planes` (no son de Emplasticado pero comparten tabla): `fn_tablero_avance/por_zona/por_lote`, `fn_avance_plan_por_labor` (pantalla «Rotación»), `v_desinfeccion_informe_ejecutivo`, `fn_eliminar_lote`, `fn_quitar_lote_de_temporada`.

### 2.3 Fórmulas

Sea **plan(lote)** = `sum(planes.area_plan)` del lote en el proceso (hoy 1 fila por lote) y **hecho(lote)** = `sum(registro_detalle.avance_mz)` de la labor de seguimiento, con `fecha <= corte`.

- **Avance por lote**: `mz_avance = hecho`; `mz_pendiente = max(plan − hecho, 0)`; `pct = round(hecho·100 / plan, 2)` (null si no hay plan o plan = 0). **No se topa en 100 %** y un lote pasado de plan no compensa a los demás en «Pendiente».
- **Totales de la pantalla**: Planificado = Σ plan; Ejecutado = Σ hecho de **todas las filas devueltas** (incluye lotes sin plan); Pendiente = Σ `mz_pendiente`; % = Ejecutado / Planificado.
- **Por zona y etapa**: plan de la fila = Σ plan por (zona, `planes.etapa`); hecho = Σ avance agrupado por (zona, `coalesce(rd.etapa, plan.etapa)`); %= hecho/plan. Es decir, **una línea sin etapa cae en la etapa del plan; una línea con etapa distinta cae en la etapa capturada**, y esa etapa puede no tener plan.
- **Por proveedor**: Σ `avance_mz` por (nombre de plástico, nombre de manguera) con «Sin proveedor» como comodín; % del total = mz / Σ mz del cuadro; # de lotes y # de líneas distintos.
- **Con moto / sin moto**: hoy solo es **dato del plan** (`planes.con_moto`, `bool_or` si hubiera varias etapas) y se exporta como «Con Moto / Sin Moto / N/E» según `registro_detalle.con_moto` (casi siempre vacío). No hay cumplimiento «con moto vs sin moto» calculado en ninguna parte.
- **Rendimiento / costo**: **no existen** en la pantalla. Se pueden derivar de `registro_detalle.horas_maquina` y `tarifas_puesto` (esta última ya baja a AGL; el cruce equipo → puesto de trabajo → tarifa **[NO VERIFICADO]**).

**Fallo latente** de `fn_avance_por_zona_etapa`: el CTE `hecho` hace `left join planes pl` solo por lote y proceso (no por etapa); si un lote tuviera **dos** filas de plan (etapas 1 y 2, permitido por la restricción única), su avance se duplicaría. Hoy no pasa (0 lotes con más de una fila), pero al publicar plan desde AGL hay que impedirlo o corregir la función.

---

## 3. Medidas reales en producción (solo lectura, 2026-12-07)

### 3.1 Plan

| Dato | Valor |
|---|---|
| Temporada con plan | Solo **2026-2027** (activa, 2026-08-01 → 2027-07-31). 2025-26 y 2027-28 sin plan. |
| Filas / lotes distintos | 75 / 75 (ningún lote en dos etapas) |
| Área planificada | **1.177,22 mz** = etapa 1: 28 lotes 521,79 · etapa 2: 22 lotes 358,22 · etapa 3: 25 lotes 297,21 |
| Por zona | Zona-1: 23 lotes 320,26 · Zona-2A: 14 lotes 308,39 · Zona-3A: 14 lotes 235,68 · Zona-3B: 24 lotes 312,89 |
| Con moto | 70 con moto, 5 sin moto, 0 nulos |
| Lotes de la temporada | 94 (93 activos), área neta 1.149,88 mz → **18 lotes agrícolas activos sin plan** |
| `area_plan` vs lote | **66** filas = área bruta exacta; 4 distintas; 5 en cero. Por eso 67 de 75 planes superan el área **neta** (no es error: el plan es la bruta). Ratio plan/neta: mín 0, promedio 1,09, máx 2,18 |

### 3.2 Avance (labor Emplasticado)

| Dato | Valor |
|---|---|
| Líneas / registros / lotes | 200 / 166 / 68 |
| Manzanas | **1.117,31 mz** (de las cuales 1.108,17 en lotes con plan y 9,14 en «BOMBA-6_(I&D)», sin plan) |
| Rango de fechas | 2026-04-15 → 2026-12-06 · **81 días con registro** · promedio 13,79 mz/día · máximo 26,11 mz/día |
| Plan contra hecho (lotes con plan) | 67 lotes con plan y avance · **60 completos** (≥ plan) · 8 con plan y sin avance · 1 con avance y sin plan · 2 pasados de plan |
| Horas-máquina | 1.131 h (= `horas_notificadas`); rendimiento medio **1,01 mz/h** (mediana 1,00; mín por línea > 0,2 y máx < 3, es decir sin extremos) |
| Por equipo | T6603-A87: 530,48 mz / 527 h (1,01) · A84: 319,00 / 276 (1,16) · A92: 186,70 / 232 (0,80) · A90: 22,17 / 20 · A97: 20,92 / 31 (0,67) · A67: 19,00 / 17 · A93: 9,90 / 14 · A98: 6,14 / 8 · A80: 3,00 / 6 |
| Etapa capturada | etapa 1: 78 líneas 511,15 mz (28 lotes) · etapa 2: 65 líneas 337,57 (23) · etapa 3: 37 líneas 191,41 (17) · **sin etapa: 20 líneas 77,18 mz (8 lotes)** |
| Por zona (hecho vs plan) | Zona-1: 254,90 / 320,26 · Zona-2A: 308,39 / 308,39 · Zona-3A: 235,68 / 235,68 · Zona-3B: 309,20 / 312,89 · sin zona: 9,14 (BOMBA-6). Dos zonas coinciden **exactamente** con el plan (ver §3.4). |
| Estado de los 166 registros | NOTIFICADO 119 · REVISANDO 22 · REGISTRADO 25 |

Por mes (líneas · mz · h): abr-2026 22 · 163,30 · 151 / may 56 · 347,85 · 301 / jul 49 · 259,79 · 297 / ago 16 · 77,78 · 97 / oct 12 · 69,50 · 81 / nov 37 · 172,09 · 169 / dic (hasta el 6) 8 · 27,00 · 35.
Por semana (mz): hay **huecos** de varias semanas (fines de mayo a fines de junio, 17-ago a 19-oct, semana del 9-nov); el trabajo se concentra en abr-may, jul y nov.

Proveedores (líneas · mz · lotes):

| Plástico | Manguera | Líneas | mz | Lotes |
|---|---|---|---|---|
| Olefinas, S.A | Rivulis T-Tape | 92 | 561,21 | 31 |
| Polytec | Greenplains Apollo China | 31 | 161,53 | 14 |
| Shandong Sunburst | Greenplains Apollo China | 26 | 132,46 | 13 |
| Shandong Sunburst | Naandanjain-Shapin-Btf | 18 | 89,97 | 6 |
| Olefinas, S.A | Naandanjain-Shapin-Btf | 9 | 75,26 | 5 |
| (sin plástico) | Greenplains Apollo China | 10 | 40,18 | 5 |
| (sin) | (sin) | 5 | 27,00 | 2 |
| Polytec | Naandanjain-Shapin-Btf | 4 | 19,70 | 2 |
| Polytec | Rivulis T-Tape | 5 | 10,00 | 3 |

Plástico: Olefinas 636,47 mz (57 %) · Shandong 222,43 · Polytec 191,23 · sin dato 67,18. Manguera: Rivulis 571,21 · Greenplains 293,99 (+40,18 con plástico sin dato = 334,17) · Naandanjain 184,93.

### 3.3 Anomalías encontradas (con cifras)

| # | Anomalía | Cifra | Gravedad / lectura |
|---|---|---|---|
| A1 | **Fechas fuera de temporada**: líneas anteriores a 2026-08-01, atribuidas a «Temporada 2026-2027» | 127 de 200 líneas, **770,94 mz (69 %)**, del 15-abr al 31-jul | Alta: o la temporada 2026-27 arrancó en la práctica en abril, o hay que reasignar. Ninguna línea después del fin. Ninguna con `temporada_id` del registro distinta de la del lote. |
| A2 | **Etapa en blanco** desde noviembre | 20 líneas, 77,18 mz: oct 0 de 12, **nov 12 de 37, dic 8 de 8** | Media: cambió la costumbre (se deja «igual que el plan»). El avance por etapa depende de esa regla. |
| A3 | **Lotes con avance en dos etapas** | 7 lotes: 1002-050, -060, -070, -170, -180, 1003-170 (etapas 1 y 2) y 1003-190 (1 y 3) | Media: el plan tiene una sola etapa por lote; la otra etapa sale con avance y sin plan en el cuadro por zona/etapa. |
| A4 | **Etapa de la línea ≠ etapa del plan** | 11 líneas | Media (mismo origen que A3). |
| A5 | **Avance mayor que el plan** | 1003-190: 3,71 vs 2,60 mz · 1001-040: 9,00 vs 8,99 | Baja (la segunda es redondeo). |
| A6 | **Lote con avance y sin plan** | «BOMBA-6_(I&D)»: 2 líneas, 9,14 mz, tarea **«SERVICIO»** (fuera de APS), sin zona | Media: no es un lote agrícola; entra a «Ejecutado» y lo infla 9,14 mz. |
| A7 | **Plan sin avance** | 8 lotes con plan y sin trabajo (de ellos, hasta 5 con plan en 0 y 1 inactivo: 1003-150, -200, -210, -215, -140) — **[NO VERIFICADO]** cuántos de los 8 son los de plan 0 | Baja/media. |
| A8 | **Plan en 0** | 5 filas (1003-140, -150 [inactivo], -200, -210, -215): el lote «está en el plan» con 0 mz | Baja. |
| A9 | **Plan intercambiado** | 1002-040 plan 10,72 / bruta 20,00 · 1002-045 plan 20,00 / bruta 10,72 | Media: parecen los valores cruzados entre dos lotes (digitación). 1002-110 y -120 también difieren de la bruta (41,79 vs 48,75; 30,98 vs 36,14), posiblemente a propósito. |
| A10 | **«Mismo lote, mismo día, mismas mz, 2 equipos distintos, mismo ticket»** | **24 grupos = 48 líneas, 293,96 mz** (sobreconteo máximo 146,98 mz, 13 %); equipos A84+A87 en 13 grupos, A87+A92 en 6; en 4 grupos también coinciden las horas | **Ambigua**: puede ser un lote repartido entre dos máquinas (7 + 7 = 14 mz) o doble registro. Solo 2 lotes pasan el plan, lo que favorece la lectura «división legítima». **Necesita respuesta del usuario**. La regla segura es alertar solo cuando el **total del lote > plan**. |
| A11 | **Sin proveedor** donde la labor lo exige | sin plástico: 15 líneas (67,18 mz); sin manguera: 5 líneas (27,00 mz); los de noviembre-diciembre (12 y 3 sin plástico) | Media. |
| A12 | **Horas** | máx 11 h por línea; ninguna > 12 h; 0 líneas con horas nulas ni manuales; rendimiento sin extremos | Sin hallazgos. |
| A13 | **Registros huérfanos** (sin horómetro/equipo/ticket) | 0 | Sin hallazgos. |
| A14 | **Avances de otras labores del mismo proceso** NO entran en el plan (por diseño): Romplow 4.927,85 mz, Reforzado de Plástico 2.355,55, Aplicación Herbicida 1.496,06, Rotatil 1.301,98, Surcador 1.192,46, Roma 746,74, Gancho 615,87 | — | Aviso: el plan APS es del emplasticado, el resto del proceso se mide por otras vías. |
| A15 | **Registros todavía sin notificar** | 47 de 166 (28 %) | El avance que ve la gerencia incluye trabajo aún no revisado. |

---

## 4. Qué baja hoy `fn_maq_exportar` y qué falta

### 4.1 Ya baja (sql/206 + `maquinaria_bajada.py`, 27 tablas)

Con id: `tickets, horometros, registros, registro_detalle, equipos, familias_equipo, operadores, labores, categorias_labor, implementos, implementos_fisicos, puestos_trabajo, tarifas_puesto, proveedores, contadores_equipo, departamentos, **planes**, lotes, lotes_temporada, temporadas, zonas, tareas_sap, **procesos_sap**, perfiles`; puentes: `labores_implementos, labores_implementos_fisicos, labores_tareas`. Cada fila viaja con **todas sus columnas** (`to_jsonb(x)`), por lo que ya llegan `seguimiento_emplasticado`, `usa_proveedor_*`, `etapa`, `con_moto`, `proveedor_*_id`, `horas_maquina`, `ciclo`, `area_bruta/neta`, `proceso_id`. **Quitan** `perfiles.whatsapp` y de `zonas`: `correo_electronico, telefono, responsable`.

Estado en AGL: `data/maquinaria/` **todavía no existe** en mi copia (la bajada de /MQ01 no se ha corrido o no está en esta carpeta) **[NO VERIFICADO en la PC real del usuario]**. /MQ01 hoy solo ofrece Tickets, Horómetros, Labores, Catálogos y Resumen; **ninguna vista de Emplasticado/plan** (`grep emplast` en `backend/*.py` solo encuentra un nombre de equipo).

### 4.2 Qué falta (en orden de importancia)

| # | Falta | Detalle |
|---|---|---|
| F1 | **Pantalla y cálculo de Emplasticado en AGL** | Reproducir plan vs avance, por zona/etapa/proveedor/día, sobre `data/maquinaria/*.json`. Es **todo cálculo local**: sin tablas nuevas para lectura. |
| F2 | **Encargado de zona** | `zonas.responsable` no baja (se quita a propósito). AGL ya tiene su catálogo de zonas; usar ese, o quitar «encargado» del tablero. |
| F3 | **Vigencia de las líneas de detalle** | Ver §4.3: sin esto el avance se infla. |
| F4 | **Publicación del plan AGL → Supabase** | Función nueva tipo `fn_plan_publicar` (§5.3) + marca de «plan publicado por AGL» + cerrar la edición/importación en AgroNoti. Hoy `planes` solo se escribe desde AgroNoti. |
| F5 | **Identidad de lote entre sistemas** | AGL conoce lotes por **UT + temporada + ciclo + variedad** (`labores_lotes.py`, `inyeccion_areas.leer`), AgroNoti por `lotes_temporada.id`. Hay que resolver `(temporada, UT)` → `lotes_temporada.id` dentro de la función (como `fn_lab_publicar_lotes` resuelve la zona). `lotes_temporada.ciclo` ya existe y los 75 lotes con plan lo tienen. |
| F6 | **Costo** (opcional) | Horas × tarifa de puesto: `tarifas_puesto` y `puestos_trabajo` ya bajan; falta definir cómo se liga equipo/implemento → puesto **[NO VERIFICADO]**. Costos reales por lote van a AGL (visión del usuario: «costos solo AGL»). |
| F7 | **Alertas de calidad de datos** (A1–A15) | Se calculan en AGL al leer, no hace falta nada en la base. |

### 4.3 Riesgo: el detalle editado deja filas fantasma en AGL

- `RegistroForm.tsx` (edición de una labor): `delete from registro_detalle where registro_id = X` y luego `insert` de las líneas nuevas → **ids nuevos** cada vez que alguien edita una labor ya guardada.
- `maquinaria_bajada.py` hace **upsert por id y no borra**; lo que ya no llega se cuenta como `ya_no_en_campo` pero **sigue en el archivo**.
- Resultado: el `registro_detalle` viejo y el nuevo conviven en AGL → mz y horas **duplicadas** en cualquier suma.
- Solución mínima (sin cambiar sql/206): al leer, marcar **vigente** solo lo visto en la última bajada completa (la bajada ya calcula `vistas` por tabla; guardarlo como `_visto_en = <bajada>` y excluir lo demás), o bien una columna `_baja` cuando `ya_no_en_campo`. Hay que decidirlo en la fase de «purga y edición» de Maquinaria (ya pendiente), **no solo para Emplasticado**: lo mismo afecta a `/MQ01` Labores hoy.
- Prueba para el recorte: contar líneas de Emplasticado con `registro_id` ya existente y sumar mz por `registro_id` antes y después de una edición.

---

## 5. Propuesta de pantalla en AGL

### 5.1 Recomendación: **módulo propio** «Emplasticado» (T-code nuevo, p. ej. `/EM01` — verificar que no choque en /SE02), no una pestaña de /MQ01

Razones: (1) /MQ01 es operativa y de auditoría (tickets, horómetros, continuidad); Emplasticado es **plan contra real para gerencia**; (2) llevará **plan editable** (permiso y hoja de carga propios) y **publicación a campo**, como /LC01 (Labores Culturales); (3) la audiencia es distinta (gerencia, jefes de zona vs. Torre de Control); (4) permite su propio permiso en /SE01. **Comparte** el motor de lectura: `maquinaria_bajada.leer_tabla(...)` y la huella de `data/maquinaria` (un módulo nuevo `backend/emplasticado.py` en el estilo de `maquinaria.py`: caché en memoria por huella, carga inmediata).

### 5.2 Qué ve primero la gerencia (pestaña «Resumen», carga inmediata)

Tarjetas: **Planificado** (1.177 mz) · **Ejecutado** (1.117 mz) · **% de avance** (94,9 %) · **Pendiente** (lotes con trabajo por hacer) · **Lotes terminados / total** (60 de 75) · **Mz esta semana** y **proyección de fin** (a ritmo de las últimas 3 semanas) · **Rendimiento** mz/h.

Gráficos que sí ayudan a decidir (cada uno responde una pregunta):

1. **Avance acumulado vs plan por semana** (línea del plan = lo planeado por etapa/fecha si AGL lo publica; si no, línea horizontal del total). *¿Vamos a llegar a tiempo?*
2. **Mz por día/semana** (barras) con la media móvil. *¿El ritmo es parejo o hay huecos?* (hoy hay huecos de semanas).
3. **Avance por etapa** (1/2/3) y por **zona** (barras plan vs hecho). *¿Dónde estamos atrasados?* (hoy Zona-1: 254,90 de 320,26 = 80 %).
4. **Lotes atrasados / sin empezar** (tabla corta ordenada por mz pendiente). *¿A quién le pregunto?*
5. **Por proveedor de plástico y de manguera** (barras apiladas y tabla plástico × manguera). *¿Cuánto compramos a quién y qué combinación se está usando?*
6. **Rendimiento mz/hora-máquina por equipo** (y línea de la media). *¿Qué máquina rinde menos?* (A92 0,80, A97 0,67 vs A84 1,16).
7. **Con moto vs sin moto** del plan contra lo hecho (solo útil si se empieza a capturar `con_moto`; hoy 77 de 200 en nulo → se omite hasta entonces).
8. **Calidad de datos** (semáforo con las anomalías A1–A15, cada una con la lista de líneas para corregir en AgroNoti).

Pestañas: **Resumen · Por lote** (tabla con filtro, semáforo de % y botón de detalle) **· Por zona y etapa · Por proveedor · Diario · Plan** (editor + importar/exportar Excel con listas desplegables de UT, etapa y moto, regla del proyecto) **· Calidad de datos**. Filtros: temporada, rango de fechas (con **corte** «al día X», igual que el reporte actual), zona, etapa, proveedor, equipo, con/sin moto, solo atrasados. Exportar a Excel y reporte imprimible (reutilizar `Corporativo`/estilo del Reporte de Trasplante de AGL).

**Decisiones que apoya:** reasignar equipos entre zonas, dónde meter más máquinas, cuándo comprar plástico/manguera y a quién, qué lotes se retrasan antes del trasplante, y cuál equipo revisar por bajo rendimiento.

### 5.3 Cómo se traspasa el PLAN a AGL como dueño

Patrón ya en producción para Labores Culturales: `labores_lotes.py` arma filas por **UT × ciclo × variedad** desde el Plan de Siembra (/RS01) + Trasplante (/TP01) (fecha y área reales si la UT está Terminada) y AGL las **publica** con `fn_lab_publicar_lotes` (reemplaza todo lo de la temporada). Para el plan de Emplasticado:

1. **Fuente en AGL**: tabla de plan por **UT** (+ ciclo) con `etapa`, `area_plan`, `con_moto`, `comentario` en el nuevo módulo (editable, con Excel). El **valor inicial** se propone desde lo que AGL ya sabe: `area_plan` = área del lote en Plan de Siembra/Trasplante (hoy el plan = área **bruta**, 66 de 75), y la **etapa** y «con moto» son decisión del usuario (**[NO VERIFICADO]** si `Ruta_Siembra.xlsx` trae una columna de etapa; el análisis de `ruta_siembra.py` no encontró referencias a «etapa»). Sublotes: el plan por lote principal debe sumar sus sublotes o publicarse por UT hija — **decisión pendiente** (hoy `lotes_temporada` de AgroNoti ya se publica con sublotes; confirmar si los 75 planes son por lote o por sublote).
2. **Función nueva** `fn_plan_publicar({temporada, proceso:'APS', planes:[{ut, etapa, area_plan, con_moto, comentario}]})` (security definer, permiso «Conexión AGL · publicar»): reemplaza los planes de esa temporada+proceso (se pierden los `id` de los planes, que no tienen llaves entrantes; sí hay que **actualizar `updated_at`** y marcar `origen = 'agl'`), resuelve `(temporada, UT)` → `lote_temporada_id`, **omite y devuelve** las UT que no existen o están inactivas (como `sin_zona` de la 202) y **rechaza** dos etapas para el mismo lote hasta arreglar el fallo latente de §2.3.
3. **AgroNoti**: la pestaña «Editar el plan» y «Importar» pasan a solo lectura (o desaparecen) cuando hay plan publicado por AGL; el cálculo de avance (`fn_plan_avance_lote`, reporte, etc.) **sigue en Supabase leyendo `planes`** — nada de esa parte cambia. Así el teléfono y la gerencia ven el mismo plan que AGL.
4. **Antes de publicar por primera vez**: bajar el plan actual de producción (75 filas, ya incluido en `fn_maq_exportar`), cargarlo como **semilla** en AGL, corregir A9 (plan intercambiado) y A8 (planes en 0), y que el primer «Publicar a campo» dé **cero diferencias** contra lo que hay hoy (misma verificación que se usó en sql/105).

---

## 6. Riesgos, decisiones y orden de construcción

### 6.1 Riesgos

| # | Riesgo | Mitigación |
|---|---|---|
| R1 | Filas fantasma por edición del detalle (§4.3) | Marca de vigencia en la bajada antes de mostrar nada. |
| R2 | Avance inflado/ambiguo: A10 (24 grupos, hasta 147 mz) | Preguntar al usuario; alerta solo si total del lote > plan. |
| R3 | A1: 69 % del avance fuera de temporada | Decidir si se reasigna o se acepta; el corte por temporada **no** debe filtrar por fecha (como hoy) sin esa decisión. |
| R4 | Etapa en blanco desde noviembre y lotes con dos etapas | Definir la regla (¿avance por etapa o solo por lote?) antes de pintar la gráfica por etapa. |
| R5 | Plan = área bruta (no neta): los gráficos de hectáreas/mz y el rendimiento deben decir «bruta» | Rotularlo; en AGL derivar del Plan de Siembra. |
| R6 | Un lote con dos planes duplica avance en `fn_avance_por_zona_etapa` | Corregir la función (unir por etapa también) o impedir 2 etapas al publicar. |
| R7 | Dos fuentes de plan durante la transición (AgroNoti escribe, AGL publica) | Interruptor «plan publicado por AGL» que bloquea la edición en AgroNoti. |
| R8 | Datos de plástico/manguera ausentes en nuevas líneas (15 sin plástico) | Hacerlo obligatorio en el formulario cuando la labor lo pide (decisión de producto) o alertar en AGL. |
| R9 | La bajada de AGL es manual y aún no se ha corrido [NO VERIFICADO] | Primero correr la bajada de /MQ01 en la PC real y comparar totales con §3 (esperado: 200 líneas, 1.117,31 mz, 166 registros). |

### 6.2 Decisiones para el usuario (con recomendación)

1. **¿Módulo propio o pestaña en /MQ01?** → **Módulo propio** (§5.1).
2. **¿Quién es dueño del plan: AGL (publica) o sigue en AgroNoti por Excel?** → **AGL**, con semilla del plan actual y corrección de A8/A9.
3. **¿El plan es por lote principal o por sublote?** → confirmar; recomendación: **por UT tal como la maneja el Plan de Siembra** (igual que Labores Culturales), con interruptor «Ver sublotes».
4. **¿El plan se mide contra bruta o neta?** → **bruta** (así está hoy), rotulado.
5. **A1:** ¿las líneas de abril a julio pertenecen a la temporada 2026-27? → si sí, ajustar fecha de inicio de la temporada (o dejarlas); si no, reasignar. Recomendación: **no tocarlas, mostrar el aviso** hasta que el usuario decida.
6. **A10:** ¿dos máquinas reportando el mismo lote y día con las mismas mz es división del lote o doble registro? → respuesta del usuario; **no se corrige nada solo**.
7. **Etapa:** ¿se vuelve obligatoria o se calcula? → recomendación: **obligatoria en la captura** (o derivada por AGL del plan de etapas) y alertar los 20 blancos.
8. **«Con moto»:** ¿se captura por línea? → si no hay interés, **quitar la columna** de `registro_detalle` del tablero; si lo hay, agregar el campo al formulario.
9. **Costos:** ¿horas × tarifa en este módulo o solo en el módulo de costos de AGL? → recomendación: **solo en AGL, módulo de costos**, y aquí un enlace (visión «costos solo AGL»).
10. **BOMBA-6 (9,14 mz «SERVICIO»):** ¿excluir del plan? → recomendación: **excluir del Ejecutado** salvo que tenga plan.

### 6.3 Orden de construcción (pasos pequeños; nada a producción sin «pasa a producción»)

1. **Verificar la bajada**: correr /MQ01 «Bajar» en la PC real y comparar con §3 (200 líneas, 1.117,31 mz, 75 planes). Sin código nuevo.
2. **Marca de vigencia** de `registro_detalle` en `maquinaria_bajada.py` (R1) + prueba con un registro editado.
3. **`backend/emplasticado.py` (solo lectura)** con el cálculo de plan vs avance por lote/zona/etapa/proveedor/día/equipo y la lista de anomalías; **pruebas contra los números de §3** (datos reales) y una prueba sintética (lote con dos etapas, línea fantasma).
4. **Vista /EM01 de solo lectura** (Resumen + Por lote + Diario + Calidad) con carga inmediata, verificada a mano en Chrome con los datos reales; permisos en /SE01 (`emplasticado`: ver, plan, publicar) y alta en /SE02 (lo hace el usuario).
5. **Gráficos** (puntos 1–6 de §5.2), uno por vez, con datos reales.
6. **Editor del plan en AGL** (semilla desde `planes`, importar/exportar Excel con listas desplegables) — aún sin publicar.
7. **sql nuevo** `fn_plan_publicar` + `planes.origen` + corrección de `fn_avance_por_zona_etapa` (unión por etapa); pruebas SQL con rollback y réplica (órdenes de corrida); correr en desarrollo ×2.
8. **Botón «Publicar a campo»** del plan + comparación «0 diferencias» contra producción.
9. **AgroNoti**: plan solo lectura cuando hay publicación de AGL; QA con agente nuevo (clics a 412 px, claro/oscuro).
10. Pase a producción en el orden habitual: código → Vercel → SQL ×2 → el usuario publica AGL → «Publicar a campo» → verificación solo lectura.

### 6.4 Lo que no se pudo verificar

- La bajada de /MQ01 en la PC real del usuario (no hay `data/maquinaria` en esta copia).
- Si `Ruta_Siembra.xlsx` / el Plan de Siembra de AGL ya trae etapa de emplasticado o el plan por lote de APS.
- Si los 75 planes son por lote principal o por sublote en relación con los sublotes de AGL.
- Cuántos de los 8 lotes «plan sin avance» son los de plan 0.
- El cruce equipo → puesto de trabajo → tarifa para costo por hora.
- Si el T-code propuesto (`/EM01`) está libre en AGL.
- Interpretación de A10 (división legítima o doble registro) y de A1 (inicio real de la temporada).
