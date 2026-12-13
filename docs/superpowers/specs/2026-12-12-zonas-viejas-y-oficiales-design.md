# Zonas viejas (7) en registros y zonas oficiales (4) en reportes · diseño

Estado: BORRADOR para aprobación del usuario (2026-12-12). Nada construido.

## Intención
La temporada pasada eran 7 zonas; esta temporada la gerencia maneja 4. El usuario quiere **seguir registrando con las 7** (así se maneja correctamente en campo y en AGL) y que **reportes y cifras oficiales/gerenciales salgan con 4**.

| Zona vieja (registro) | Zona oficial (reporte) |
|---|---|
| Zona-1 | Zona-1 |
| Zona-2A | Zona-2A |
| Zona-2B | Zona-3A |
| Zona-2C | Zona-2A |
| Zona-3A | Zona-3A |
| Zona-3B | Zona-3B |
| Zona-3C | Zona-3B |

## Metas / no metas
- Meta: una sola fuente del mapeo (catálogo `zonas` de AGL); si mañana hay otra fusión se edita una fila.
- Meta: AGL manda; el paquete a Supabase lleva el mapeo; AgroNotificaciones lo usa.
- No meta: tocar datos históricos (temporada 2025-2026 y anteriores): se dejan tal cual; los reportes los convierten a oficial al leer.
- Anti-meta: que una zona vieja aparezca en un reporte gerencial, o que una cifra oficial cambie de total al re-agrupar.

## Decisiones del usuario (2026-12-12)
- Opción A: el lote guarda la zona vieja; la oficial se calcula al leer.
- Solo la temporada 2026-2027 tiene lotes en el catálogo; las zonas 2B, 2C y 3C no existen en el catálogo y hay que crearlas.
- La Vega-1/2/3 (1002-010/020/025) son Zona-1 desde la temporada pasada: NO se mueven.
- Zamora-3 y Zamora-4 ya no son de la empresa: no se crean.
- Las órdenes de servicio (Api, Comb, Fito, INO, LC, Lancha, Meca, Taller, «Fertirriego Zona-X», BOMBA-6_(I&D)) no llevan zona vieja: quedan como están.
- En los registros todo queda con la zona vieja; el mapeo a oficial es solo en reportes.
- Históricos: no se tocan; los reportes los mapean al leer.
- Clasificación de lotes: `Escritorio\Lotes_Zonas_Viejas.xlsx` (columna F), verificada contra `15. Areas Lotes Finca SR Temp. 25-26.xlsx`: 73/76 coinciden y las 3 diferencias (La Vega) están resueltas arriba.

## Enfoque
1. **AGL · catálogo `zonas`:** crear Zona-2B, Zona-2C, Zona-3C; columna nueva `zona_oficial` (relación al mismo catálogo) con la tabla de arriba.
2. **AGL · lotes 2026-2027:** cargar la zona vieja de cada lote desde el Excel (respaldo previo, solo `UPDATE` con filtro).
3. **AGL · lectura:** una función única «zona oficial de X» (en backend, junto a catalogos) y los reportes gerenciales la usan: Emplasticado (`por_zona`), Labores Culturales (`por_zona`, demanda de personal), AgroMétricas (`_zona_historica` pasa por el mapeo), motores (`por_zona`), salidas/tablero (costo por zona /OS05), Fertirriego análisis/cubo.
4. **Puente a Supabase:** `catalogos_campo.py` (zonas) y `catalogos_maquinaria.py` llevan `zona_oficial`; SQL nuevo (≥223) agrega `zonas.zona_oficial_id`.
5. **AgroNotificaciones:** reportes y tablero (`tablero/agrupacion.ts`, `plan/[proceso]/reporte`, vista general de capacidad) agrupan por la oficial; captura y detalle muestran la vieja.
6. **Semillas y SAP:** `arranque.py` conserva las 7; revisar el encabezado «ZONA 3A» de la tabla de turnos de SAP (`turnos_sap_escritura_lista.py`) antes de crear turnos con zona vieja (requiere abrir SAP: avisar antes).

Alternativas descartadas: (B) lote con dos columnas (zona de 4 + zona operativa): cambio pequeño pero el mapeo queda repetido en cada lote; el usuario eligió A por eficiencia a futuro. Copiar la oficial en cada registro: se desfasa.

## Tres chequeos
1. **Antes (solo lectura):** inventario hecho (58 archivos AGL y piezas de AgroNoti, tres tipos de zona: del lote, del turno/estación, copiada como texto). Falta la foto de cifras por zona actuales (Emplasticado, Labores, /OS05, AgroMétricas) para comparar.
2. **Durante:** tras cada paso, los totales por zona oficial deben igualar la foto y el detalle debe mostrar las 7. Pruebas de AGL en copia aislada; SQL primero en desarrollo; pruebas unitarias del mapeo (cada zona vieja → oficial, zona desconocida → se informa, no se esconde).
3. **Final:** QA con clics por un agente nuevo, en AGL y AgroNotificaciones, comparando contra la foto; verificación de que ningún reporte gerencial muestre 2B/2C/3C.

## Decisiones adicionales (2026-12-12, usuario)
- **Turnos y estaciones también pasan a zona vieja** (más cómodo para registrar). Derivado de los lotes que ya usan (`Temporada_Temporada_2026-2027.xlsx`: 164 transacciones, 0 turnos con zonas mezcladas): Rubio y Zamora → Zona-2B; Espino Laguna y Espino Mendez → Zona-2C; Sierra y Estacion-C → Zona-3C; el resto no cambia (Vega, Embarcadero, Congolon, Estiquirin, Carretales → 1; Papalon-1/2/3 → 2A; Estacion-A → 3A; Estacion-B y Glorieta → 3B; Bomba-6 Investigación → I+D). Turnos usados: 13 → 2B, 12 → 2C, 19 → 3C. Turnos del catálogo sin transacción (125 − 87 usados): se asignan por la zona vieja de sus lotes en el Plan/Plantilla o, si no hay dato, se pide al usuario.
- **Registros ya guardados** con zona nueva en texto (Cabecera_Turnos: 98 Pendiente + 66 Creado) y en AgroNotificaciones (`zona_id` en registros de la temporada 2026-2027): se corrigen a la zona vieja de su estación/turno; históricos 2025-2026 no se tocan.
- **Permisos por zona (`perfiles_zonas`, 38 usuarios en producción):** NO se oficializan; se recalculan por las estaciones de cada usuario (`perfiles_estaciones`, 37 usuarios): la zona de cada estación (vieja) pasa a ser su zona. Usuario con zona pero sin estaciones (o con la zona inactiva «Zona 2C» de producción): se le asignan las zonas viejas que se funden en la suya (p. ej. 3A → 3A y 2B) y se le deja en una lista para revisión. Se entrega un informe de antes/después por usuario y un análisis final de lo que falle (solo lectura primero).
- Producción ya tiene zonas inactivas «Zona 2B», «Zona 2C», «Zona 3C» (con espacio, no guion): se reutilizan/renombran a «Zona-2B/2C/3C» y se activan, en vez de crear nuevas.

## Para el constructor
Producción solo con «pasa a producción»; AGL lo publica el usuario; SQL idempotente, con WHERE; respaldo previo de lotes y zonas; ajustar el seguimiento en las dos copias al cerrar.
