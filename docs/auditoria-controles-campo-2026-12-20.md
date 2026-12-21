# Auditoría de controles · módulos de Campo (Fertirriego, Inyección, Motores)

> 2026-12-20 · Mirada de auditor externo sobre el **usuario normal** (el administrador queda fuera: sus permisos especiales son para resolver errores).
> Datos: producción, solo lectura, corte 2026-12-20. Estado: **propuesta para decidir**, nada de esto está construido (salvo el punto 0).

## 0. Hecho ya (pedido 1): la alerta «Revisar urgente» deja de ser urgente al revisarse/corregirse

- `sql/234`: si la operación no cambia el cuadre, el tanque **ya coincide con el visor** y alguien **ya leyó** la alerta → se resuelve sola (queda en el historial). Si nadie la ha visto, sigue abierta. Una operación que alinea con un ajuste del visor sigue avisando (es un descuadre nuevo, no se debe tragar).
- Teléfono: la ventana flotante solo sale para alertas **no leídas** por esa persona (al tocar «Ir al registro» deja de ser urgente para ella). Sigue en la lista de Alertas hasta resolverse; si cambia el valor, vuelve a salir.
- En desarrollo (SQL ×2, pruebas 188/190/191/193/194 OK). Producción: con «pasa a producción».

## 1. Lo que dicen los datos (producción)

| # | Hallazgo | Evidencia |
|---|---|---|
| H1 | **Cualquier usuario con «Aplicar» puede dejar la bodega en negativo marcando una casilla.** | 88 operaciones aceptadas con `SALDO_NEGATIVO`; 79 con la casilla `acepta_negativo`; **20 personas en 10 estaciones**. 17 % de las aplicaciones (80 de ~480). |
| H2 | **La base confía en lo que el teléfono declara** (`inmediato`): rechaza el saldo negativo solo si el teléfono dice «inmediato». La casilla lo pone en «no inmediato». | `_fert_mover` (sql/91); `sincronizador.sobreDe`. Las 79 llegaron con `inmediato=false`. |
| H3 | **Hay 22 saldos negativos vivos: −4,484 kg/L en total.** Dos causas distintas: (a) producto aplicado donde **nunca se registró una recepción** (Espino Méndez: melaza y E.M. CBA DV, recibido = 0); (b) se aplicó **más de lo recibido** (Vega calcio: recibido 5,000, aplicado 8,846). | Consulta de movimientos por estación y material. |
| H4 | **Las observaciones no las revisa nadie.** 1,170 de 2,488 operaciones (47 %) se aceptan «con observaciones» y **ninguna tiene revisión**. Solo se muestran en la vista de envíos de quien las hizo. | `fert_operaciones.revision_*`: 0 revisiones sobre aceptadas. |
| H5 | **Casi no se cuenta lo físico.** 6 conteos en todo el mes y 2 ajustes de conteo; **6 de 10 estaciones nunca contaron**. Solo 16 saldos iniciales. Sin conteo, un negativo no se puede distinguir de un olvido. | `fert_operaciones` tipo `conteo`; `fert_movimientos`. |
| H6 | **Fuera de plan sin explicación**: 59 aplicaciones (≈12 %) con producto fuera del plan o sin plan; el sistema deja aplicar cualquier material del catálogo. | `FUERA_DE_PLAN` 46 + `SIN_PLAN` 15. |
| H7 | **Ruido que esconde lo importante**: `SIN_UBICACION` aparece 908 veces (es un dato, no una falla). Con tantas banderas nadie distingue la grave. | 29 tipos de observación. |
| H8 | **Motores**: `FUERA_DE_ORDEN` 88, `VISOR_NO_CONTINUA` 32, `CONSUMO_SIN_HORAS` 18, `HOROMETRO_NO_CONTINUA` 15, `EXCEDE_CAPACIDAD` 19: todo se acepta y se anota; el cuadre del tanque es de lo mejor construido, pero lo demás sigue el mismo patrón «aceptar y anotar». | Conteo de observaciones. |
| H9 | **Los responsables no le dan importancia porque no cuesta nada ni nadie lo ve**: la alerta de saldo negativo es una por producto, sin dueño, sin plazo y sin consecuencia. | 22 abiertas desde hace días. |

Lo que sí está bien (no tocar): libro de movimientos que no se edita (solo anula con contrario), un registro por operación con id único (no duplica), custodia/relevo, el autor no atiende su propia alerta, correcciones con motivo, fechas del día aplicado casi siempre de hoy o ayer (309 de 354 el mismo día), el administrador corrige sin fricción.

## 2. Principio de diseño propuesto

**«Aceptar y anotar» → «aceptar con causa, dueño y plazo».** La realidad del campo manda (el producto ya se echó al tanque y no se puede «rechazar» lo ocurrido), así que **no se bloquea el registro para siempre; se bloquea la comodidad de dejarlo pasar**. Toda excepción debe tener: *causa elegida de una lista*, *responsable de regularizarla*, *plazo* y *cierre con evidencia*. Y todo se ve en un solo lugar.

## 3. Propuestas (de más a menos impacto)

### P1 · Saldo insuficiente: de casilla a excepción controlada
Hoy: casilla roja → se acepta. Propuesta:
1. **Primero el camino correcto**: al faltar producto, el formulario ofrece **«Me falta registrar una recepción»** (abre Recibir con la cantidad faltante ya escrita). Es la causa real de H3(a).
2. Si de verdad no hay recepción que registrar: **motivo obligatorio de una lista** (1 toque): recepción sin registrar · traslado sin registrar · error de conteo/saldo inicial · dosis mayor a la planificada · otro (texto). Sin casilla libre.
3. **Tope por permiso**: un permiso nuevo **«Aplicar sin existencia»** (matriz RBAC, no roles escritos en código) con un **margen** configurable por estación/producto (por ejemplo, hasta el 5 % o una cantidad). Pasado el margen la aplicación queda **«Pendiente de autorización»** y no mueve la bodega hasta que alguien con «Autorizar saldo» la apruebe desde su teléfono (el producto ya se aplicó: se registra, pero la excepción está abierta, con dueño y plazo, p. ej. 24 h).
4. **Freno de seguridad**: mientras una estación tenga un producto en negativo sin regularizar, **otra aplicación del mismo producto exige autorización** (evita que el negativo crezca como en Vega).
5. El administrador no cambia: sigue pudiendo todo.

### P2 · La base decide, no el teléfono
Dejar de depender de `inmediato`. El servidor clasifica cada operación: **en línea** (llegó dentro de la ventana respecto a la hora del servidor) o **diferida** (cola sin señal, caso legítimo). Las diferidas se aceptan (la realidad ocurrió) pero **abren la excepción** y piden el motivo al sincronizar. Además se guarda la **hora del servidor** y la **deriva del reloj del teléfono** como dato de auditoría.

### P3 · Una sola «Bandeja de excepciones» (arquitectura)
Tabla única `excepciones_campo` (tipo, módulo, operación, estación, producto/tanque, cantidad, causa, responsable, vence, estado, cerrada por/cuándo/nota) alimentada por **reglas**; en vez de 29 banderas sueltas, **~8 clases con gravedad** (saldo sin existencia, fuera de plan, descuadre de tanque, visor/horómetro discontinuo, exceso de capacidad, fuera de custodia, diferencia de relevo/conteo, corrección). Cada excepción **tiene dueño y vence**; al vencer escala al jefe de zona (alerta/push que ya existen). Vive en Supabase como intermediario y se baja a AGL como todo lo demás. `SIN_UBICACION` y similares pasan a ser un **dato**, no una excepción. Esto cierra H4 y H7 y sirve igual para Motores (H8).

### P4 · Conteo físico como rutina, no como opción
- **Conteo ciego** (no se muestra el saldo del sistema hasta que la persona escribe lo contado) al relevo y **al menos una vez por semana** por estación; si no se hace, excepción «Conteo vencido».
- **Relevo**: no se puede entregar la estación con un negativo sin causa registrada; el que recibe cuenta, y la diferencia queda a nombre del relevo (ya existe `DIFERENCIA_RELEVO`: solo hay que volverlo obligatorio).
- **Saldo inicial obligatorio** antes de la primera aplicación de un producto en una estación (cierra el hueco de arranque).
- Ajuste de conteo grande → requiere autorización (misma bandeja).

### P5 · Cerrar la causa raíz: recibir contra lo **esperado**
Los negativos tipo (a) nacen de entregas que nadie registró. AGL ya conoce las salidas de SAP por turno/orden: publicarlas como **«Por recibir»** en cada estación (producto, cantidad, turno, fecha). El estacionero **confirma contra la lista** (1 toque, con diferencia si no cuadra) en vez de escribir; lo que queda sin recibir después de N horas es excepción. Requiere la pieza de AGL de «salidas por turno» (ya existe parte en Órdenes/Salidas); es la mejora más estructural.

### P6 · Disciplina de plan
Producto **fuera de plan** o dosis fuera de una tolerancia (±X % del plan del día) → **motivo de lista** y visibilidad al jefe de zona; «Extra» también. No se prohíbe (el campo decide), se explica.

### P7 · Hacer que importe (visibilidad y consecuencia)
- **Tablero semanal por estación y por persona** (no es sanción: es espejo): exposición negativa, % de operaciones con excepción, antigüedad, conteos hechos, tiempo de regularización.
- **Banner permanente** en la estación del responsable: «3 productos en negativo · regularizar» hasta cerrarlos.
- Resumen semanal automático al jefe de zona (push). Las 22 alertas actuales pasan a tener dueño y fecha.

### P8 · Periodo cerrado
Retomar el **cierre mensual** del diseño original: pasado el cierre (AGL confirmó que bajó el mes), un usuario normal no crea ni corrige movimientos de ese mes sin autorización. El administrador sigue pudiendo.

### P9 · Motores (mismo patrón)
Mantener el cuadre del tanque; pasar `FUERA_DE_ORDEN`, discontinuidades de visor/horómetro y consumo sin horas a la **bandeja** con causa y dueño; revisar el permiso `motor_sin_alerta_cuadre` (hoy exime de la alerta: dejarlo solo para administradores/soporte y auditarlo).

### P10 · Facilidad de uso (para no perder la comodidad que se quiere)
Listas de causa de **un toque** (texto libre solo en «Otro»); atajo «registrar lo que falta» desde el mismo formulario; el margen configurable evita pedir autorización por diferencias menudas; estado claro por estación (verde / ámbar / rojo) en lugar de textos largos; todo operable con el mismo formulario de hoy (sin pantallas nuevas para el estacionero, salvo conteo y «Por recibir»).

## 4. Orden sugerido

| Fase | Contenido | Esfuerzo | Riesgo |
|---|---|---|---|
| 1 (rápida, sin cambiar el flujo) | Bandeja de excepciones + dueño/plazo para saldo negativo; limpiar banderas (SIN_UBICACION → dato); tablero semanal; banner; **regularizar los 22 negativos actuales** (con las estaciones, por causa) | Medio | Bajo |
| 2 | P1 (causa obligatoria + «me falta recepción» + permiso/margen + freno) y P2 (servidor decide) | Medio-alto | Medio: probar offline y en campo |
| 3 | P4 (conteo ciego, relevo obligatorio, saldo inicial) y P6 | Medio | Bajo |
| 4 | P5 («Por recibir» desde SAP vía AGL) y P8 (cierre mensual) | Alto | Medio: toca AGL |
| 5 | P9 (Motores a la bandeja) | Medio | Bajo |

Cada fase: SQL en desarrollo ×2, pruebas con clics por un agente nuevo, y producción solo con «pasa a producción». Sugiero **empezar por la fase 1 y la causa de los negativos actuales**, porque deja de crecer la deuda sin tocar cómo trabajan hoy.

## 5. Decisiones que necesito

1. ¿Un saldo negativo se **permite con margen** (cuánto) o **siempre exige autorización** salvo error evidente?
2. ¿Quién autoriza: **jefe de zona** de la estación, o un permiso aparte «Autorizar saldo»?
3. ¿Plazo para regularizar: 24 h, 48 h, fin de semana?
4. ¿Conteo **semanal** o cada relevo?
5. ¿Empiezo por la fase 1 y depuro los 22 negativos actuales con una lista por estación y causa?

## 6. Alcance y límites de esta auditoría
Revisado: Fertirriego (aplicar, recibir, relevo, conteo), alertas y Motores a nivel de datos y reglas. **No** se auditó a fondo: Inyección (comparte el patrón `acepta_negativo`; falta revisar su detalle), Labores Culturales, AgroMétricas ni Horómetros/Tickets. Los porcentajes salen de producción con prueba incluida en el cuadro; algunas causas (p. ej. si Espino Méndez recibe esa melaza de otra fuente) solo las confirma la gente de la estación.
