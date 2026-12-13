# Campo · análisis de interfaz y propuesta (fase 3 del proyecto prioridad 1)

2026-12-13. Documento del proyecto: `2026-12-13-campo-ux-rediseno-proyecto.md`. Aprobado por el usuario: **la usabilidad va antes que la elegancia** (se permite fondo suave en el paso actual y en el banner de estado) y la demo será un **prototipo dentro de la app, en desarrollo, con datos de demostración**.

## 1. Cómo se hizo y qué se vio
Se corrió la app (rama `desarrollo`, base de DESARROLLO) con un usuario **estacionero de prueba** que tiene a su cargo la estación «PRUEBA · DEMO Campo», datos DEMO, a **412 px de ancho** (tema oscuro). Se recorrieron: hub Campo, Fertirriego (inicio de estación, **Recibir**, **Aplicar**, **Por turno**), Motores (inicio) e Inyección (inicio). Datos reales, sin simular nada.
**No se vio todavía:** tema claro, Labores Culturales, AgroMétricas, Desinfección, Horómetros/Tickets, Contar, Relevos, Traslados, Bitácora, ni la vista del jefe/administrador (las vistas con más cosas). Se revisan en la siguiente vuelta; aquí solo se afirma lo visto.

## 2. Principios (de las fuentes) traducidos a reglas de campo
1. **Menos texto, y el que haya, corto y sencillo.** Quien lee poco lee palabra por palabra y, si el texto es denso, se salta lo importante ([NN/g, Lower-Literacy Users](https://desis.osu.edu/seniorthesis/index.php/2021/01/25/lower-literacy-users-writing-for-a-broad-consumer-audience/), copia republicada; [Health.gov](https://health.gov/healthliteracyonline/what-we-know/full)). → Regla: una línea, verbo primero, ≤ 10 palabras (ya estaba en `guia-ui-ux.md`, hoy no se cumple en todas las pantallas).
2. **Icono siempre con palabra.** Los iconos sin texto funcionan solo si el usuario ya los conoce ([Microsoft Research, UIs for low-literate users](https://www.microsoft.com/en-us/research/project/uis-low-literate-users/)). → Icono + palabra, nunca solo color.
3. **Una cosa por pantalla** (no «un campo por pantalla»): cada paso con una pregunta o decisión; se agrupa lo que va junto ([GOV.UK](https://designnotes.blog.gov.uk/2015/07/03/one-thing-per-page/), [VA](https://design.va.gov/templates/forms/form-step-minimal)).
4. **Indicador de paso simple:** «Paso 2 de 3» en texto, en formularios lineales ([GOV.UK question pages](https://design-system.service.gov.uk/patterns/question-pages), [Ontario](https://designsystem.ontario.ca/components/detail/step-indicator.html), [Alberta](https://design.alberta.ca/patterns/question-page)). Si los pasos son independientes, pestañas.
5. **Mostrar el estado del sistema** y prevenir errores antes que explicarlos ([NN/g, 10 heurísticas](https://www.nngroup.com/articles/ten-usability-heuristics/): visibilidad del estado, prevención de errores, reconocer en vez de recordar).
6. **Reconocer, no recordar:** mostrar lo que toca hoy y las opciones visibles, no pedir que el usuario escriba ni deduzca.
7. **Estado de sincronización neutro, no rojo,** con «guardado, se enviará cuando haya señal» ([Google Open Health Stack](https://developers.google.com/open-health-stack/design/offline-sync-guideline), [Microsoft Power Apps](https://learn.microsoft.com/en-us/power-apps/mobile/offline-sync-icon), [Atlassian](https://www.atlassian.com/engineering/sync-indicators)): en cola → enviando → enviado.
8. **Pensado para el sol y los guantes:** contraste alto, color saturado que se vea al aire libre, objetivos táctiles ≥ 48 px (mejor 56), pocos gestos, controles grandes ([Glance](https://thisisglance.com/learning-centre/how-should-i-design-apps-for-construction-workers), [Apario](https://blog.apario.net/on-writing-software-for-people-who-work-outside); son blogs de agencias: los números se validan con prueba en campo).
9. **Navegación poco profunda:** a lo más dos niveles visibles.
10. **El mismo vocabulario visual en todos los módulos:** quien aprende uno, sabe los demás.

## 3. Lo que se vio (con evidencia) y lo que significa

### 3.1 Inicio de la estación de Fertirriego (el centro de todo)
Para llegar a los botones de acción hay que bajar ~560 px (la página mide 2 184 px). Antes: aviso de notificaciones, cabecera, **banner verde grande** «Fertirriego · estación · zona» + botón «Aa Ver mejor», «Regresar / Actualizar», «¿Cómo se usa?», **cuatro botones de estación apilados** (mismo peso aunque solo una es la elegida), banner naranja de modo prueba, **seis pestañas en dos filas** (Bodega, Por turno, Bitácora, Relevos, Traslados, Capacidades) y la tarjeta «La estación está a tu cargo / Entregar estación». Recién entonces: **Recibir · Envases · Aplicar · Contar · Devolver a bodega**.
- Problema: lo que más se usa (Recibir, Aplicar) queda debajo de seis capas de cosas; todas con importancia parecida. El banner verde grande no informa nada nuevo.
- Bien hecho: los dos botones principales ya van en verde y el resto en contorno; hay lista de bodega con saldos grandes a la derecha.
- Una alarma útil se pierde al final de la página: «Hay productos en negativo…» (rojo, abajo de todo) y «Barril −4 envases».

### 3.2 Recibir (recepción) — lo que el usuario llamó «muy confuso»
Un solo formulario largo (1 079 px ≈ 1,6 pantallas): Fecha y hora · ¿Quién entregó? (chofer) · Vehículo · **¿Para qué turnos es? (chips)** · Documento (opcional) · Productos recibidos (lista de producto + cantidad + calculadora) · **Envases** (tabla Recibidos/Entregados con una frase explicativa) · Comentarios. ~8 bloques, 3 campos obligatorios y varios opcionales mezclados.
- **El caso del incidente, a la vista:** los chips de turno dicen «DEMO-T1 · DEMO-T1»: dos botones idénticos (Ciclo 1 y Ciclo 2). Sin ciclo, el usuario no puede saber cuál es.
- Los envases son otro asunto (conteo de barriles/canecas) metido en el mismo formulario, con columnas «Recibidos / Entregados» y un «En la estación: −4» que asusta sin explicar qué hacer.
- Un solo botón «Guardar» al final y «Regresar»; no hay «Paso 1 de 3» ni resumen antes de guardar.

### 3.3 Aplicar
Título «Preparar / aplicar turno» (ambiguo: ¿se prepara o se aplica?). Turno (chips idénticos otra vez) → Día (+ «Hoy / Ayer») → tras elegir turno aparecen «DDT real −10» (jerga), «¿Qué DDT del plan aplicas?» con un botón naranja «Extra», **dos párrafos naranja que dicen lo mismo** («Este turno no tiene plan publicado… va como Extra» y «Aplicación extra (fuera del plan)…»), **Productos al tanque** (producto + cantidad + calculadora), «Registrar horas de riego ▸» (plegado) y «Otro estacionero que participó». Hay borrador automático («Tienes un registro a medias (Aplicar): ábrelo…») con un texto largo.
- Problema: el usuario debe entender DDT, plan, extra y tanque; el plan del día no se le muestra como lista de «esto toca hoy» para marcar y confirmar.
- Bien hecho: el borrador automático; «Hoy / Ayer» rápido.

### 3.4 Por turno (ya distingue ciclo)
Agrupa por «TEMPORADA 2026-2027 · CICLO 2» y «… · CICLO 1», cada turno con siembra y área. **Es el patrón correcto y solo vive aquí**; Recibir y Aplicar (y la corrección de bitácora) no lo usan.

### 3.5 Hub Campo y Motores
- Hub: tres tarjetas con título y una línea de descripción. Claro.
- Motores: abre en «Hoy» con una **barra de estado**: «Todo al día en [estación] · Bien — Nada pendiente». Es el mejor patrón de la app: dice dónde estás y qué toca sin leer.

### 3.6 Inyección
Tres niveles de navegación apilados (pestañas Historial/Plan/Por lote/Bodega → sub-pestañas Aplicaciones/Plan vs real/Calendario → Lista/Tabla), selector de zona con scroll horizontal, y abre en **Historial** (lo ya hecho) aunque la acción diaria es «Aplicar por lote» (botón verde, bien destacado).

### 3.7 Hallazgo de seguridad encontrado de paso
El formulario de login (`FormularioLogin.tsx`, `<form onSubmit>`) no declara método: si alguien lo envía **antes** de que la página termine de cargar (teléfono lento), el navegador lo manda como GET y **la contraseña queda en la dirección** (historial, registros). Se vio en una prueba. Arreglo pequeño (declarar `method="post"` y evitar el envío nativo). Va a la lista de pendientes.

## 4. Propuesta: un kit de 10 piezas comunes para todo Campo
(Con la excepción aprobada: el paso actual y el estado pueden llevar fondo suave.)

| # | Pieza | Qué hace | Se ve |
|---|---|---|---|
| K1 | **Barra de contexto compacta** | Una línea fija: «💧 Fertirriego · PRUEBA DEMO Campo ▾» (la estación es un menú, no 4 botones). Reemplaza banner grande + selector + «Regresar/Actualizar». | Ahorra ~300 px |
| K2 | **Barra de estado** (la de Motores, en todos los módulos) | «✔ Todo al día» / «● 2 pendientes: Contar, Aplicar T1002-T36», tocable. Reúne las alarmas (negativos, borradores, sin enviar). | Arriba, siempre |
| K3 | **Mosaicos de acción** | Las 4 acciones del día como mosaicos grandes con icono + verbo (Recibir ⬇, Aplicar 💧, Contar ☰, Devolver ↩), ordenadas por uso; Envases/Relevos/Traslados en «Más». | Primer pantallazo |
| K4 | **Asistente por pasos** (Recibir y Aplicar) | «Paso 2 de 3» + barra; un botón principal «Siguiente» fijo abajo; «Atrás» discreto; resumen final antes de guardar. | Ver 5. |
| K5 | **Ficha de turno** (la pieza que faltaba) | Tarjeta/chip: **T1002-T36** grande + insignia **Ciclo 2** (palabra + color propio por ciclo) + «siembra 21/01 · Papalon-1». Se usa en TODO lugar donde se elige o se lista un turno. Ciclo en curso primero. | Chip distinto por ciclo |
| K6 | **Aviso de contexto** | Si el turno no es del ciclo en curso o la siembra es lejana: pregunta corta «Este turno es del Ciclo 2 (siembra 21/01). ¿Seguir?». | Antes de guardar |
| K7 | **Lista «Esto toca hoy»** | En Aplicar: el plan del turno como lista para marcar ✔ y ajustar cantidad (no «elige producto…»); lo no planeado va aparte como «Extra». | Paso 2 de Aplicar |
| K8 | **Mensajes de una línea** | Máximo ~10 palabras, verbo primero, sin repetir; el detalle detrás de un «i». Se eliminan los párrafos duplicados. | Todas |
| K9 | **Estado de envío neutro** | Chip «Guardado · se envía con señal» (gris/azul), cola visible, no rojo. | Abajo/arriba |
| K10 | **Borrador visible** | Tarjeta «Continúa tu aplicación (borrador) [Continuar] [Descartar]» arriba, en lugar de un párrafo. | Inicio |

Todos los botones ≥ 48 px, acción principal ancha y fija abajo. Claro y oscuro (el claro se revisa en la demo).

### 4.1 Cómo quedaría Recibir (boceto) · DECIDIDO: los envases se quedan DENTRO de Recibir
Cada vez que entregan producto también entran o salen envases, por eso el paso de envases no es opcional: pasa a ser un paso propio, corto y con controles grandes.
```
Paso 1 de 4 · ¿Quién entregó?      [chofer ▾] [vehículo ▾]        (+ fecha y hora, ya puesta)
Paso 2 de 4 · ¿Qué llegó?          [lista del plan para marcar ✔ + cantidad]  [+ Otro producto]
Paso 3 de 4 · Envases              Barril    Llegaron llenos [ − 2 + ]   Se llevó vacíos [ − 2 + ]   (hay 4 en la estación)
                                   Caneca    Llegaron llenos [ − 0 + ]   Se llevó vacíos [ − 0 + ]   [+ Otro envase]
                                   ¿No hubo envases?  [ Sin envases ]
Paso 4 de 4 · Revisa y guarda      Resumen: 3 productos · 2 barriles llenos · 2 vacíos · chofer · fecha   [Guardar]
```
- Envases con botones − / + grandes (no teclear) y los dos números en la misma fila con palabras («Llegaron llenos» / «Se llevó vacíos») en lugar de la frase explicativa; botón «Sin envases» para confirmar que no hubo, así no queda dudoso.
- El saldo de envases aparece como dato («hay 4 en la estación»), sin asustar con negativos; si queda negativo, un aviso de una línea con la acción («Falta registrar un conteo»).
- Documento, comentarios y turnos pasan a «Más datos» plegado en el paso 1 o 4; el turno (con ciclo) se elige en el paso 2 solo si hace falta repartir el producto.

### 4.2 Cómo quedaría Aplicar (boceto)
```
Paso 1 de 3 · ¿Qué turno?   [T1002-T36 · Ciclo 1 · siembra 29/10 · Papalon-1]
                            [T1002-T36 · Ciclo 2 · siembra 21/01 · Papalon-1]  (en curso primero)
Paso 2 de 3 · Hoy toca      ☑ Nitrato de calcio 40 kg  ☑ Urea 25 kg   [+ Extra]
Paso 3 de 3 · Revisa y guarda  (horas de riego opcionales)            [Guardar]
```

## 5. Propuesta por módulo (con lo visto)
| Módulo / pantalla | Problema visto | Propuesta | Esfuerzo | Riesgo |
|---|---|---|---|---|
| Fertirriego · inicio | 560 px antes de la acción; 6 pestañas; alarmas al final | K1 + K2 + K3 + K10; pestañas a 4 + «Más» | M | Bajo |
| Fertirriego · Recibir | 8 bloques; chips de turno idénticos; envases mezclados | K4 (3 pasos) + K5 + K8; envases aparte | M | Medio (flujo de dinero: pruebas con datos DEMO) |
| Fertirriego · Aplicar | Jerga DDT/Extra; párrafos duplicados; plan escondido | K4 + K5 + K6 + K7 + K8 | M | Medio |
| Fertirriego · Por turno | Ya distingue ciclo | Adoptar K5 y dejarlo como referencia | S | Bajo |
| Fertirriego · Bitácora / Contar / Relevos / Traslados | Sin ver | Auditar con el mismo recorrido | — | — |
| Motores · inicio | Bien (barra de estado) | Tomarlo como modelo de K2; K1 | S | Bajo |
| Inyección | 3 niveles de navegación; abre en Historial | Abrir en «Hoy» con K2 + «Aplicar por lote» como mosaico; 2 niveles máximo | M | Bajo |
| Labores, AgroMétricas, Desinfección, Horómetros, Tickets | Sin ver | Recorrer a 412 px y proponer con el kit | — | — |
| Login | Envío antes de cargar manda la clave en la URL | `method="post"` + bloquear envío nativo | S | Bajo |
| Etiqueta turno·ciclo en TODA la app | Chips idénticos (Recibir, Aplicar, corrección de bitácora, conteo, relevo) | K5 ya, **antes del 21/01** | S | Bajo |

## 6. Plan
1. **Ya (fase 2, antes del 21/01):** K5 en todos los formularios que eligen turno + K6 (confirmar otro ciclo). Pieza pequeña y de alto valor; no espera la demo.
2. **Demo fiel (fase 4):** prototipo dentro de la app (ruta de demostración en desarrollo, datos DEMO, estación de prueba) con **inicio de estación + Recibir + Aplicar** usando K1–K10; navegable en el teléfono/412 px, claro y oscuro; el usuario la prueba y la aprueba antes de tocar producción.
3. **Fase 5:** por módulo, empezando por Fertirriego; una pantalla a la vez con su visto bueno.
4. En paralelo: recorrer las pantallas que faltan (tema claro, Labores, AgroMétricas, Desinfección, Horómetros, Contar, Relevos, Traslados, Bitácora, vista del jefe) y completar este documento.

## 7. Decisiones ya tomadas por el usuario
- Usabilidad antes que elegancia (fondo suave en paso actual y barra de estado).
- Demo = prototipo con datos de demostración, que se sienta como la app real.
- Apertura del Ciclo 2: acción explícita en AGL (ya construida y publicada).

## 8. Preguntas abiertas (no bloquean la fase 2)
- (Resuelta 2026-12-13) Color por ciclo aprobado, siempre con la palabra: Ciclo 1 azul, Ciclo 2 violeta (ya construido en la ficha de turno).
- (Resuelta 2026-12-13) Envases se quedan dentro de Recibir, como paso propio con botones − / + y «Sin envases».
- ¿Qué roles usan Recibir/Aplicar en la práctica (estacionero, jefe)? Para probar con el rol correcto.

## 9. Entorno de prueba usado
Usuario QA `qaciclos` (id `0f297275…`, rol Estacionero) y datos DEMO en la base de DESARROLLO; **pendiente de borrar al terminar el proyecto** (tiene registros de custodia y relevos: receta de borrado en el seguimiento §3.J). Servidor de prueba y worktree ya cerrados.
