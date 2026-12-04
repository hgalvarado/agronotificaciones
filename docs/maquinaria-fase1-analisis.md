# AGL como dueño de Maquinaria, Labores y Horómetros · Fase 1 (análisis 2026-12-02)

> Pedido del usuario: «AGL manda, Supabase es solo intermediario». Esta Fase 1 pasa a AGL los catálogos y el plan
> de **maquinaria / labores / horómetros** que hoy viven solo en AgroNotificaciones. Modelo: `docs/agl-fuente-unica.md`
> (Fase A: zonas, temporadas, estaciones, turnos; `sql/105` + `backend/catalogos_campo.py`).
>
> **Este documento es un análisis de SOLO LECTURA. No se cambió código, datos ni bases.**
>
> Cómo se midió: producción de AgroNoti (`ooxoqopaiavfhfxxtzgh`) por `psql` en solo lectura (2026-12-02); AGL de
> producción = `Torre Control dv\data` (OneDrive del usuario, 2026-12-02); código de `src/` y `sql/` de la rama
> `desarrollo`. Los cruces por nombre/código se hicieron con texto normalizado (sin mayúsculas, espacios ni guiones).
> Lo que NO se pudo verificar está marcado «no verificado».

## 0. Resumen en 8 líneas

1. **Equipos: casi resuelto.** AGL ya tiene la flota (/TL04, 70 equipos) y AgroNoti tiene 70; **69 cruzan por
   código**. Sobra 1 de cada lado (`T6410-A39` solo en AGL; `CAT-120G` solo en AgroNoti, 0 horómetros). Las 34 bombas
   de riego ya nacieron de AGL (Motores, `sql/130`); faltan solo los 36 tractores y sus datos (familia, contador SAP).
2. **Personal: AGL ya tiene casi todo** en Líneas Telefónicas (`catalogo_personas`, 66): **62 de los 66 coinciden** por
   nombre con los 118 «operadores» de AgroNoti. Los 53 que solo son «OPERADOR» (sin correo/teléfono) no están en AGL.
3. **No existe equivalente en AGL** para: familias, puestos de trabajo, tarifas por puesto, implementos (25) y físicos
   (94), labores de maquinaria (42), categorías de labor (3), proveedores de plástico/manguera (6), contadores,
   plan de Emplasticado/preparación de suelo (75). Hay que crear pantallas nuevas.
4. **Cuidado con los nombres:** AGL ya tiene «labores» (`planificador/labores_catalogo`, A10 Trasplante…, labores
   *culturales* con jornal por mz) y «departamentos» (Ferti-Riego/Fito-Proteccion, de SAP) y «objetivos» (7, de
   Inyección). **Son otros conceptos** con el mismo nombre; no se mezclan sin decisión del usuario.
5. **Mucho uso real:** 1.969 horómetros (31 equipos, 49 operadores), 2.037 registros de labor (41 labores,
   1.998 con implemento), 282 tickets, 2.497 detalles, ~70 funciones y 6 vistas dependen de estas tablas.
6. **Hay 3 tablas vacías con tarifas/categorías** (`categorias_equipo`, `tarifas_equipo`, `tarifas_labor`: 0 filas):
   candidatas a **Borrar** (con respaldo).
7. El patrón de publicación de la 105 sirve tal cual (id de AGL por fila, vista previa, huella, nunca borrar lo
   referenciado). Nuevo: aquí hay **tablas hijas con CASCADE** (`labores_*`, `contadores_equipo`, `tarifas_puesto`)
   que obligan a «desactivar, nunca borrar».
8. Orden recomendado: 7 sub-bloques pequeños, cada uno probable y reversible (§4). Primero equipos (ya casi
   empatado), al final el plan de Emplasticado.

## 1. Reglas (las de `agl-fuente-unica.md` §1, más las que esta fase agrega)

1. AGL → Supabase en una sola dirección, con el usuario técnico «Integración AGL», función `fn_agl_publicar_*` con
   `simular: true` (vista previa + huella) y publicación real que exige la misma huella.
2. Cruce por `agl_id` (columna nueva en cada tabla) y, la primera vez, por llave natural normalizada. **Los ids de
   Supabase no cambian** (tickets, horómetros, registros apuntan a ellos).
3. **Nunca se borra** lo referenciado: sale de AGL = `activo = false`. Las FK con `ON DELETE CASCADE` hacia hijas
   (`labores_implementos`, `labores_implementos_fisicos`, `labores_tareas`, `contadores_equipo`, `tarifas_puesto`)
   harían desaparecer relaciones si alguien borrara el padre: la publicación solo desactiva.
4. Columnas propias de AgroNoti que AGL no tiene no se tocan (`visible_app`, `en_mantenimiento`, `seguimiento_emplasticado`,
   `usa_proveedor_*`, `es_salario_minimo`…) hasta decidir si pasan a AGL.
5. Fechas UTC-6; sin roles hardcodeados (permiso nuevo tipo «Catálogos · Conexión AGL», ya existe de la 105).
6. En AgroNoti, al terminar cada sub-bloque, ese catálogo queda **solo lectura** («Se administra en AGL (/XX)»).
7. Las tarifas en Supabase se usan para **costear** (`fn_tarifa_vigente`, `v_costos_labores`); si el valor cambia en
   AGL, el costo histórico no debe moverse solo: las tarifas se publican como **vigencias** (desde/hasta), igual que
   las tasas de temporada en la 105.

## 2. Catálogo por catálogo

Leyenda: **AGL** = AGL lo administra y publica · **Local** = se queda en AgroNoti · **Borrar** = retirar con respaldo
en `respaldo.*`.

### 2.1 Equipos — propuesta **AGL** (ya existe /TL04 «Flota y Catálogos»)

| | AGL (`taller/catalogo_flota`, /TL04) | AgroNoti (`equipos`) |
|---|---|---|
| Filas | 70 (36 Tractor, 34 Bomba) | 70 (36 visibles en la app = tractores; 34 con `visible_app=false` = bombas) |
| Columnas | ID_Equipo, Descripcion, Tipo_Equipo (catálogo de 7 tipos: Bomba, Camión, Implemento, Maquinaria Pesada, Motocicleta, Pick-up, Tractor), Marca, Modelo, VIN_Chasis, Num_Motor, Placa, capacidad_tanque_gal, intervalo_horas, motor_riego | codigo, nombre, familia_id, categoria_id, distrito, en_mantenimiento, visible_app, activo, comentario, id_legacy, contador_sap |
| Llave | ID_Equipo = `codigo` | `codigo` (único) |
| Cruce | **69 de 70 cruzan** | — |
| Solo en un lado | `T6410-A39` | `CAT-120G` (EQUIPO PESADO, activo y visible, 0 horómetros) |
| Nombres | «T6603-A75 TRACTOR JOHN DEERE DV» | «T6603-A75 Familia-02» (36 distintos: el de AgroNoti es un texto armado, no un nombre real) |

- Tractores: AGL no tiene **familia** (puesto de trabajo), **contador SAP**, **distrito** ni «en mantenimiento». Las
  bombas (34) ya viajan de AGL a AgroNoti por `fn_mot_publicar` (`sql/130`), que **crea los equipos que falten con
  `visible_app=false`** y no toca los existentes: es el precedente exacto.
- **Usan equipos:** `horometros` (1.969 filas, 31 equipos), `mot_motores` (34), `mot_registros` (239),
  `mot_asignaciones`, `mot_custodias`, `mot_mantenimientos` (0), `mot_tanques`, `desinfeccion_logistica`,
  `tarifas_equipo` (0), `contadores_equipo`; vistas `v_horometros_control`, `v_contadores_equipo`; funciones
  `fn_costo_ticket`, `fn_horas_*`, `fn_ultimo_operador_equipo`, `fn_cambiar_contador`, `fn_mot_*`; pantallas
  `horometros`, `tickets/[id]/horometros/*`, `admin/contadores`, `admin/historico`, `controles/desinfeccion`.
- **Sin horómetros hoy** (equipos visibles): CAT-120G, T2850-A17, T3350-A28, T6410-A41, T6410-A42.
- **Riesgo:** medio. Un equipo desactivado por error desaparece del formulario de captura (el campo no puede
  registrar). La publicación debe negarse a desactivar equipos con horómetros en la temporada activa (igual que la 105).
- **Decisión de AGL:** reusar /TL04 (agregar columnas: familia, contador SAP, distrito, visible en app, activo) en
  lugar de otra pantalla. /TL04 hoy también es del Taller: confirmar que no se mezcla con sus permisos.

### 2.2 Familias de equipo — propuesta **AGL** (nueva, junto a /TL04)

| | AGL | AgroNoti (`familias_equipo`) |
|---|---|---|
| Filas | no existe | 4: DVJD-F01 (3 equipos), DVJD-F02 (27), DVJD-F04 (5), «EQUIPO PESADO» (1) |
| Columnas | — | nombre, activo, id_legacy, puesto_trabajo_id (apunta al puesto con el mismo código) |

- La familia **es** el puesto de trabajo del equipo (nombre = código del puesto DVJD-Fxx). Una sola relación.
- **Usa:** `equipos.familia_id`; pantallas de Catálogos y Tarifas.
- **Riesgo:** bajo. Propuesta: no crear catálogo aparte; en AGL la «familia» se elige de **Puestos de trabajo**
  (§2.5) y se publica junto con el puesto.

### 2.3 Contadores de equipo — propuesta **Local** (por ahora)

- 6 filas (3 equipos, historial de contador SAP: T6603-A80 43057→80181, T3350-A29, T6603-A66). Es el **registro de un
  cambio de contador con fecha** (`fn_cambiar_contador`, `fn_contador_sin_traslape`), que se hace en la pantalla
  `admin/contadores` por quien conoce el hecho. `equipos.contador_sap` (5 equipos) es el valor vigente.
- Para AGL solo conviene el **valor vigente** (`contador_sap`) dentro de /TL04; el historial queda local hasta que
  el usuario diga lo contrario. **Riesgo:** bajo.

### 2.4 Departamentos — propuesta **AGL** (ya está en /LN02, falta uno)

| | AGL `lineas_telefonicas/catalogo_departamentos` (/LN02) | AgroNoti (`departamentos`) |
|---|---|---|
| Filas | 14 | 15 |
| Cruce | 14 de 14 | solo AgroNoti: **«Torre Control»** |
| Otro catálogo AGL | `catalogos/departamentos` = 2 (Ferti-Riego, Fito-Proteccion; **otro concepto**, de SAP/Sinagro) | — |

- **Ojo:** en `tickets` el departamento es **texto** (no FK): 189 Mecanizacion, 91 FitoProteccion, 2 Torre Control.
  `perfiles.departamento` también es texto (27 de 48 perfiles lo tienen). Cambiar un nombre en AGL no rompe nada
  automático pero tampoco actualiza lo ya guardado.
- **Propuesta:** AGL dueño con el catálogo de /LN02 (agregar «Torre Control»); AgroNoti lo recibe como lista. Sin
  tocar los 2 de SAP. **Riesgo:** bajo. Hecho en cuanto se publique; es el candidato más barato.

### 2.5 Puestos de trabajo — propuesta **AGL** (nueva pantalla)

| | AGL | AgroNoti (`puestos_trabajo`) |
|---|---|---|
| Filas | no existe (`lineas_telefonicas/catalogo_puestos` = 66 puestos *de personas*, **otro concepto**) | 39 activos: 11 FAMILIA, 24 IMPLEMENTO, 3 MANO_OBRA, 1 OTRO (salario mínimo) |
| Columnas | — | codigo (p. ej. DCJD-F02, DVIM-BO1), descripcion, operacion_sap (10–380), tipo, es_salario_minimo |

- Son los **centros de trabajo de SAP** a los que se imputan horas máquina. AGL ya maneja `catalogos/operaciones`
  (hoja de ruta × fase × DDT, 110 filas) pero **no** puestos. Se propone ubicarlo en Catálogos (T-code libre, p. ej. /PT01).
- **Usan puestos:** `familias_equipo.puesto_trabajo_id`, `implementos.puesto_trabajo_id` (22 de 25), `tarifas_puesto`
  (81), `fn_costo_hora_puesto`, `fn_salario_minimo_dia`, `fn_salario_minimo_unico`, `v_costos_labores`, desinfección
  (`repositorioCliente.ts`), pantallas `admin/catalogos` y `admin/tarifas`.
- **Riesgo:** medio (es la base de TODO el costeo). Debe publicarse **antes** que tarifas, familias e implementos.

### 2.6 Tarifas por puesto — propuesta **AGL** (junto a Tarifas/Costos; la más delicada)

| | AGL | AgroNoti (`tarifas_puesto`) |
|---|---|---|
| Filas | no existe | 81 = 39 puestos × 2 temporadas (2025-2026: 38; 2026-2027: 43) |
| Columnas | — | temporada_id, puesto_trabajo_id, costo_hora (0–1.600), **moneda HNL**, vigente_desde/hasta, comentario |

- Todas en lempiras; AGL lleva tasa USD por temporada (`tasa_cambio_usd`, /TM01) y precios MARA en USD: hay que
  decidir en qué moneda se captura (decisión 5).
- `tarifas_equipo` (0 filas) y `tarifas_labor` (0 filas): **Borrar**, nunca se usaron.
- **Usan tarifas:** `fn_tarifa_vigente`, `fn_costo_ticket`, `v_costos_labores`, `fn_cerrar_tarifa_anterior` (trigger),
  pantalla `admin/tarifas` (`GestionTarifas.tsx`). Tienen CASCADE desde el puesto.
- **Riesgo:** **alto** (dinero). Reglas: publicar solo vigencias nuevas; jamás pisar una cerrada; vista previa con
  diferencia de costo sobre los 1.969 horómetros de 2026-2027 antes de confirmar.

### 2.7 Implementos y físicos — propuesta **AGL** (nueva pantalla)

| | AGL | AgroNoti |
|---|---|---|
| Implementos (tipo) | no existe (en flota hay «Tipo_Equipo = Implemento», pero 0 equipos de ese tipo) | `implementos`: 25 (22 activos; 22 con puesto; DVIM-SB1 Subsoladores…) |
| Implementos físicos | no existe | `implementos_fisicos`: 94 (94 activos; 91 ligados a 19 implementos, **3 sin implemento**), códigos tipo COSSR-01, BRDSR-02 |
| Relación con labores | — | `labores_implementos` 23 filas; `labores_implementos_fisicos` 95 |
| Sin labor | — | 9 implementos y 23 físicos no están en ninguna labor |

- Los «códigos de implemento» del pedido son `implementos.codigo` (DVIM-xx = el puesto) e `implementos_fisicos.codigo`;
  **no existe una tabla aparte** de códigos.
- **Usan:** `registros.implemento_id` (1.998 de 2.037 filas) y `implemento_fisico_id` (1.000), `desinfeccion_logistica`,
  `fn_completar_implemento_del_fisico`, pantallas de horómetros/labores/desinfección.
- **Riesgo:** medio. Un físico sin implemento (3) se completa a mano antes de publicar.

### 2.8 Labores (maquinaria), categorías y proveedores — propuesta **AGL** (nueva pantalla)

| | AGL | AgroNoti |
|---|---|---|
| Labores | `planificador/labores_catalogo` (labores **culturales**: «A10 - Trasplante», jornal_mz) — **otro concepto** | `labores`: 42 activas (Rotatil 402 usos, Romplow 340, Aplicación Herbicida 237, Emplasticado 162…); 41 usadas, 1 sin uso (Paratil) |
| Categorías | — | `categorias_labor`: 3 (Preparacion Suelo, Fumigación, Labores Varias); **13 labores sin categoría** |
| Tareas SAP | `catalogos/tareas_sap` (existe, /OS03) | `labores_tareas`: 65 vínculos labor↔tarea SAP (52 de ellos a Preparación de suelo y Levante) |
| Proveedores | — | `proveedores`: 6 (Olefinas, Polytec… PLASTICO; Rivulis, Naandanjain… MANGUERA) usados por Emplasticado |

- Columnas propias: `usa_proveedor_plastico`, `usa_proveedor_manguera`, `seguimiento_emplasticado` (solo
  «Emplasticado» las tiene en true). Alimentan `registro_detalle` (2.497 filas; 180 con proveedor de plástico, 190 de manguera).
- **Usan labores:** `registros` (2.037), `fn_eliminar_labor`, `fn_editar_linea_labor`, `fn_horas_por_labor`,
  `fn_avance_*`, `fn_labores_del_proceso`, `v_labores_control`, pantallas labores/Plan/Emplasticado/Tarifas.
- **Choque de nombres:** si AGL mezcla «labor de maquinaria» con «labor cultural», el Planificador se confunde.
  Propuesta: pantalla nueva «Labores de maquinaria» (T-code libre, p. ej. /LB01) y una columna opcional que la
  vincule al catálogo de labores culturales del Planificador.
- **Riesgo:** medio. 13 labores sin categoría se resuelven antes (en AGL, no en Supabase).

### 2.9 Operadores / personal — propuesta **AGL** (reusar `catalogo_personas` de /LN02)

| | AGL (`catalogo_personas`) | AgroNoti (`operadores`) |
|---|---|---|
| Filas | 66 | 118 (116 nombres distintos; 2 inactivos) |
| Columnas | nombre, codigo, activo | codigo (SAP; los 53 OPERADOR casi todos lo tienen, los administrativos pocos: 17 de 62), nombre, activo, tipo_perfil (OPERADOR / ADMINISTRATIVO / JORNAL), es_jornal |
| Cruce por nombre | **62 de 66** | 62 de 118 |
| Por tipo | — | ADMINISTRATIVO 61 de 62 están en AGL; **OPERADOR 53 no están en AGL**; 2 JORNAL sí |

- Quienes capturan horómetros: 49 operadores distintos en 1.960 registros. `desinfeccion_logistica` y `desinfeccion_personal`
  también apuntan (0 filas hoy). La vista `catalogo_personal` y `fn_ultimo_operador_equipo` los usan.
- Duplicados: 118 filas vs 116 nombres; hay que fusionar antes de publicar.
- **Riesgo:** medio-alto (datos de personas). Ojo con ampliar `catalogo_personas` (hoy es de teléfonos): agregar
  columnas `tipo_perfil`, `es_jornal` y código SAP sin ensuciar su uso actual. Los usuarios del sistema (AGL tiene 6,
  AgroNoti 48 perfiles) **son otra cosa**; no se mezclan.

### 2.10 Objetivos de control — propuesta **AGL** (decidir con los 7 de Inyección)

| | AGL (`inyeccion_config/objetivos.json`) | AgroNoti (`objetivos_control`) |
|---|---|---|
| Filas | 7: Bacteria, Biojicos, Enfermedad, Grillos y Hormigas, Hongo, Maleza, Plaga | 4: OBJ-01 Hongos de suelo, OBJ-02 Nematodos, OBJ-03 Semillas y Malezas, OBJ-04 Mosca Blanca |
| Cruce | **ninguno** por nombre (conceptos parecidos pero distintos) | — |

- Los de AgroNoti los usa Desinfección (`materiales.objetivos_control`, `desinfeccion_ejecucion_productos`,
  `fn_objetivos_*`: 82 filas de plan). Los de AGL los usa Inyección (`iny_objetivos`, 7 filas).
- **Riesgo:** bajo en datos, medio en concepto (cambiar nombres altera reportes de Desinfección). Propuesta: un
  **único** catálogo en AGL (regla «catálogos únicos»); mapear OBJ-01…04 a los nuevos con una tabla de equivalencias
  aprobada por el usuario. Es chico pero requiere su decisión.

### 2.11 Plan de Emplasticado / Preparación de suelo (`planes`) — propuesta **AGL** (al final)

| | AGL | AgroNoti (`planes`) |
|---|---|---|
| Filas | **no verificado** si el Plan de Siembra (/RS01, `ruta_siembra`) o el Planificador (/PL01) ya cubre la etapa; el plan por lote de preparación de suelo no está como tal | 75 filas, todas del proceso «Preparación de suelo» (proceso APS), 75 lotes-temporada distintos, 1.177,22 mz, 70 con moto, 28 en etapa 1 |
| Columnas | — | temporada, lote_temporada, etapa (1–3), area_plan, con_moto, comentario, proceso_id |

- Lo usan `src/app/(app)/plan/[proceso]/page.tsx`, `PlanProceso.tsx` (pestañas Avance, Diario, Proveedor, Plan),
  `ImportarPlan.tsx`, las funciones `fn_avance_*`, `fn_plan_avance_lote`, `fn_tablero_*`. Sin FK entrante.
- «Tarifas» y «Emplasticado» (src/components/catalogos, admin/catalogos) son pestañas de gestión de §2.6 y §2.8.
- **Riesgo:** medio. Es un plan (no un catálogo): el avance real sale de `registros` y se compara con `area_plan`;
  si el plan pasa a AGL, el cálculo del avance debe seguir en Supabase leyendo el plan publicado (patrón del plan
  de Fertirriego que viaja con el turno).

## 3. Tabla resumen

| Catálogo | Filas AgroNoti | Filas AGL | Cruzan | Uso real | Propuesta | Riesgo |
|---|---|---|---|---|---|---|
| equipos | 70 | 70 | 69 | 1.969 horómetros | AGL (/TL04) | medio |
| familias_equipo | 4 | — | — | 36 equipos | AGL (vía puestos) | bajo |
| contadores_equipo | 6 | — | — | 3 equipos | Local (valor vigente a AGL) | bajo |
| departamentos | 15 | 14 | 14 | texto en 282 tickets | AGL (/LN02) | bajo |
| puestos_trabajo | 39 | — | — | base del costeo | AGL (nueva) | medio |
| tarifas_puesto | 81 | — | — | costos de 1.969 horómetros | AGL (nueva) | **alto** |
| tarifas_equipo / tarifas_labor / categorias_equipo | 0 | — | — | ninguno | **Borrar** | nulo |
| implementos / físicos | 25 / 94 | — | — | 1.998 registros | AGL (nueva) | medio |
| labores + categorías + tareas | 42 / 3 / 65 | otro concepto | — | 2.037 registros | AGL (nueva) | medio |
| proveedores | 6 | — | — | 370 detalles | AGL (con labores) | bajo |
| operadores | 118 | 66 (personas) | 62 | 49 operadores | AGL (ampliar /LN02) | medio-alto |
| objetivos_control | 4 | 7 (Inyección) | 0 | 82 planes de desinfección | AGL (unificar) | bajo/medio |
| planes (Emplasticado) | 75 | no verificado | — | avance de 1 proceso | AGL (al final) | medio |

## 4. Orden de construcción propuesto (sub-bloques pequeños, cada uno reversible)

Cada uno sigue el patrón 105: respaldo en `respaldo.*_mNNN`, columna `agl_id`, función `fn_agl_publicar_*` con vista
previa y huella, pantalla en AGL, tabla de AgroNoti a solo lectura, prueba en la réplica local y QA con clics.
Reversa: quitar la columna `agl_id` y la función; los datos no se tocan.

| # | Sub-bloque | Qué incluye | Tamaño |
|---|---|---|---|
| M0 | Limpieza | Borrar con respaldo `tarifas_equipo`, `tarifas_labor`, `categorias_equipo` (0 filas) y quitar `equipos.categoria_id` | chico |
| M1 | Departamentos | Agregar «Torre Control» en /LN02; publicar; la lista de AgroNoti sale de AGL | chico |
| M2 | Puestos de trabajo + familias | Pantalla nueva en AGL; publicar 39 puestos; familias = puestos tipo FAMILIA | mediano |
| M3 | Equipos | Ampliar /TL04 (familia, contador SAP, distrito, visible, activo); cruzar 69 de 70; resolver `T6410-A39`/`CAT-120G`; generalizar `fn_mot_publicar` | mediano |
| M4 | Labores, categorías, proveedores | Pantalla «Labores de maquinaria»; 42 + 3 + 6; vínculos labor↔tarea SAP (65) | mediano |
| M5 | Implementos y físicos | Pantalla nueva; 25 + 94 y sus vínculos con labores (23 + 95); completar los 3 físicos huérfanos | mediano |
| M6 | Operadores (personal) | Ampliar `catalogo_personas` (tipo_perfil, es_jornal, código SAP); fusionar 2 duplicados; cargar los 53 OPERADOR | mediano |
| M7 | Tarifas por puesto | Vigencias por temporada; vista previa con impacto en costo; moneda a decidir | **grande** (dinero) |
| M8 | Objetivos de control | Unificar con los 7 de Inyección + tabla de equivalencias | chico |
| M9 | Plan de Emplasticado | Plan por lote publicado por AGL; avance sigue en Supabase | mediano-grande |

Razón del orden: M0–M1 no tienen riesgo y validan el patrón; M2 antes de M3/M5/M7 porque puestos es la llave
de familias, implementos y tarifas; M4 antes de M5 por los vínculos; M6 antes de M7 no es necesario (puede ir en paralelo);
M7 al final del grupo por ser dinero; M9 al final porque depende de lotes (ya unificados en Fase A) y del avance.

## 5. Riesgos transversales

- **Captura en campo:** un equipo, labor, implemento u operador desactivado por error impide registrar. Mitigación:
  la publicación no desactiva lo que tenga movimientos en la temporada activa, y muestra la vista previa.
- **Costos:** cualquier cambio en tarifas/puestos mueve `v_costos_labores` y `fn_costo_ticket` (ya optimizados en
  `sql/164`). Probar siempre «totales idénticos antes/después».
- **Funciones redefinidas:** ~70 funciones mencionan estas tablas; las que otras migraciones parchan (regla de
  re-corrida de `proyecto-seguimiento.md`) deben traer sus parches. Conteo por búsqueda en el cuerpo (puede incluir
  falsos positivos; no se revisó una por una).
- **RLS:** las tablas tienen políticas de escritura propias (`*_write`, `*_update`, `*_delete`); al pasar a «solo
  lectura» hay que decidir si se quitan o se deja la escritura solo al usuario técnico.
- **Nombres repetidos con otro significado** (labores, departamentos, objetivos, puestos): sin una convención clara
  se duplican catálogos, que es lo que la regla «catálogos únicos» prohíbe.
- **Datos de personas** (operadores): confirmar qué se publica (nombre y código SAP; nada de datos de contacto).

## 6. Decisiones que debe tomar el usuario (con recomendación)

1. **¿Equipos van en /TL04 o en pantalla nueva?** Recomendación: ampliar /TL04 (ya tiene 70 y es la fuente de Motores).
2. **¿Qué hacer con `T6410-A39` (solo AGL) y `CAT-120G` (solo AgroNoti, sin horómetros)?** Recomendación: revisar si
   `T6410-A39` es un error de digitación de otro equipo; dejar `CAT-120G` inactivo si ya no existe.
3. **¿Labores de maquinaria y labores culturales son lo mismo?** Recomendación: no; catálogos separados, con
   vínculo opcional (cada labor de maquinaria puede apuntar a una labor cultural del Planificador).
4. **¿Las 13 labores sin categoría se categorizan antes?** Recomendación: sí, en AGL al migrar.
5. **Moneda de las tarifas** (hoy HNL; AGL maneja USD con tasa por temporada). Recomendación: conservar lempiras
   como moneda de captura y mostrar USD con la tasa de la temporada; no convertir las vigencias existentes.
6. **¿Departamentos de AGL (SAP, 2) y de /LN02 (14)?** Recomendación: usar el de /LN02 + «Torre Control»; el de SAP queda aparte.
7. **¿Cuál catálogo de objetivos manda: los 7 de Inyección o los 4 de Desinfección?** Recomendación: los 7 de AGL
   y una tabla de equivalencias; el usuario aprueba nombres.
8. **Operadores:** ¿se cargan los 53 «OPERADOR» a `catalogo_personas` (hoy teléfonos) o se crea un catálogo
   aparte? Recomendación: un solo catálogo de personas, con tipo de perfil.
9. **Contadores (historial):** ¿se queda local o se baja a AGL? Recomendación: local; solo el valor vigente a AGL.
10. **Borrar** `tarifas_equipo`, `tarifas_labor`, `categorias_equipo` (0 filas, con respaldo). Recomendación: sí.
11. **Plan de Emplasticado:** ¿el Plan de Siembra o el Planificador ya lo cubre? Recomendación: revisarlo antes de M9
    (no verificado en este análisis).
12. **Orden y tiempo:** ¿se empieza por M0–M1 (chicos) para validar el patrón? Recomendación: sí.

## 7. Qué no se pudo verificar

- Si `tareas_sap` ya está cruzada por `agl_id` (no tiene esa columna; la Fase A no la cubrió).
- Si AGL tiene hoy un plan por lote de preparación de suelo/Emplasticado fuera de `ruta_siembra`.
- Equivalencia exacta de nombres de implementos, labores y puestos con algún catálogo de AGL (no existen a la vista).
- Qué roles tienen hoy permiso de escritura sobre cada catálogo (matriz de permisos no consultada).
- Uso de AGL de producción sobre OneDrive es de la copia del 2026-12-02; puede cambiar.
