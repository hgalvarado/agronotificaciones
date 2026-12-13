# Catálogos de maquinaria con AGL dueño · marco y bloque 1 (2026-12-07)

Pedido: «AGL manda y todo lo migramos aquí; Supabase solo intermediario». Análisis previo: «documento eliminado 2026-12-12 (ver git)».
Patrón: el de la 105 (zonas, temporadas, estaciones, turnos), generalizado.

## El marco (cómo se agrega el siguiente catálogo)
- **AgroNoti** (sql/210): `agl_id` en la tabla + funciones comunes `_agl_maq_*` (permiso, tabla temporal del plan, huella **SHA-256**, bitácora
  `seguridad.agl_publicaciones`, informe) + `fn_agl_publicar_<catalogo>(p jsonb)`. Dos catálogos hechos con ese molde: departamentos y puestos
  (210) y equipos (211). Para otro: copiar `fn_agl_publicar_departamentos` (el más corto).
- **AGL**: una entrada en `CATALOGOS` de `backend/catalogos_maquinaria.py` (paquete, revisión, función, pantalla) y listo: vista previa, publicar,
  «publicar todo» y estado salen solos. Pantalla: `frontend/js/views/catalogosMaquinaria.js` (panel + ventana de vista previa).
- **Reglas** (valen para todos): `simular:true` por defecto (vista previa sin escribir) · publicar exige la MISMA huella · cruce por `agl_id` y, la
  primera vez, por llave natural normalizada · los ids de Supabase no cambian · **solo se desactiva lo que ya estaba enlazado con AGL y AGL dejó de
  traer**; lo que nunca cruzó se reporta como `sin_cruce` y no se toca · lo que tiene movimientos en la temporada activa queda `protegida`.
- Informe: `{creados, actualizados, sin_cambios, desactivados, omitidos (protegidas), sin_cruce, por_catalogo}` + lista de cambios (antes → después).

## Qué viaja
| Catálogo | AGL | Campo | Notas |
|---|---|---|---|
| Departamentos | /LN02 (`lt_departamentos`) + «Torre Control» | `departamentos` | `tickets.departamento` y `perfiles.departamento` son texto: no se tocan |
| Puestos de trabajo | /PT01 (`mq_puestos`) | `puestos_trabajo` | el salario mínimo se mueve en sentencias aparte (índice único + disparador) |
| Familias | = puestos tipo FAMILIA | `familias_equipo` (por `puesto_trabajo_id`) | se crean las que falten |
| Equipos | /TL04 y /EQ01 (`flota`) | `equipos` | nombre, familia, distrito, visible en la app, activo |

**No viaja**: `contador_sap` (lo lleva `fn_cambiar_contador` con su historial; AGL lo muestra), `en_mantenimiento`, `comentario`, tarifas (M7).
Un valor vacío en AGL = «AGL no lo define»: campo conserva el suyo (así la primera publicación no borra familia/distrito de los tractores).
`visible_app` de una Bomba sale `false` aunque AGL no lo defina. Equipos solo en AGL (p. ej. `T6410-A39`): NO se crean salvo «crear los equipos nuevos».

## Permisos (planos, sin herencia)
- AGL (/SE01): `catalogos_maquinaria` (/PT01: editar puestos) y `catalogos_maquinaria_publicar` (/PT02: Mostrar = vista previa, Modificar = publicar,
  también en «Sincronizar todo»). Independiente de Fertirriego y de Maquinaria (/MQ01). La edición de equipos sigue con `taller_catalogos`/`base_datos`.
- AgroNoti: `catalogos_agl` («Ver» = vista previa, «Publicar»), el mismo de la 105.

## RLS (decisión §5)
sql/212: INSERT/UPDATE de `departamentos`, `puestos_trabajo`, `familias_equipo` y `equipos` solo `fn_es_admin()`; el usuario técnico escribe por las
funciones `security definer`. **No** se usó un disparador de bloqueo (rompería a `fn_cambiar_contador`, `fn_mot_publicar`, modo pruebas y el disparador
del salario mínimo). En la pantalla de Catálogos esas 4 pestañas salen de solo lectura con «Se administra en AGL (/PT01, /TL04, /LN02)».

## M0 · limpieza: NO se hizo (hay referencias vivas)
`tarifas_equipo`, `tarifas_labor`, `categorias_equipo` están vacías pero las usan funciones en producción (postgres no sigue dependencias dentro de plpgsql;
un `drop` pasaría y rompería en tiempo de ejecución):
- `fn_costo_ticket` (tarifas_equipo, tarifas_labor), `fn_desinfeccion_costo_logistica` y `fn_tarifa_equipo_dia` (tarifas_equipo; el disparador de logística de Desinfección);
- `_mot_intervalo` y `fn_mot_estado_campo` (categorias_equipo y `equipos.categoria_id`: intervalo de mantenimiento del motor en Motores).
Quitarlas pide redefinir funciones parchadas que manejan dinero y Motores: bloque aparte, con prueba de totales idénticos.

## Primera vez (orden)
1. En AGL: `/PT01` → «Completar desde campo» (trae puestos y, a cada equipo de /TL04, familia, distrito, contador SAP, visible y activo; solo llena vacíos).
2. Sincronizar (bajar) → vista previa de cada catálogo: debe mostrar casi 0 cambios (salvo el nombre de los equipos: «T6603-A75 Familia-02» → «… TRACTOR JOHN DEERE DV»).
3. Publicar en el orden departamentos → puestos y familias → equipos.
