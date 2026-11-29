# Reglas de velocidad (obligatorias) · AgroNotificaciones + AGL

> Pedido del usuario 2026-11-29: «tener reglas que debes cumplir». Salen del informe
> `Informe_Velocidad_AgroNoti_AGL_2026-11-29.html` y de la medición de Opus. Toda pantalla, función SQL o vista nueva
> o cambiada se revisa contra esta lista ANTES de entregarla. Si no cumple, no se publica.

## Presupuesto

1. Ninguna pantalla de AgroNoti pasa de **1,5 s** ni de **500 kB** en el teléfono. AGL: ninguna pantalla pasa de **1 s**
   al volver a entrar, ni el navegador recibe más de **1 MB** de golpe.

## Base de datos (Supabase)

2. **Nunca una función por fila** en vistas o listados (tarifas, precios, permisos, nombres). Se une contra la tabla o se
   guarda el dato ya calculado. Ojo: una función `security invoker` revisa la RLS en CADA llamada (caso costos: 3,5 s → 0,17 s).
3. **Nunca `select('*')`** en listados: se piden solo las columnas que se pintan o exportan.
4. **Paginar** todo lo que crece (registros, historiales, salidas, bitácoras).
5. **Cada pantalla pide solo lo suyo**: nada de reusar la función «grande» de otro módulo para sacar un dato pequeño.
6. **Bajar solo lo que cambió**: catálogos y planes con versión/fecha; si no cambió, se responde «igual».
7. **Realtime** solo en las tablas que una pantalla vigila de verdad.
8. Antes de entregar SQL: medir con un usuario real (`set local role authenticated` + `request.jwt.claims`) en una
   transacción de solo lectura, no como `postgres` (el dueño se salta la RLS y engaña la medición).

## AGL (Python + OneDrive)

9. **No escribir si no cambió**: `storage.escribir_json` compara antes; una reescritura igual cambia la huella de la
   carpeta y hace que todas las PC vuelvan a armar la pantalla (parpadeo) y que OneDrive suba de nuevo.
10. **Estado técnico fuera de la huella**: horas de «última bajada», historiales de sincronización, sellos y cachés van
    en subcarpetas excluidas de `cambios.py` (`cache`, `_estado`).
11. **Lo pesado se sirve de lo guardado y se recalcula de fondo** (patrón `planificador_cache.py`): llave = (ruta, tamaño,
    fecha) de las fuentes. Nunca leer un Excel completo en cada visita.
12. **Datos que se leen juntos se guardan juntos** (un parquet/JSON por catálogo); no miles de archivos sueltos.
13. Toda vista declara sus `canales` (carpetas que escucha) y se refresca **solo la parte afectada**; si es pesada,
    avisa «Hay datos nuevos · Actualizar» en vez de remontar sola.
14. **Nada de borrados masivos dentro de OneDrive** (respaldos, cachés rotativas, temporales): eso vive en el disco local.

## Proceso

15. Medir antes y después (tiempo y tamaño) y anotar las cifras en el commit y en `proyecto-seguimiento.md`.
16. Los revisores automáticos (`scripts/revisar-bucles.mjs`, `scripts/revisar-ui.mjs`) avisan de `select('*')` y de
    funciones por fila en SQL nuevo.
