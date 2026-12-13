# Maquinaria, labores, horómetros y tickets: AGL dueño, Supabase intermediario (2026-12-03)

Estado: dirección aprobada por el usuario (enfoque A, empezar por la fase 1). Este documento fija el diseño de la
arquitectura y el alcance de la fase 1. El análisis de catálogos de la fase 1 está en «documento eliminado 2026-12-12 (ver git)».

## Intención
El usuario quiere que AGL sea el dueño de todo lo de maquinaria, labores, horómetros, tickets y el plan de Emplasticado
(hoy en AgroNotificaciones/Supabase), y que Supabase quede solo como **intermediario**: lo vivo y lo reciente. Motivo: una
sola fuente de verdad (AGL manda), histórico y análisis completos en AGL, y menos cosas duplicadas.

## Hechos que condicionan el diseño
- Todo lo de este bloque pesa ~6 MB en producción (≈2.000 registros de labor, 2.400 líneas, 1.800 horómetros, 280 tickets,
  75 planes). El alivio de carga de Supabase viene de las consultas (ya mejoradas), no del volumen: el beneficio real es
  **dueño único, histórico y análisis**.
- AGL es solo de escritorio, corre desde la PC del dueño y comparte archivos por OneDrive: **no puede ser la base donde varias
  personas escriben a la vez** ni el destino directo del teléfono. Los capturadores y los revisores trabajan en AgroNoti
  mientras el ticket está abierto.

## Metas
- AGL manda los **catálogos y planes** (equipos, familias, implementos, labores, personal, puestos y tarifas, plan de
  Emplasticado…) y los publica a Supabase (patrón de `sql/105`: cruce por id de AGL, vista previa, nunca se borra lo
  referenciado, los ids de Supabase no cambian, en AgroNoti queda de solo lectura con aviso «Se administra en AGL»).
- Lo **cerrado** (ticket notificado en SAP y sus registros, horómetros y labores) baja a AGL con huella sha256, se verifica y
  se purga de Supabase pasado un plazo (patrón de Fertirriego / «Supabase solo intermediario»).
- **El administrador decide qué ven los usuarios en AgroNoti** (ver «Ventana de visibilidad»).

## Ventana de visibilidad y rehidratación (pedido del usuario 2026-12-03)
El administrador elige **desde qué fecha** y **por cuánto tiempo** ven datos los usuarios en AgroNoti. Si esos datos ya se
bajaron y purgaron, **se suben de nuevo** a Supabase para que se vean, con vencimiento.

- **Una ventana por pantalla/módulo (tickets, labores, horómetros, plan…)**: fecha de inicio visible (p. ej. 2026-01-01) y,
  para lo que se rehidrata, cuánto dura (días o meses). Se guarda en una tabla de configuración de Supabase
  (`campo_ventana`: módulo, desde, hasta/duración, quién la pidió, estado) y la lee la app para filtrar lo que muestra.
- **Rehidratar = AGL vuelve a publicar a Supabase** esos registros (mismos ids que tenían, marcados `rehidratado_hasta`).
  Cuando vence, un proceso los vuelve a purgar (solo lo rehidratado y no modificado: lo que se editó mientras tanto se baja
  otra vez a AGL antes de purgar).
- **Quién la dispara:** el administrador (con permiso en la matriz, no por nombre de rol) desde AgroNoti o AGL; y el
  **usuario** puede **solicitar** ver temporadas anteriores: se crea una solicitud (módulo, rango, motivo) que **AGL atiende
  cuando está activo** (AGL sondea las solicitudes pendientes, sube los datos y marca la solicitud «lista» con su
  vencimiento). Mientras AGL esté apagado la solicitud queda «pendiente» y el usuario lo ve así. Solo lectura: lo rehidratado
  no se edita (si hace falta corregir, se corrige en AGL).
- **Regla de seguridad:** la rehidratación nunca pisa un registro vivo con el mismo id y no cambia permisos: lo que el usuario
  ve sigue limitado por su rol/zona (RLS).
- Esto se construye en la fase 2 (archivo). La fase 1 deja lista la **tabla de ventana y de solicitudes** y los ids estables
  que la rehidratación necesita.

## Fases
1. **Catálogos y planes a AGL** (esta fase): los dueños pasan a AGL y se publican a Supabase; pantallas de solo lectura en
   AgroNoti; plan de Emplasticado incluido; `campo_ventana` y solicitudes (estructura).
2. **Archivo y rehidratación**: bajar lo cerrado (tickets, registros, horómetros, labores) a AGL con huella y purgar;
   rehidratar por ventana o por solicitud.
3. **Reportes y análisis en AGL**: costos, comparativo de horómetros y continuidad, sobre todo el histórico.

## Calidad de diseño en AGL (pedido del usuario 2026-12-03)
AGL es la plataforma principal y **la que ve y presenta la gerencia**. Toda pantalla o informe nuevo de este proyecto (y cada
módulo de AGL que se toque) debe estar **bien pensado**: jerarquía clara, información que se explica sola (no solo registros),
consistencia con el resto de AGL, estado vacío y de error cuidados, y presentable a gerencia. Antes de codificar cada pantalla:
definir qué decisión apoya y qué ve primero quien la abre; usar la skill de diseño; verificarla en el navegador con datos reales
o DEMO (claro/oscuro donde aplique) antes de darla por hecha. El usuario señala que algunos módulos actuales no llegan a ese
nivel: al terminar la fase 1 se propone una revisión de los más visibles.

## No metas
- No mover la captura ni la revisión a AGL (no es multiusuario ni móvil).
- No cambiar el modelo de permisos (matriz en base; sin roles escritos en código).
- No borrar nada referenciado: lo que sale de AGL queda inactivo.

## Qué queda a criterio del constructor de cada sub-bloque
Nombres de columnas/funciones, orden exacto de los sub-bloques dentro de la fase 1 (el análisis lo recomienda), forma de la
pantalla de AGL de cada catálogo (con los componentes y reglas de AGL: Selector Inteligente, DataGrid, Excel con listas).
