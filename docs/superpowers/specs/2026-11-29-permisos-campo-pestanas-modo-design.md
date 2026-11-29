# Permisos de Campo: pestañas sí/no y modo de acceso por módulo (2026-11-29)

Pedido (punto 1 del 2026-11-29): «cada PESTAÑA de cada módulo con acceso sí/no; que cada módulo (Fertirriego,
Motores, Parámetros/AgroMétricas, Inyección) pueda funcionar "por estacionero" o "por rol/zona" según elija el
usuario (hay digitadores de campo que no son estacioneros); no cerrar los permisos a una sola acción».

SQL: `sql/169_campo_pestanas_y_modo_acceso.sql` (corrida 2 veces en desarrollo).

## Cómo era

- Matriz de permisos por pantalla × acción × rol, con alcance (todas / sus zonas / sus estaciones) — sql 92/93.
- Registrar en Fertirriego y Motores pasaba por `_fert_autorizar`: permiso + alcance + **custodia** de la estación
  (o «Registrar por otro»). Motores además exigía el «Aplicar» de Fertirriego en la estación.
- Inyección (166) ya registra por zona sin custodia. AgroMétricas registra por zona (`fn_agm_puede_zona`).
- Las pestañas se veían todas con «Ver» del módulo.

## Decisiones tomadas

1. **Pestaña = acción de la matriz** (`acciones.pestana = true`, nivel 1, de lectura). No se creó otra tabla:
   la pantalla de Permisos ya las muestra (fila aparte «Pestañas» en la tarjeta del módulo), los niveles rápidos
   las encienden con «Ver», y `fn_mis_permisos` ya las entrega al teléfono como `pantalla:pestana_x`.
2. Pestañas creadas: Fertirriego (Bodega, General, Por turno, Bitácora, Relevos, Traslados), Motores (Hoy,
   Motores, Historial, Tanques), Inyección (Historial, Plan, Por lote, Bodega). Los códigos se comparten entre
   módulos (`pestana_historial`, `pestana_bodega`): cada permiso va por pantalla.
3. **Motores › General no lleva pestaña nueva**: ya tiene su permiso («Vista general» / «Auditar»).
   **AgroMétricas no lleva pestañas nuevas**: ya tiene sus dos puertas («Ver» = Parámetros de riego, «Ver
   registros» = Registros). Las vistas dentro de Registros (Resumen, Tabla, Gráficas…) quedan para después si
   el usuario las pide (una pestaña de Registros encendería «Ver» por la cascada; habría que tratarla aparte).
4. **Nadie pierde nada**: se conceden todas las pestañas a cada rol que hoy tiene «Ver» del módulo, con el mismo
   alcance. Equivalencia en desarrollo: 15 perfiles con «Ver» en esos módulos, **0 pestañas faltantes**
   (administrador y solo lectura las ven por su bandera).
5. **Cascada** (`fn_guardar_permiso`, la misma en la pantalla): apagar «Ver» apaga las pestañas; encender una
   pestaña enciende «Ver»; **dar «Ver» a un rol que no veía el módulo le da todas las pestañas** (por omisión
   «sí»; luego se apagan las que no quiera). Volver a dar «Ver» después de quitarlo vuelve a dar todas.
6. **Modo de acceso por módulo** en `pantallas.modo_acceso` (`estacionero` | `zona`), vale para todos los roles.
   Lo cambia quien tiene «Permisos · Editar» (`fn_guardar_modo_acceso`; queda quién y cuándo en
   `modo_acceso_por/en`). Tarjeta «Campo · Cómo se registra» arriba de Permisos.
   - **Por estacionero**: para registrar hay que tener la estación a cargo (o «Registrar por otro»).
   - **Por zona del rol**: basta el permiso de la acción y que la estación o el lote esté en su alcance (todas /
     sus zonas / sus estaciones), según la matriz. Sin custodia.
7. **Valores de arranque = lo de hoy**: Fertirriego y Motores «estacionero»; Inyección y AgroMétricas «zona».
8. Cómo respeta el modo cada módulo:
   - Fertirriego: `_fert_autorizar` no pide custodia en modo zona (sigue el permiso y alcance de la estación).
   - Motores: `_mot_autorizar` en modo zona pide el permiso de Motores con SU alcance
     (`_campo_estacion_en_alcance`), ya no el «Aplicar» de Fertirriego ni la custodia.
   - Inyección: en modo estacionero un disparador en `iny_aplicaciones` exige tener a cargo una estación de la zona
     del lote (solo registros por zona hechos por una persona; AGL, administrador, envíos viejos e histórico no).
     No se tocó `_iny_op_aplicacion_lote` (la trabaja otro agente).
   - AgroMétricas: en modo estacionero «Registrar parámetros» solo en zonas donde tiene a cargo una estación.
9. El teléfono recibe el modo desde la página (servidor, `getAccesoCampo`: una lectura pequeña de `pantallas`) y lo
   aplica en `MarcoRegistro`/`puedeRegistrar` con un contexto (`ProveedorModoAcceso`). Sin la 169 cae a lo de antes.

## Archivos

- `sql/169_campo_pestanas_y_modo_acceso.sql`
- `src/lib/campo/pestanas.ts` (puro), `src/lib/campo/accesoCampo.ts` (servidor), `src/lib/campo/modoAcceso.tsx` (contexto)
- Páginas `fertirriego`, `motores`, `inyeccion`; `CampoFertirriego`, `CampoMotores`, `CampoInyeccion`,
  `MarcoRegistro`, `PanelEstacion`, `VistaTurnos`
- Permisos: `admin/permisos/page.tsx`, `ModoAccesoCampo.tsx` (nuevo), `PermisosPantallas.tsx`, `TarjetaPermisosPantalla.tsx`

## Riesgos

- Modo zona en Fertirriego: la pestaña Bodega sigue mostrando la custodia y el relevo (informativo); el registro no
  la pide. Envíos sin señal que llegan tarde: en modo estacionero de Inyección el disparador RECHAZA (no marca
  «fuera de custodia»); queda en Envíos con el mensaje.
- Motores en modo zona: la lista de estaciones del teléfono sale de Fertirriego; un digitador sin «Ver» de
  Fertirriego podría no ver estaciones (no verificado).
- Pasar Fertirriego a «zona» en producción quita la exigencia de custodia a todos los roles con «Aplicar»: decisión
  del usuario.
- Si se re-corre la 91, 109, 130 o 159 → re-correr la 169.
