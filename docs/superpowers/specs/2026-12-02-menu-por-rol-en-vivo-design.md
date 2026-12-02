# Menú por rol: entrega en vivo y diseñador nuevo (2026-12-02)

Estado: aprobado por el usuario en la conversación (enfoque B, dos entregas, empezar por la entrega en vivo).

## Intención
El usuario (administrador) rediseña el menú por rol y los permisos, y **la persona afectada no lo ve**: se le ocultan
botones, o vuelve al menú por defecto. Además el diseñador actual es lento, feo y confuso; prefiere el de AGL.
Quiere que cualquier cambio llegue **al momento** y que armar un menú sea rápido.

## Metas
- Un cambio en menú, permisos o roles de una persona se refleja en su teléfono/PC en segundos, sin recargar ni reentrar.
- El menú nunca cae al «de siempre» por una falla momentánea de red.
- Diseñador nuevo estilo AGL: árbol arrastrable, paleta con búsqueda, multi-selección, vista previa.

## No metas / anti-metas
- **Los permisos son la única fuente de verdad. El menú nunca da acceso.** Una entrada solo se ve si la persona puede
  abrirla. Nada de botones sin permiso en el teléfono del usuario.
- No usar Realtime en esta etapa (el cupo de 8 tablas está ocupado a propósito); queda como mejora opcional (C).
- No cambiar el modelo de permisos ni el de roles.

## Por qué hoy no se ve (causas halladas)
1. El menú y los permisos se calculan en el servidor al cargar el *layout* y se pasan por props a `AppShell`. El layout
   no se vuelve a pedir en la navegación suave: nada avisa al cliente.
2. `getMenusRol` y `getPantallasMenu` tienen caché en memoria de 60 s por instancia de Vercel (`src/lib/auth.ts`).
3. Si `fn_mi_menu` falla, `getMenusRol` devuelve `[]` en silencio ⇒ menú de siempre.
4. Pantalla en el menú sin permiso ⇒ la entrada se oculta sin explicación (para el administrador, que no lo sabe).

## Enfoques considerados
- A. Solo arreglar la entrega: no resuelve el diseñador.
- **B. Diseñador nuevo + entrega en vivo con contador de versión (elegido).**
- C. Igual que B con Realtime: cambio en 1–2 s pero gasta cupo de Realtime y los permisos viven en varias tablas.

## Entrega 1: entrega en vivo
**Base (sql/175):** tabla `seguridad.version_acceso(clave text primary key, version bigint not null default 0)`.
Claves: `global`, `rol:<id>`, `perfil:<uuid>`. Triggers (`after insert/update/delete`, por sentencia o fila, sin recursión)
suben la versión de la clave afectada:
- `seguridad.menu_rol` y `public.navegacion_rol` → `rol:<rol_id>`
- `public.permisos` → `rol:<rol_id>`
- `seguridad.perfiles_roles` → `perfil:<perfil_id>` y `rol:<rol_id>`
- `public.perfiles` (cambio de `rol_id`, `activo`, `todas_las_zonas`) → `perfil:<id>`
- `public.pantallas` (`en_menu`, `ruta`, `nombre`, `icono`, `acciones`) y `public.roles` → `global` / `rol:<id>`

`fn_mi_version_acceso()` (security definer, solo `authenticated`): **huella de 52 bits** de las claves y versiones de
`global`, de cada rol de la persona y de su `perfil:<uid>` (`hashtextextended(string_agg(clave||'='||version …) ) & (2^52-1)`).
Se compara por **diferencia**, no por orden. Por qué huella y no suma ni máximo: con suma, quitar un rol cuya clave valía 1
dejaba el total igual; con máximo, un cambio confirmado fuera de orden (número de secuencia menor que otro ya visto) no se
notaba nunca. Los triggers solo suben la versión si algo cambió de verdad. Idempotente; UPDATE/DELETE con WHERE.

**Cliente:** `useVersionAcceso` en `AppShell`. El layout entrega la versión con la que se armó el menú. Se revisa
(1) en cada cambio de ruta, (2) al volver a la pestaña/app (`visibilitychange`), (3) cada 30 s mientras está visible.
Si difiere ⇒ `router.refresh()`, **nunca a ciegas**: sin red, con la app oculta, o con la persona escribiendo más de ~50 s,
el refresco se DIFIERE (`pendiente`) y se aplica en el próximo cambio de pantalla o al volver a la app, después de un
sondeo del servidor de 5 s (`navigator.onLine` miente con señal débil y, si el refresco falla, Next 16 recarga la página
entera y se pierde lo escrito). Un `null` pasajero de la versión no apaga el refresco.
Lo pendiente también se aplica cuando el campo pierde el foco. **Riesgo residual conocido:** si falla SOLO la petición del refresco (el sondeo a Supabase sí contesta) Next recarga la página entera; la solución de Next es la bandera experimental `experimental.useOffline` (afecta a toda la app) o refrescar el menú desde el cliente sin pasar por el servidor de Next: decisión del usuario. Con freno: sin solapar llamadas, backoff si falla, tope de reintentos, nada en segundo
plano oculto (reglas de bucles/velocidad del proyecto).

**Servidor:** quitar las cachés de 60 s de menú y pantallas (la versión las vuelve innecesarias). `getMenusRol`
distingue «sin diseño» de «falló»: ante falla devuelve un indicador de error; `AppShell` conserva el **último menú
bueno** (estado y `localStorage` por persona, con try/catch) y reintenta en unos segundos. Nunca cae al de siempre por
una falla.

**Aviso al usuario:** al cambiar el menú en vivo, un aviso breve «Tu menú se actualizó» (no bloquea).

## Entrega 2: diseñador nuevo
Izquierda, pantallas con búsqueda y selección múltiple; derecha, árbol del rol que se arrastra (SortableJS como AGL,
con ↑↓ y teclado como respaldo; sirve en teléfono); vista previa en formato teléfono; marca «Sin acceso» (solo para el
administrador, atenuada) con botón «Dar acceso» que lleva a Permisos; copiar de otro rol; en la ficha de Usuarios la línea
«Así ve su menú» con el resultado de juntar los roles de la persona. Mismos componentes del proyecto (guía UI/UX).

## Reglas que se mantienen
Menú por rol; varios roles = unión de menús (principal primero) y unión de permisos; zonas/estaciones no cambian qué
botones se ven. Selectores con búsqueda y única/múltiple, verbos estándar, textos cortos, claro/oscuro, 412 px.

## Para el constructor
Detalles de implementación a su criterio: nombres, estructura de triggers, ubicación del hook, texto del aviso.
Pruebas: unitarias de la regla (`menu_por_rol.test.mjs` se mantiene), SQL en réplica (órdenes de re-corrida y que cada
trigger sube la versión correcta), QA con clics de dos sesiones (admin cambia, usuario ve en segundos) solo por Opus.
