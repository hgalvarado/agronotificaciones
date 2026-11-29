# Registros de parámetros: horas de Fertirriego completas + informe PDF (2026-11-29)

Pedido del usuario (punto 3): en AgroMétricas › Registros de parámetros ver TODO lo de las horas de Fertirriego del turno y día
(cloro en cinta, cloro en cabezal, % de fertilización, horas de riego, horas de fertilización, hora de inicio y de fin) y sacar un
informe para imprimir con gráficas y datos.

## Datos (sql/168)

- `fn_agm_mis_registros` (125/126) ya unía `fert_bitacora_riego` por `turno_ciclo_id + fecha` (una fila por turno y día) y
  devolvía horas de riego, horas de fertilización y %. La 168 la **parcha por texto** (marcas `168:horas` y `168:dias`, idempotente)
  para devolver además `ppm_cloro_campo` (cloro en cinta), `ppm_cloro_cabezal`, `hora_inicio` y `hora_fin`, y para que un día
  sin parámetros pero con solo cloro u horas de inicio/fin también salga como fila «solo horas».
- Mismo join, sin función por fila nueva. Quién ve qué no cambia: `_agm_puede_ver_registro` (zonal estricto 156, «Ver registros»
  158/159). Sigue sin leer productos, cantidades ni ejecutores de Fertirriego.
- Órdenes: si se re-corre la 125 o la 126 → re-correr la 168.

## Pantalla

- `GRUPOS` (registrosPura): «Cloro en cinta» con dos series (Parámetros y Fertirriego, misma medida), y grupos nuevos «Cloro en
  cabezal» y «Horas de fertilización». Los grupos de Fertirriego (`fertirriego: true`) no se muestran sin dato (tarjetas y gráficas).
- Tabla: columnas Cloro cinta Fertirriego, Cloro cabezal, Inicio riego, Fin riego, Horas de fertilización (solo lectura).
- Detalle: sección «Riego del día (Fertirriego)» con las 7 medidas. Horas en hora de Honduras (`horaHonduras`, UTC-6).

## Informe (sin librerías nuevas)

- Botón **Exportar PDF** (solo en Parámetros, no en Índice de crecimiento) abre en pestaña nueva
  `/agrometricas/registros/informe?<filtros>` con los mismos filtros de la pantalla (`urlInforme` / `filtrosDeUrl`).
- Página de servidor: comprueba «Ver» o «Ver registros», pide `fn_agm_mis_registros` con la sesión de la persona en bloques de
  1000 (tope 5 = 5000 registros; si hay más, aviso en naranja) y recorta lo de selección múltiple con `filtrarLocal`.
  Sin JavaScript de gráficas en el navegador: abre rápido.
- Contenido: encabezado (rango, filtros, hora de generado), 6 indicadores (registros, turnos, días, fuera de rango, horas de
  riego total y por día, % de fertilización promedio), resumen por turno (si hay varios) y, por turno (hoja nueva cada uno):
  gráficas por FECHA de cada parámetro con datos (una escala por gráfica, nunca dos ejes; 24 cm punteado; punto naranja =
  fuera de rango) y la tabla del día a día (solo columnas con datos; inicio/fin si hay).
- Impresión: carta horizontal, márgenes 9 mm, cabeceras de tabla repetidas, filas y gráficas sin partir. La hoja usa colores en
  línea (blanco, tinta oscura, verde corporativo): se ve igual en tema claro u oscuro y en papel. Paleta de series validada
  (daltonismo y contraste): `#2E7D32, #7C4DCC, #E8621A, #1E6FB8`.
- «Guardar como PDF» del navegador (igual que los demás reportes: rotación, plan, maquinaria).

## Archivos

`sql/168_agrometricas_registros_horas_completas.sql`, `src/lib/agrometricas/informeRegistros.ts` (puro),
`src/components/agrometricas/InformeRegistros.tsx`, `src/app/(app)/agrometricas/registros/informe/page.tsx`, y cambios en
`registrosPura.ts`, `RegistrosTemporada.tsx`, `TablaRegistros.tsx`, `DetalleRegistro.tsx`, `TarjetasRegistros.tsx`,
`GraficasRegistros.tsx`, `GraficaLinea.tsx`.

## Fuera de alcance

- La vista «Resumen» (ResumenRegistros, lógica de AGL) no se tocó: no muestra cloro de cabezal ni inicio/fin.
- La exportación Excel de la tabla trae las columnas nuevas por ser columnas del DataGrid.
