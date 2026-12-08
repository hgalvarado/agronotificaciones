# Notificación de maquinaria a SAP (CO12) desde AGL · 2026-12-08

Estado: construido, **envío a SAP apagado** (`ENVIO_HABILITADO = False` en AGL `backend/notificacion_sap.py`).
En SAP solo se ha leído (COHV). **Publicado 2026-12-08:** AGL (el usuario) y AgroNoti `main` = `4620cf3`; `sql/217` en desarrollo y producción. Próximo SQL libre: 218.

## Cómo funciona
/MQ01 › «Notificar SAP»: una línea por renglón de labor y rol (equipo / implemento).
1. Marcar (casillas, filtros o «Marcar las primeras N»).
2. «Revisar en SAP» (solo lectura): cuáles ya están y su documento (notificación-contador).
3. «Guardar documentos hallados»: quedan «Notificada» en AGL y se mandan a campo.
4. «Simular»: las pantallas de CO12, de 10 en 10.
5. «Notificar en SAP»: apagado.

## Reglas
- **Solo se notifica un ticket en «Listo para notificar»** (antes «Pendiente de aprobación»; por dentro sigue siendo
  `PENDIENTE_APROBACION`). Excepción: lo que AGL ya notificó (complemento de horas o anulado en SAP) aunque el ticket siga
  en «Notificado». «Revisar en SAP» y «Guardar documentos» sirven en cualquier proceso.
- Un renglón con más de 24 h es error de dedo: sale «Horas imposibles» y no se notifica.
- Orden agrícola: UT del PEP + período SAP de la temporada + tarea + prioridad = ciclo. Servicio: /OS05 por UT del lote.
- Operación: por orden + puesto de trabajo (familia del equipo / implemento). Horas: las del renglón.
- Pendiente = horas del renglón − horas en SAP. Subir horas deja pendiente solo la diferencia.
- Bajar horas o cambiar lote/ciclo/fecha/labor/tarea/implemento/equipo de algo notificado: primero anular (CO13).
- Subir horas: motivo obligatorio (desde AGL, permiso «Maquinaria · Notificado en SAP»).
- Ticket «Notificado en SAP» solo cuando todas sus líneas están en SAP.
- Envío (cuando se encienda): ventana SAP propia; si SAP marca error antes de grabar se reintenta de una en una; el
  resultado se confirma leyendo el documento de cada línea (no el mensaje de la barra, como hacía la macro).

## Comprobado
- Contra la hoja MECANIZACION de noviembre: misma orden en 491/491 combinaciones; referencias 368/368; las líneas
  distintas eran registros cambiados en campo después de guardar el Excel.
- Octubre: 629 de 661 líneas «pendientes» ya estaban en SAP.
- QA con clics de un agente nuevo (Opus): todo pasa; sus 2 fallas (desplazamiento, marcadas ocultas) corregidas y
  verificadas. Sin probar: ventana de ~1200 px y escribir a mano en el buscador / casilla N. AGL listo para publicar.

## Archivos (AGL)
`notificacion_lineas.py` (qué), `notificacion_documentos.py` (documentos), `notificacion_registro.py`
(`data/maquinaria_notificaciones/`), `notificacion_sap.py` (servicio), `co12_sap.py` (pantallas),
`rpa_sap.leer_notificaciones` (COHV, lista PPIOR000, disposición `/CARMEN`), `views/maquinariaNotificar.js`.
Pruebas: `pruebas/prueba_notificacion_sap.py`, `pruebas/sql/217_notificaciones.sql`.

## Pendiente (decisiones y trabajo)
1. Publicar AGL → bajar de SAP «Solo las de la temporada» (ahora trae servicio y operaciones).
2. Revisar /OS05 (se siembran 30 órdenes tomadas del Excel de noviembre).
3. Antes de enviar nada: «Revisar» + «Guardar documentos» en octubre (y lo anterior).
4. Faltan órdenes: 1003-330/340/350 (T100, T101, T103), 1003-200 (T500, T300). Sin orden de servicio: Pista-1,
   Pista-3y4, Embarcadero, Jicaro-10. Sin operación: DVIM-F01 en 6442102/6442110/6442095, DVIM-J01 en 5714159.
5. Corregir horómetros con horas imposibles: tickets 20261202-fernandolazo-[fe9981a2] (503.5 h) y
   20261203-cristiangallo-[ed4f55c3] (10,007 y 86,506 h).
6. Primera notificación real juntos: UNA línea, mirando la ventana de SAP, verificar en CO14; luego encender.
7. Hecho 2026-12-08: `sql/217`, columna «SAP» de Labores y «Listo para notificar» en producción (probados con clics en desarrollo).
8. Mano de obra (planilla) todavía no está.
9. Hay líneas «iguales» (mismo equipo, lote, día y horas): la pantalla las avisa; revisar si son registros repetidos.
