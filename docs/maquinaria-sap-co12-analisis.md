# Maquinaria → AGL + notificación a SAP (CO12): análisis de la carpeta «TEMP. 26-27» (2026-12-07)

> Análisis de SOLO LECTURA. Se abrieron copias de los 4 libros (no se tocó el original):
> `16.01 AGOSTO`, `16.02 SEPTIEMBRE`, `16.03 OCTUBRE`, `16.04 NOVIEMBRE` 2026 (`.xlsb`, carpeta
> `TORRE DE CONTROL\MY-AGRI\TORRESR-NOTIFICACIONES\MYAGRI-REGISTROS NOTIFICACION SAP\TEMP. 26-27`).
> Detalle numérico medido sobre noviembre (el más completo). Lo no verificado está marcado.
> Complementa `docs/maquinaria-fase1-analisis.md` (catálogos) y
> `docs/superpowers/specs/2026-12-03-maquinaria-a-agl-design.md` (arquitectura AGL manda).

## 1. Qué es hoy el proceso (un libro de Excel por mes)

Cada mes se arma a mano un libro con 6–9 hojas y 2 macros. Flujo real:

1. Los capturadores registran en AgroNoti (tickets → horómetros y labores).
2. El usuario **exporta/pega** esos datos al libro del mes (hojas `HOROMETROS`, `MECANIZACION`) y pega la **planilla de
   mano de obra** (hoja `MANO-OBRA`, boletas con Lps y área) y lo de Siembra diaria (Power Query «Siembra_Diaria», que sale
   de AGL/Trasplante).
3. Las fórmulas del libro **resuelven lo que SAP pide**: orden, operación, puesto de trabajo, clase de actividad,
   referencia de notificación.
4. Se lanzan las macros que **teclean en SAP CO12** (confirmación de órdenes) y devuelven OK/ERROR a la hoja.
5. Se concilia contra **KSB1** (costos por centro de costo en SAP) y contra la planilla (hoja `COMPARATIVOS`: Speta vs Excel
   vs 1 % INFOP, para LC / OP / AY).

### Hojas (noviembre)
| Hoja | Filas | Qué es |
|---|---|---|
| `BASEDATOS` | 10.847 | Tablas de apoyo (ver §2) |
| `MECANIZACION` | 1.593 (94 tickets) | Una fila = una **operación de SAP** de una labor de maquinaria (tractor/implemento) |
| `HOROMETROS` | 1.327 (190 tickets) | Lecturas HI/HF por equipo/turno/operador, con comparativo de continuidad |
| `MANO-OBRA` | 728 | Boletas de jornal (Lps, área, puesto DVMO-LC/OP/AY) → horas a notificar |
| `COMPARATIVOS` | ~300 | Conciliación planilla vs Excel por puesto |
| `KSB1` | 1–2 | Reporte SAP pegado para conciliar |

## 2. Las reglas de SAP escondidas en las fórmulas (lo que AGL debe replicar)

Todo se resuelve con 5 tablas de `BASEDATOS`:

| Tabla | Filas | Contenido |
|---|---|---|
| `TablaNomenclaturas` | 226 | UT (p. ej. `1002-110`) → nombre de lote (Arenales-1) |
| `TablaOrdenes` | 573 | llave `UT+Ciclo+Tarea` (o `UT+"T"+SERVICIO`) → **Orden SAP** (p. ej. 5714722) |
| `TablaPuestoTrabajo` | 10.845 | `Orden+Operación` → **Puesto de trabajo**, **Clase de actividad 2 y 3**, **Ref. notificación** |
| `tablaTractores` | 102 | Tractor → **Familia** (DVJD-F01/F02/F04, EQUIPO PESADO) y distrito |
| `TablaPTrabajoActividad` | 36 | Puesto de trabajo → clase de actividad |
| `Tabla17` (tarifas) | 16 | Temporada × puesto (DVMO-LC/OP/AY, Camión…) → Lps/hora |

### Mecanización (cada fila de `TablaHistorialMecanizacion`)
- **Orden** = si la tarea es `SERVICIO` → orden de servicio del departamento (p. ej. `INO` Inocuidad = 300178); si no →
  orden del PEP por **UT + Ciclo + Tarea (T103, T203, T500…)**.
- **Puesto de trabajo** = buscar `Orden+Operación` en `TablaPuestoTrabajo` (la operación 50/210 etc. define si es tractor
  F02, implemento DVIM-J01, etc.). **Familia** del tractor sale del código de puesto.
- **Edad (DDT)** = fecha − primera siembra de la UT/ciclo (de Trasplante).
- A SAP se manda: Orden (`AFRUD-AUFNR`), Operación (`AFRUD-VORNR`), Fecha (`AFRUD-BUDAT`, `dd.mm.aaaa`),
  **horas** (`AFRUD-ISM02`) y unidad `H` (`AFRUD-ILE02`).
- Tareas más usadas en noviembre: T100 (610), T103 (364), T500 (306), SERVICIO (123), T203 (62), T502, T300, T501, T101.

### Mano de obra
- **Orden** = `UT + Ciclo + Tarea` (T100 = labores culturales…); **Operación** por `Orden + Puesto` (DVMO-LC/OP/AY).
- **Horas a notificar** = (Tarifa × Avance) ÷ **Lps/hora del puesto** (LC 51,46 · OP 60,75 · AY 56,25 · Camión 245) y se suma
  el **1 % INFOP** (`Lps + Infop = Tarifa×1,01`). Tarifa = Lps de la boleta ÷ área de la boleta.
- A SAP va en la **actividad 3** (`AFRUD-ISM03` / `ILE03`), distinto de mecanización (actividad 2).

### Horómetros
- `Horas = HF − HI`; `Familia` por tractor; **Comparativo** = HI de hoy − último HF anterior del mismo equipo
  (detecta saltos). La columna `St = NOT` marca 242 de 1.327 lecturas (probablemente «notificado»; **no verificado**).

## 3. Las macros (`CO12_Mecanizacion`, `CO12_Mano_Obra`)

Misma lógica, dos hojas. Teclean en la pantalla de CO12 mediante **SAP GUI Scripting** (`GetObject("SAPGUI")`, primera
sesión abierta):
1. Pide con el ratón fila inicial y final.
2. Entra a `/nco12`, llena **10 filas por pantalla** (`AFRUD-AUFNR/VORNR/BUDAT/ISM02|03/ILE02|03`), da Intro 12 veces y
   **graba** (`btn[11]`).
3. Lee **un solo mensaje de la barra de estado** y lo copia a las 10 filas (`OK`/`ERROR` + «Se han efectuado 10
   notificaciones»); mecanización además guarda fecha-hora. Reinicia CO12 y sigue.
4. Solo procesa filas con `ESTADO_CARGA` vacío (así se puede reanudar).

Mano de obra en noviembre: 728 filas, todas `OK` (720 con «10 notificaciones», 8 con «8»).

## 4. Debilidades que hay que arreglar al llevarlo a AGL

1. **El resultado es por lote de 10, no por fila.** Si una de 10 falla, las 10 dicen `ERROR` (o dicen `OK` aunque SAP
   haya rechazado alguna: lo único que se mira es el tipo de mensaje de la barra). No hay verificación posterior.
2. **264 de 1.593 filas de mecanización (16,6 %) no tienen Orden** (fórmula devuelve vacío). Causa: no existe en
   `TablaOrdenes` la orden de esa UT/ciclo/tarea. Peores casos: `1003-350/340/330 T100` (58 filas), `T500` en 1002-060/170/050/180/070,
   `T203` en 1002-050/170/020/180. Hoy el usuario lo descubre al revisar a mano. **AGL ya tiene el catálogo de órdenes
   (/OS01) y el script de creación CO01**: puede avisar «falta la orden» y ofrecer crearla.
3. **Estado de mecanización casi vacío** (1 `OK` de 1.593 en noviembre): ese mes aún no se carga, pero no hay forma de ver
   avance/pendiente por ticket.
4. **Todo depende de pegar datos a mano** y de que las 5 tablas de `BASEDATOS` estén al día; se copian de mes en mes
   (hay 4 libros con tablas distintas).
5. Las macros exigen **una sola ventana SAP**, no se puede usar la PC mientras corren, y no distinguen un error de red de
   un error de datos. No hay reintento ni bitácora fuera del Excel.
6. **Doble digitación de reglas**: la regla de qué orden/operación/puesto corresponde vive en fórmulas Excel, no en un
   catálogo único; la misma información ya está (parcialmente) en AGL (`Órdenes SAP`, `Estructura PEP`, `Flota`, `Trasplante`).
7. Horas de mano de obra salen de dividir Lps entre tarifa: se pierde si la tarifa de la temporada no está en `Tabla17`.

## 5. Qué ya tiene AGL que sirve (lo que NO hay que reconstruir)

- **SAP GUI Scripting con control**: `scripts_agl/SAP/{CA02,CO01,COHV}` (VBS + JSON de parámetros, modo `simular`/`ejecutar`,
  una sesión SAP propia, verificación por orden, log), lanzador Alt+8 y /SC01. Es exactamente el molde para un script
  `CO12/NotificacionSAP.vbs`.
- **Órdenes SAP por proceso** (/OS01, `ordenes_sap.py`, `creacion_ordenes.py`): ya conoce las órdenes por PEP/proceso/ciclo
  y puede crear las que falten.
- **Flota** (/TL04, 70 equipos), **Trasplante** (siembra por UT y ciclo = la «Edad»), **Planificador/Labores culturales**
  (lote×ciclo×labor, DDT), **Costos/precios** y la regla «Supabase solo intermediario» con baja por huella sha256.

## 6. Qué falta del lado de AgroNotificaciones (hoy es dueño de Tickets)

Supabase tiene: `tickets` (proceso 0 Registrando → 1 Revisando → 2 Pend. aprobación → Notificado en SAP), `horometros`
(1.969), `registros` + `registro_detalle` (2.037 labores; 2.497 detalles), catálogos de maquinaria (equipos, familias,
puestos, tarifas, implementos, labores, operadores). 70 funciones y 6 vistas dependen de eso. La captura y la revisión
**tienen que seguir en AgroNoti** (teléfono, varias personas, sin señal): AGL es solo escritorio y se comparte por OneDrive.

## 7. Lo que pide el usuario y cómo encaja

| Pedido | Respuesta técnica |
|---|---|
| Módulo nuevo «**Maquinaria**» en AGL, bien construido | Pantallas de AGL: Tickets · Horómetros · Labores · Notificación SAP · Conciliación |
| AGL manda, Supabase intermediario | Catálogos y planes se publican de AGL a Supabase (patrón sql/105); lo **cerrado** baja a AGL (huella) y se purga; ventana de visibilidad |
| «Todo se pueda modificar desde AGL y se refleje en AgroNoti» (cerrar ticket, cambiar proceso, editar) | **Cola de órdenes AGL→Supabase**: AGL ejecuta cada cambio con el usuario técnico «Integración AGL» llamando a las mismas funciones que usa la app (`cerrar`, `actualizar_tickets_masivo`, corregir línea…), con bitácora. Lo ya archivado se edita en AGL y se **rehidrata** si hay que verlo en el teléfono |
| Notificar a SAP (CO12) desde AGL | Script `CO12` nuevo con el molde de CO01/COHV; **resultado por fila**, verificación, reanudación, bitácora; las reglas de orden/operación/puesto salen de catálogos de AGL (no de fórmulas) |
| Mano de obra a SAP | Misma pantalla; viene de la planilla de boletas + labores culturales de AGL |

## 8. Recomendación de construcción (para el paso 2)

Orden por valor y riesgo, cada uno probable y reversible:

- **M-A · Notificación SAP (CO12) desde AGL leyendo lo que hoy se pega al Excel.** Es el beneficio inmediato y cierra el
  hueco de las 264 filas sin orden. Primero **modo simular** (muestra qué se mandaría y qué falta) y **ejecutar con
  verificación por fila**. No toca Supabase.
- **M-B · Catálogos de maquinaria a AGL** (equipos+familias, puestos y tarifas, implementos, labores, operadores): lo ya
  analizado en `maquinaria-fase1-analisis.md` (M0–M9). Aquí AGL pasa a ser dueño.
- **M-C · Tickets/horómetros/labores en AGL** con la cola de órdenes para editar/cerrar/cambiar proceso desde AGL y reflejarlo
  en AgroNoti; baja de lo cerrado con huella; ventana de visibilidad.
- **M-D · Conciliación** (KSB1 vs notificado; planilla vs mano de obra): reemplaza `COMPARATIVOS` y `KSB1`.

## 9. Decisiones que necesito del usuario antes del paso 2

1. **¿Empezamos por M-A (CO12 desde AGL)?** Es lo que más ahorra hoy y no requiere migrar datos.
2. **¿De dónde saca AGL los datos de la notificación?** Opción recomendada: AGL **lee directo de Supabase** los tickets
   cerrados/aprobados de maquinaria (ya no se pega al Excel) y la planilla de mano de obra se importa a AGL (¿en qué formato
   llega la «boleta»/Speta? hay que ver un ejemplo).
3. **Cambiar proceso/cerrar desde AGL:** ¿basta que AGL lo haga cuando está abierto y con Internet (cola de órdenes), o
   también debe poder editar sin conexión y subir después? (Recomiendo lo primero.)
4. **Mano de obra (LC/OP/AY)** ¿pasa al mismo módulo Maquinaria o a Labores Culturales? (Recomiendo: se notifica desde la
   misma pantalla de SAP, la fuente son las boletas.)
5. **Las 264 filas sin orden:** ¿se crean las órdenes faltantes con el script CO01 ya hecho antes de notificar? (Recomiendo
   sí, con la misma regla de «no repetir».)
6. Confirmar significado de `St = NOT` en Horómetros y de la columna `Ref Notificacion`.
