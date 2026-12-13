# PROYECTO PRIORIDAD 1 · Campo: ciclos bien distinguidos + interfaz visual y guiada

Creado 2026-12-13 por pedido del usuario. Es la prioridad 1 de AgroNotificaciones. Mantener este documento al día al cerrar cada fase.

## Por qué (en palabras del usuario)
- «Cada temporada se manejan 2 ciclos, no solo 1, y tiene que estar distinguido.» Los muchachos no sabían distinguir qué turno era de qué ciclo porque aparecían juntos en la aplicación.
- «Hoy siento que el usuario se le hace complicado entender, por ejemplo cuando hace una recepción, o cuando va a aplicar.»
- «Que la interfaz realmente ayude al usuario, lo guíe. No es necesario mucho texto, porque el usuario en campo es visual: cada paso, cada encabezado, cada nota debe quedar bien entendida, con resaltes, que con solo ver no necesite leer y ya sepa dónde está y qué toca hacer.»
- «A veces hasta yo me confundo y soy el creador: la pantalla se satura de cosas, no se distingue qué es cada cosa, no orienta.»
- «Tenemos que tener una herramienta versátil.»

## Metas / no metas
- Meta 1: ningún turno de un ciclo puede confundirse con el de otro, ni llegar a campo antes de que el usuario lo abra.
- Meta 2: cada pantalla de campo responde sin leer: ¿dónde estoy?, ¿qué toca ahora?, ¿qué hago si me equivoco?
- Meta 3: un vocabulario visual común en todos los módulos de Campo (pasos, encabezados, estados, chips de turno/ciclo, acciones), no parches por pantalla.
- No meta: nuevo modelo de datos (el actual por `turnos_ciclo` es correcto; ver `2026-12-13-ciclos-y-rediseno-campo-analisis.md`).
- Anti-meta: más texto; más botones por pantalla; que el rediseño cambie cálculos o permisos.

## Fases, puntos de control y entregables
| # | Fase | Entregable | Punto de control con el usuario |
|---|---|---|---|
| 1 | **Compuerta «Abrir Ciclo N en campo»** (AGL → campo; opción A aprobada 2026-12-13) | Panel de publicación con «Ciclos en campo», vista previa de apertura, aviso por siembra cercana, aviso al cerrar con registros; el estado inicial es Ciclo 1 abierto / Ciclo 2 cerrado; prueba de que el paquete no cambia hoy | Usuario prueba el panel; publicar AGL con su orden |
| 2 | **Etiqueta de turno con ciclo en TODA la app de campo** (antes del 21/01, cuando empiece la siembra del Ciclo 2) | Componente único + confirmación al registrar en turno de otro ciclo | Publicar a producción con su «pasa a producción» |
| 3 | **Análisis de UX de todos los submódulos de Campo** con referencias externas citadas | `docs/superpowers/specs/2026-12-13-campo-ux-analisis.md`: inventario, flujos medidos (toques, decisiones, líneas de texto), heurísticas, patrones transversales, propuestas por módulo | Usuario revisa y aprueba las propuestas |
| 4 | **Demo fiel** de la interfaz objetivo (formato por decidir con el usuario) | Demo navegable con datos DEMO en desarrollo, en 412 px claro/oscuro | Usuario valida o corrige antes de construir |
| 5 | **Mejoras por módulo**, empezando por Fertirriego (recepción, aplicación) | Pantallas rehechas con el patrón aprobado, QA a 412 px | Un módulo a la vez, con su visto bueno |
| 6 | **Análisis forense de AGL** (solo lectura) | Informe de hallazgos | Cuando el usuario lo pida |

## Criterios de diseño del usuario (resumen operativo, ya vigentes)
Visual antes que texto; un solo paso claro a la vez; resaltes con icono + palabra (nunca solo color); jerarquía fuerte (qué es lo principal); no saturar; todo operable a 412 px y con guantes (≥ 44 px); claro/oscuro; sin "?" en el Tab. Referencia ya existente: `docs/guia-ui-ux.md`.

## Estado
- Fase 1: en curso (2026-12-13).
- Fases 2–6: pendientes de fase 1 y de los puntos de control.
