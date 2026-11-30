# Fertirriego · «Corregir» cualquier registro (diseño, aprobado 2026-11-30)

Pedido del usuario: «tener acceso como administrador para editar cualquier registro en fertirriego, porque los usuarios
pueden cometer errores con la fecha, las dosis, cantidades…»; «son registros nuevos o viejos, quiero tener el control completo».

## Por qué
Hoy un error se arregla con «Anular» + volver a registrar, y eso solo lo puede hacer quien tiene «Anular» en esa estación.
El usuario (Torre de Control) necesita corregir directamente, sin depender del estacionero, y también lo ya bajado a AGL
y purgado de Supabase (retención 30 días).

## Metas
- Botón **«Corregir»** en cada registro de Fertirriego: aplicación (incl. histórica), recepción, conteo, horas/bitácora de
  riego, relevo, traslado, envases. Abre el MISMO formulario ya lleno; todo campo editable (fecha, turno/DDT, producto,
  dosis, cantidades, horas, % fertilización, cloro, comentario). Motivo corto obligatorio.
- Permiso nuevo **«Corregir»** (`fertirriego · corregir`) en la matriz; sin roles hardcodeados. La sql lo concede
  al rol que hoy tiene acceso total (como hicieron 158/159 con permisos nuevos); el usuario lo da a quien quiera.
  Alcance: cualquier estación (no depende de custodia).
- **Recientes (aún en Supabase):** se corrigen en AgroNoti. La base, en una sola transacción: anula el original (como
  «Anular») y crea el corregido con su UUID nuevo; saldos/kardex se ajustan solos; el libro sigue inalterable.
- **Viejos (ya purgados de Supabase):** se corrigen en AGL (/FR01, Bitácora/Detalle) con el mismo botón, motivo y huella;
  AGL guarda la corrección como capa propia sobre lo bajado y todos los análisis/comparativos/kardex de AGL la usan.
- **Huella de toda corrección:** quién, cuándo, motivo, valores antes y después. Se ve en la Bitácora (insignia
  «Corregido», con el detalle) y en AGL (lista de correcciones, Excel).

## No metas
- No editar en sitio filas del libro (`fert_movimientos`): siempre anular + nuevo.
- No corregir en AgroNoti lo ya purgado; no corregir en AGL lo que aún está en Supabase (AGL dice «corrígelo en la app»)
  → una sola verdad por registro.

## Contrato AgroNoti → AGL
- SQL nueva **170**: tabla `fert_correcciones` (id, tipo, estacion_id, documento_original, documento_nuevo, motivo,
  antes jsonb, despues jsonb, corregido_por, corregido_en, es_prueba); función `fn_fert_corregir(p_tipo, p_documento,
  p_datos jsonb, p_motivo)` security definer que valida `corregir`, reutiliza la lógica de anular y de registrar
  existente, y devuelve el id nuevo. Idempotente por UUID del cliente.
- La exportación a AGL agrega la clave `correcciones`; AGL la baja con huella sha256 como el resto y la purga sigue igual.
- AGL ya trata anulados + nuevo como hoy; con `correcciones` muestra el enlace original → corregido.

## Corrección silenciosa del administrador (cambio del usuario, 2026-11-30)
- Si corrige el **administrador** (`public.fn_es_admin()`, nunca nombres de rol) la corrección es **silenciosa**: sin
  insignia «Corregido», el original anulado y su anulación NO se ven en Bitácora, historiales ni kardex de la app (como si
  siempre hubiera sido el corregido; el saldo no cambia porque original + anulación suman cero), sin antes → después y
  sin contar en los «anulados» visibles.
- Si corrige cualquier otra persona con `corregir`: queda la huella visible (insignia, original anulado con «Reemplazado
  por una corrección de …», detalle antes → después).
- Siempre se guarda la fila en `fert_correcciones` con `silenciosa boolean`. Es un rastro técnico: ninguna pantalla de
  AgroNoti la pinta (la RLS solo deja ver las silenciosas al administrador). Se exporta a AGL con ese campo para que
  AGL la oculte por omisión.
- El teléfono recibe en `fn_fert_estado_campo` la clave `correcciones: {ocultos: [ids], visibles: [...]}`; el cliente
  filtra con `ocultarCorregidos` (`src/lib/fertirriego/corregir.ts`).

## Construido (sql/170)
- Tipos: aplicación (también histórica), recepción (incluye envases y «solo envases»), conteo (con envases) y horas
  (bitácora de riego: la fila se reemplaza; se puede cambiar día y turno y borrar datos). Relevo y traslado NO: son un
  acuerdo entre dos personas con código/autorización y ya tienen su propio camino (anular diferencia, cancelar/rechazar).
- La anulación del original lleva la fecha del original (así un conteo corregido recalcula bien su saldo del sistema).
- Guardado solo en línea (`fn_fert_corregir`); sin señal: «Necesitas señal para corregir».
- AGL confirma con `fn_fert_correcciones_confirmar([{id, huella}])`; lo confirmado hace >30 días cuyo original ya no
  está se purga.

## Lo que decide quien construye
Forma exacta de `antes/despues` (solo campos cambiados está bien), dónde va el botón en cada vista, cómo guarda AGL su
capa (`data/fertirriego_campo/correcciones/` u otra carpeta ya existente, un archivo por mes), y la pantalla de lista.
