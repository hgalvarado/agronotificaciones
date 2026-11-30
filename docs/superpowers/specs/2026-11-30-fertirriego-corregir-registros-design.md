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

## Lo que decide quien construye
Forma exacta de `antes/despues` (solo campos cambiados está bien), dónde va el botón en cada vista, cómo guarda AGL su
capa (`data/fertirriego_campo/correcciones/` u otra carpeta ya existente, un archivo por mes), y la pantalla de lista.
