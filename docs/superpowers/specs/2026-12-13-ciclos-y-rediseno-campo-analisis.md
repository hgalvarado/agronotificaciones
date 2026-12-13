# Dos ciclos por temporada y rediseño de Campo · análisis y propuestas

Estado: ANÁLISIS para aprobación (2026-12-13). Nada construido. Foco 100 % AgroNotificaciones (campo); AGL solo en lo que alimenta a campo.
Todo lo de producción se consultó en SOLO LECTURA.

## 1. Respuesta corta: «¿lo que elimino en AGL se elimina de campo?»
**No se borra nada; se desactiva.** Función viva `fn_fert_publicar` (producción, leída hoy):
- Cada publicación de Fertirriego es «completa» por temporada: los turnos de campo (`turnos_ciclo`) que ya no vienen en el paquete quedan `activo = false`. No se borra la fila ni lo capturado.
- El plan (`fert_plan`) se reemplaza SOLO de los turnos que vienen; el de un turno desactivado no se toca.
- Catálogos (zonas, estaciones, turnos de /TR01, lotes): se desactivan o se protegen, nunca se borran («Nada se borra» en la confirmación).
- Lo que en AGL está «Eliminado» o «Inactivo» no se publica (`fertirriego_campo.armar`), por eso desaparece de campo en la siguiente publicación completa.
Consecuencia: un error se puede revertir publicando de nuevo; pero un turno **desactivado con registros** deja esos registros huérfanos a la vista (no hay hoy un aviso al desactivar).

## 2. Qué pasó (causa raíz) y si hubo daño
**Causa 1 (la confusión):** AGL publica TODOS los turnos de la temporada (Ciclo 1 y Ciclo 2) apenas existen en /TR02; no hay una compuerta que decida cuándo un ciclo «abre» en campo.
**Causa 2 (lo que vieron los muchachos):** en el formulario de registrar aplicación (`FormAplicacion.tsx`) y en la corrección de bitácora (`FormBitacora.tsx`) el turno se elige con botones que solo dicen el código (`{x.turno}`): T1002-T36 de Ciclo 1 y de Ciclo 2 salían como dos botones idénticos. Solo la pantalla «Por turno» (`VistaTurnos.tsx`) agrupa por «temporada · ciclo».

**Forense (producción, solo lectura):**
| Qué se revisó | Resultado |
|---|---|
| Turnos de Ciclo 2 en campo | 46, todos con `agl_id`, publicados en UNA publicación (2026-12-13 08:53) y desactivados a las 09:03: ventana ≈ 10 min |
| Registros contra turnos de Ciclo 2 en las 10 tablas que referencian `turnos_ciclo` (`fert_aplicaciones`, `fert_movimientos`, `fert_bitacora_riego`, `fert_eliminaciones`, `fert_plan`, `lab_registros`, `agm_analisis`, `agm_calicatas`, `agm_ic_registros`, `agm_parametros`) | **0** |
| Inyección / Desinfección contra esos turnos (`iny_aplicaciones`, `iny_plan`, `desinfeccion_plan`) | **0** |
| Solo `turno_lotes` tiene filas de Ciclo 2 (47): es la relación turno-lote, no un movimiento | normal |
| Plan (`fert_plan`) de Ciclo 2 | 0 filas: nunca se publicó plan de Ciclo 2 (por eso en campo se veían turnos sin plan) |
| 26 aplicaciones con fecha anterior a la siembra de su turno | NO es daño: el plan tiene DDT negativo (mínimo −5, 220 filas) |
| Un turno de Ciclo 1 «Pendiente» inactivo (`9a23ec0f…`, siembra 22/12) | se salió del paquete (Inactivo/Eliminado en AGL); sin registros; a confirmar con el usuario |
**Conclusión: no hay datos mal asignados.** Nadie llegó a registrar en un turno de Ciclo 2. No se corrige nada.

## 3. Cómo está modelado hoy (y por qué NO hace falta un modelo nuevo)
- AgroNotificaciones ya tiene la dimensión: `turnos_ciclo` (turno + temporada + **ciclo** + `fecha_siembra` + estado + `activo` + `publicado_at`), y todos los registros cuelgan de `turno_ciclo_id` (no del código del turno). El modelo de datos es correcto para 2 ciclos por temporada.
- Los huecos son de **proceso** (cuándo se abre un ciclo) y de **interfaz** (cómo se distingue):
  - (a) no hay compuerta de apertura del ciclo entre AGL y campo;
  - (b) etiquetas y selectores de turno sin ciclo en varios formularios;
  - (c) reportes y listas sin selector de ciclo ni «ciclo en curso» por defecto;
  - (d) sin aviso al desactivar un turno que ya tiene registros;
  - (e) 52 turnos activos de Ciclo 1 «Pendiente» y 66 con siembra futura: campo ya ve turnos que aún no son operativos; la misma confusión puede repetirse entre ciclos aunque se retrase el 2.

## 4. Propuestas (ordenadas; esfuerzo S/M/L; riesgo)
### P1 · Compuerta de apertura de ciclo (AGL → campo) — M · riesgo medio
Un ciclo de una temporada tiene estado de apertura en AGL: **Cerrado a campo / Abierto en campo**. «Publicar a campo» (el panel nuevo) solo manda los turnos de ciclos Abiertos. «Abrir Ciclo 2 en campo» es una acción explícita con vista previa («se publicarán 46 turnos, siembra desde 21/01») y con permiso propio. Al cerrar, campo desactiva (no borra). Sugerencia automática: el panel avisa «Ciclo 2: siembra en 12 días — ¿abrir?». **Decisión del usuario abajo.**

### P2 · Etiqueta única de turno con ciclo en TODA la app de campo — S · riesgo bajo (primero en hacerse)
Un componente `EtiquetaTurno` (código + «C1/C2» + fecha de siembra corta, p. ej. «T1002-T36 · C2 · siembra 21/01») usado en: formulario de aplicación, corrección de bitácora, conteo, relevos, pendientes del plan, vistas de reporte, listas de Inyección/AgroMétricas/Labores. Chips ordenados por ciclo en curso primero. Sin cambios de base de datos.

### P3 · Ciclo en curso por defecto + selector de ciclo en listas y reportes — S/M · bajo
Cada pantalla de campo con turnos abre en el **ciclo en curso** (el que tiene siembra más reciente ya pasada) y un selector «Ciclo 1 · Ciclo 2» a un toque (el mismo patrón nuevo del Comparativo de AGL: Todos/1/2 con conteos pequeños). Reportes (`plan/[proceso]/reporte`, rotación, tablero, Labores) con filtro de ciclo y sin mezclar por defecto.

### P4 · Selectores en cascada Ciclo ↔ Lote ↔ Turno en campo — M · bajo
Misma lógica ya construida en AGL (`turnosCascada.js`): elegir ciclo o lote deja solo lo que existe. Se porta a los selectores buscables de campo.

### P5 · Protecciones de integridad — S · bajo
- Antes de desactivar (al publicar), aviso en AGL: «N turnos tienen registros en campo»; no se desactivan en silencio (hoy sí).
- En campo, al registrar en un turno cuya siembra es > 7 días en el futuro o ciclo no en curso: pregunta de confirmación («Este turno es del Ciclo 2, siembra 21/01. ¿Registrar aquí?»). Evita el error que vivieron los muchachos aunque el ciclo ya esté abierto.
- Alerta en el panel de AGL: turnos de Ciclo X sin plan publicado.

### P6 · Revisión de interfaces de Campo (amigables) — L, por fases
Método: pantalla por pantalla a 412 px, claro/oscuro/vacío, con datos DEMO y un usuario real de campo, contra `docs/guia-ui-ux.md`. Orden propuesto por uso diario y riesgo de error: 1) Fertirriego (registrar aplicación, bitácora de riego, conteos, relevos, pendientes del plan); 2) Motores y combustible; 3) Inyección; 4) Labores Culturales; 5) AgroMétricas/Análisis; 6) Desinfección; 7) Horómetros/Tickets. Entregable por módulo: capturas, lista de fricciones (toques de más, textos largos, errores sin remedio, falta de ciclo/estado), propuesta con maqueta y esfuerzo. No incluye aún la auditoría visual: es la fase 2 de este trabajo.

### P7 · Análisis forense de AGL (fase siguiente, solo lectura) — M
Qué publica y cuándo; condiciones de «Eliminado/Inactivo»; cómo AGL distingue ciclos en turnos transaccionales, plan, órdenes SAP y reportes; riesgos de sobrescritura entre ciclos (mismo código de turno en dos ciclos con la misma estación). Producirá su propia lista de hallazgos.

## 5. Decisión que necesito del usuario (cambia lo que se construye)
**¿Cómo se abre el Ciclo 2 en campo?**
- **A. Acción explícita en AGL** («Abrir Ciclo 2 en campo», con vista previa y su permiso) más un aviso cuando falten N días para la siembra. *(Recomendada: usted decide cuándo y no depende de reglas.)*
- **B. Automático N días antes de la siembra** de cada turno. Menos clics, pero un turno sin fecha o con fecha cambiada aparece/desaparece solo.
Nota: Ciclo 1 y Ciclo 2 se traslapan semanas; las etiquetas (P2) son necesarias en cualquiera de las dos.

## 6. Orden sugerido de trabajo
1. **Ya (corrección rápida):** P2 (etiqueta con ciclo en formularios de campo) y P5-confirmación al registrar en turno de otro ciclo. Es lo que más protege hoy.
2. P1 (compuerta) tras su decisión de §5, junto con el aviso de desactivación.
3. P3/P4 (ciclo en curso + selector + cascada) en campo y reportes.
4. P6 por módulos (primero Fertirriego), con capturas y su visto bueno por pantalla.
5. P7 (forense de AGL).

## 7. Qué verifiqué y qué no
Verificado: función viva de publicación, estados reales de `turnos_ciclo`, conteo de registros por turno en 13 tablas, formularios `FormAplicacion`/`FormBitacora`/`VistaTurnos`. NO verificado: aspecto real de las pantallas de campo en el teléfono (fase 2), módulos fuera de Fertirriego, AGL más allá de lo que publica a campo, y qué ve exactamente cada rol de campo.
