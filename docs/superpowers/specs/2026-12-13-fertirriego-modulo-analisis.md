# Fertirriego · análisis de las pantallas de apoyo y propuesta (2026-12-13)

Base: recorrido con clics a 412 px (QA, estación DEMO). Complementa `2026-12-13-campo-ux-analisis.md`. Criterio del usuario: gente que ve poco o lee poco; cada título y estado se entiende sin leer; no quitar funciones que ya tienen (están planificadas con agrónomos y alimentan el análisis).

## Problemas comunes a todas las pestañas
- Antes del contenido hay ~420 px de cabecera: banner verde, «Aa Ver mejor», Regresar/Actualizar, «¿Cómo se usa?», 4 botones de estación apilados, aviso de prueba y 6 pestañas. En el teléfono el contenido empieza abajo.
- Títulos de sección en gris pequeño sin marco (ya resuelto en la demo con `TituloSeccion`).
- Letras de 10–12 px en líneas de detalle; estados solo con texto.

## Por turno
Hoy: turnos plegados con una flecha diminuta; dentro «DDT plan 27 · DDT real —», «Fecha real sin aplicar», «Var. -10» (jerga). Botones Aplicar / Horas por DDT (bien, se conservan).
Propuesta:
- Una tarjeta por turno con la ficha de ciclo (azul/violeta), el ciclo en curso primero y abierto.
- Cada DDT con estado en color + icono + palabra: ✔ Aplicado (verde) · ● Toca hoy (naranja) · ⚠ Atrasado N días (rojo) · ○ Próximo (gris).
- Cantidades como «Plan 40 · Aplicó 40 · Falta 0» con barra; sin «Var.».
- DDT pasados sin aplicar visibles y con botón Aplicar (se pueden registrar después).

## Bitácora
Hoy: arriba trae «Por aplicar» (lo del plan que tocaba) y la gente se queja: la bitácora es para ver lo aplicado/historial. Después 3 filtros, 7 chips de tipo, «Filtros», «Expandir/Contraer bloques», 96 movimientos.
Propuesta:
- Quitar «Por aplicar» de Bitácora. Lo atrasado vive en Por turno (⚠ Atrasado) y en el inicio como «Atrasado» dentro de «Hoy toca».
- Bitácora = solo historial: por defecto «Hoy / 7 días», buscador de producto, chips grandes (icono + palabra), día enmarcado, cada movimiento una línea de ≥ 48 px (icono, producto, cantidad con signo y color, saldo); el detalle al tocar.

## Traslados
Hoy: formulario de 4 campos con selects sin búsqueda, un icono de calculadora sin explicar, botón «Enviar a autorizar», historial vacío con texto.
Propuesta:
- Dos pestañas grandes «Mandé» / «Me mandan». Lo pendiente que me toca resolver sale primero como tarjeta grande «Te mandan X de Y» con Aceptar / Rechazar.
- Nuevo traslado en pasos: ¿A dónde? (selector con búsqueda) → ¿Qué se manda? (productos de la bodega con «hay X» y − / +) → ¿Quién autoriza y por qué? (motivos rápidos: Se acabó / Sobra aquí / Otro) → Revisa y envía.
- Estados con color + icono: Esperando · Aceptado · Rechazado.

## Capacidades
Hoy: botones «Todas/estación» apilados, filas plegadas con 69 %, «Casi lleno», barras con E…F y «Puede recibir 201 L» en letra chica.
Propuesta:
- Selector de estación con búsqueda (o la estación actual por defecto).
- Por producto: nombre grande, barra de color (verde / ámbar / rojo) y la respuesta en grande «Cabe 201 L más»; ordenado de más lleno a menos.
- Editar capacidad se conserva (permiso).

## Relevos
Pendiente de recorrer.

## Orden sugerido de construcción en la demo
1. Estructura (cabecera corta + «Más» abre cada pantalla con título enmarcado). 2. Por turno. 3. Bitácora. 4. Traslados. 5. Capacidades. 6. Relevos, Contar, Devolver.
