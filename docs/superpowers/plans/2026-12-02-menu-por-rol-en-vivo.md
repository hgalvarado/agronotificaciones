# Menú por rol en vivo (Entrega 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un cambio de menú, permisos o roles de una persona llegue a su pantalla en segundos sin recargar, y que el menú nunca caiga al «de siempre» por una falla de red.

**Architecture:** Un contador de versión en la base (`seguridad.version_acceso`) sube por triggers cuando cambia algo que afecta lo que ve una persona; `fn_mi_version_acceso()` devuelve la suma para esa persona. El `AppShell` compara esa versión (en cada ruta, al volver a la app y cada 30 s visible) con la del layout y llama `router.refresh()` si difiere. `getMenusRol` deja de cachear y distingue «sin diseño» de «falló»; el cliente conserva el último menú bueno.

**Tech Stack:** Next.js 16 (App Router), Supabase (Postgres + `rpc`), `node --test` para unitarias, `psql` sobre la réplica `pg_qa` para SQL.

**Spec:** `docs/superpowers/specs/2026-12-02-menu-por-rol-en-vivo-design.md` (Entrega 1). La Entrega 2 (diseñador nuevo) tendrá su propio plan.

## Global Constraints

- Los permisos son la única fuente de verdad; el menú nunca da acceso ni se muestra un botón sin permiso.
- SQL idempotente; todo `UPDATE`/`DELETE` con `WHERE`; migración número **175**. Claude la corre solo en **desarrollo** (`SUPABASE_DB_URL_DESARROLLO`, ref `ifzwqdstpoyoidsflvuo`), dos veces; producción solo con «pasa a producción» y después de que Vercel publique el código.
- Tablas de seguridad en el esquema `seguridad`, tocadas solo por funciones/triggers (lección de la 92).
- Toda consulta de red con freno (reglas de bucles: `docs/reglas-velocidad.md`): sin solapar, backoff, tope, nada con la pestaña oculta o sin red.
- No usar Realtime. No cambiar el modelo de permisos ni de roles.
- Textos en español, cortos. Fechas UTC-6 (no aplica a esta entrega salvo `cambiado_en` = `now()`).
- No ejecutar `npm run build` en la carpeta del usuario. Las pruebas con clics (Task 5) las ejecuta solo Opus, tope 25 min.
- Commits en `desarrollo`; nunca push a `main`.

## Review Focus

- La migración 175 aún no corrió en producción cuando se publica el código: `getVersionAcceso()` devuelve `null`, el hook queda apagado y el menú funciona igual (Task 4).
- La consulta periódica falla (sin red, 500): backoff, sin ráfagas y sin refrescar (Task 2).
- Pestaña oculta o sin conexión: no consulta (Task 2).
- `fn_mi_menu` falla con un último menú bueno guardado: se conserva ese menú; sin menú guardado: menú de siempre y reintento limitado (Task 3).
- El cambio llega mientras la persona escribe en un formulario: el refresco espera a que termine (Task 4).

---

## File Structure

- Create `sql/175_version_acceso.sql` — tabla, función de subida, triggers, `fn_mi_version_acceso`.
- Create `pruebas/sql/175_version_acceso.sql` — prueba en réplica.
- Create `src/lib/navegacion/vigilanteVersion.ts` — lógica pura de cuándo consultar y cómo comparar.
- Create `src/lib/navegacion/ultimoMenuBueno.ts` — lógica pura para elegir menú ante una falla + acceso a `localStorage`.
- Create `src/lib/navegacion/useVersionAcceso.ts` — hook que une lo anterior con `rpc` y `router.refresh()`.
- Create `pruebas/unit/vigilante_version.test.mjs`, `pruebas/unit/ultimo_menu_bueno.test.mjs`.
- Modify `src/lib/auth.ts` (quitar cachés de menú/pantallas; `getMenusRol` devuelve `{ filas, error }`; agregar `getVersionAcceso`).
- Modify `src/app/(app)/layout.tsx`, `src/app/(app)/page.tsx`, `src/components/ui/AppShell.tsx`.

---

### Task 1: Migración 175 y su prueba

**Files:**
- Create: `sql/175_version_acceso.sql`
- Test: `pruebas/sql/175_version_acceso.sql`

**Interfaces:**
- Produces: `seguridad.version_acceso(clave text primary key, version bigint not null default 0, cambiado_en timestamptz not null default now())` (RLS activada, sin acceso directo para `public`/`anon`/`authenticated`); `seguridad.version_acceso_seq` (secuencia global); `seguridad.subir_version(p_clave text) returns void` (asigna `version = nextval('seguridad.version_acceso_seq')`, así cada subida supera a todas las anteriores); `public.fn_mi_version_acceso() returns bigint` (una **huella** de 52 bits de las claves y versiones de `global`, `perfil:<uid>` y los `rol:<id>` de la persona —no suma ni máximo: ver revisión final—; security definer, `search_path = public, pg_temp`, `grant execute` solo a `authenticated`; sin sesión devuelve `null`).

- [ ] **Step 1: Escribir la prueba** `pruebas/sql/175_version_acceso.sql` con el mismo arnés que `pruebas/sql/103_menu_por_rol.sql` (`auth.uid()` por `request.jwt.claim.sub`, `pg_temp.como`, `pg_temp.ok`, personas de prueba con ids `00000000-0000-0000-0000-000000017501..03`, roles `T175_A` y `T175_B`). Aserciones, cada una comparando `fn_mi_version_acceso()` antes y después como persona 1 (rol A) y persona 3 (roles A y B):
  - insertar un permiso de A en `public.permisos` ⇒ cambia la versión de la persona 1 y de la 3, no la de una persona solo con rol B.
  - `seguridad.menu_rol` upsert para A (vía `fn_guardar_menu_rol` como administrador de prueba) ⇒ cambia para 1 y 3.
  - `public.navegacion_rol` insert para A ⇒ cambia para 1.
  - quitar a la persona 3 el rol B en `seguridad.perfiles_roles` ⇒ cambia para 3 aunque la clave `rol:B` hubiera subido solo una vez (caso que una **suma** de versiones no detecta: escribirla primero y verla fallar contra la suma) y no para 1.
  - `update public.perfiles set activo = false where id = <persona 1>` ⇒ cambia para 1; `update ... set nombre = nombre where id = <persona 1>` (sin tocar rol_id/activo/todas_las_zonas) ⇒ **no** cambia.
  - `update public.pantallas set icono = icono where codigo = 'tickets'` con un cambio real de `icono` ⇒ cambia para todas (clave `global`).
  - sin sesión (`pg_temp.como(null)`) ⇒ `fn_mi_version_acceso()` es `null`.
  - `pg_temp.falla('select * from seguridad.version_acceso', ...)` como `authenticated` (si el rol existe en la réplica) ⇒ error de permiso.
  - re-ejecutar el archivo `sql/175` no cambia ninguna versión (idempotente) y no duplica triggers (`select count(*) from pg_trigger where tgname like 'trg_version_acceso%'` es igual antes y después).
- [ ] **Step 2: Verificar que falla** — Run: `psql -v ON_ERROR_STOP=1 -q -f pruebas/sql/175_version_acceso.sql` sobre la réplica `pg_qa` (puerto 5499, arrancarla con `pg_ctl -o "-p 5499 -c fsync=off"` si está apagada). Expected: `FALLA`/error «function fn_mi_version_acceso does not exist».
- [ ] **Step 3: Implementar `sql/175_version_acceso.sql`**. Un trigger genérico `seguridad.trg_version_acceso()` (`security definer`, `search_path = seguridad, public, pg_temp`) que lee de `TG_ARGV[0]` el prefijo (`rol`, `perfil` o `global`) y de `TG_ARGV[1]` el nombre de columna, toma el valor de `coalesce(to_jsonb(NEW), to_jsonb(OLD)) ->> columna` y llama `seguridad.subir_version(prefijo || ':' || valor)` (para `global` la clave es `'global'`). `subir_version` hace `insert ... values (clave, nextval('seguridad.version_acceso_seq')) on conflict (clave) do update set version = excluded.version, cambiado_en = now() where version_acceso.clave = excluded.clave` (el `where` es a propósito: Supabase rechaza UPDATE sin WHERE). Triggers `after insert or update or delete ... for each row` (con `drop trigger if exists` antes de cada `create trigger`, nombres `trg_version_acceso_<tabla>`): `seguridad.menu_rol`→(`rol`,`rol_id`); `public.navegacion_rol`→(`rol`,`rol_id`); `public.permisos`→(`rol`,`rol_id`); `public.roles`→(`rol`,`id`); `seguridad.perfiles_roles`→(`perfil`,`perfil_id`) y un segundo trigger (`rol`,`rol_id`); `public.perfiles`→(`perfil`,`id`) solo `after update of rol_id, activo, todas_las_zonas` y `after delete`; `public.pantallas`→(`global`,—) en cualquier cambio. `fn_mi_version_acceso()`: `select coalesce(hashtextextended(string_agg(clave||'='||version, ',' order by clave),0) & ((1::bigint<<52)-1),0) from seguridad.version_acceso where clave = 'global' or clave = 'perfil:'||auth.uid() or clave in (select 'rol:'||rol_id from seguridad.perfiles_roles where perfil_id = auth.uid())`, devolviendo `null` si `auth.uid()` es null. Tabla con `enable row level security` y `revoke all` a `public`, `anon`, `authenticated` (con el mismo bloque `do $$ ... if exists (select 1 from pg_roles ...)` de la 103).
- [ ] **Step 4: Correr la migración dos veces y la prueba** — Run: `psql ... -f sql/175_version_acceso.sql` (×2) y luego `psql ... -f pruebas/sql/175_version_acceso.sql`. Expected: todas las líneas `ok`, sin `FALLA`.
- [ ] **Step 5: Probar órdenes de re-corrida** sobre la réplica: correr `sql/175` y después re-correr `sql/103` y `sql/92` (si recrean funciones o tablas tocadas) y confirmar que los triggers siguen y la prueba sigue en `ok`. Si alguna migración recrea una tabla con `drop`, anotar en `proyecto-seguimiento.md` «si se re-corre X → re-correr 175».
- [ ] **Step 6: Commit** — `git add sql/175_version_acceso.sql pruebas/sql/175_version_acceso.sql && git commit -m "feat(sql): 175 versión de acceso para refrescar el menú en vivo"`.

---

### Task 2: Vigilante de versión (lógica pura)

**Files:**
- Create: `src/lib/navegacion/vigilanteVersion.ts`
- Test: `pruebas/unit/vigilante_version.test.mjs`

**Interfaces:**
- Produces:
  ```ts
  export type Motivo = 'ruta' | 'foco' | 'reloj'
  export type Consulta = { ahora: number; visible: boolean; enLinea: boolean; motivo: Motivo }
  export type Veredicto = 'igual' | 'cambio' | 'fallo'
  export function crearVigilanteVersion(
    inicial: number | null,
    opciones?: { periodoMs?: number; minimoMs?: number; topeEsperaMs?: number },
  ): {
    debeConsultar(c: Consulta): boolean
    resultado(valor: number | null, ahora: number): Veredicto
    sincronizar(version: number | null): void
    conocida(): number | null
  }
  ```
  Valores por omisión: `periodoMs = 30_000` (solo para `reloj`), `minimoMs = 5_000` (entre consultas de cualquier motivo), `topeEsperaMs = 300_000`.

- [ ] **Step 1: Escribir las pruebas** en `pruebas/unit/vigilante_version.test.mjs` (mismo estilo de `pruebas/unit/frenos.test.mjs`: `await import(pathToFileURL(resolve('src/lib/navegacion/vigilanteVersion.ts')).href)`). Casos, con sus aserciones:
  - `inicial = null` ⇒ `debeConsultar` es `false` para los tres motivos (función no instalada: apagado).
  - `visible: false` o `enLinea: false` ⇒ `false`.
  - motivo `reloj`: `false` a los 29 999 ms de la última consulta y `true` a los 30 000.
  - motivo `ruta` y `foco`: `true` si pasaron ≥ 5 000 ms desde la última; `false` si menos (anti-ráfaga al navegar rápido).
  - `resultado(7, t)` con conocida 7 ⇒ `'igual'`; con valor 8 ⇒ `'cambio'` y `conocida()` pasa a 8 (no repite el cambio).
  - `resultado(null, t)` ⇒ `'fallo'`; tras fallos la espera crece: tras 1 fallo `debeConsultar` es `false` a los 9 999 ms y `true` a los 10 000 (`minimoMs × 2^fallos`), tras 10 fallos nunca supera `topeEsperaMs`; un resultado válido reinicia los fallos.
  - `sincronizar(12)` pone `conocida()` en 12; `sincronizar(null)` apaga (vuelve `debeConsultar` falso).
  - dos `debeConsultar` seguidos que devuelven `true` sin `resultado` entre medio: el segundo es `false` (no solapa; la primera marca «en curso» hasta `resultado`).
- [ ] **Step 2: Verificar que falla** — Run: `node --test pruebas/unit/vigilante_version.test.mjs`. Expected: FAIL (módulo no existe).
- [ ] **Step 3: Implementar `crearVigilanteVersion`** en `src/lib/navegacion/vigilanteVersion.ts`, puro (sin React ni red), con estado interno `ultima`, `enCurso`, `fallos`, `conocida`. Marca `enCurso` al devolver `true` y lo libera en `resultado`.
- [ ] **Step 4: Verificar que pasa** — Run: `node --test pruebas/unit/vigilante_version.test.mjs`. Expected: todas PASS.
- [ ] **Step 5: Commit** — `git add src/lib/navegacion/vigilanteVersion.ts pruebas/unit/vigilante_version.test.mjs && git commit -m "feat(menu): vigilante de versión de acceso (lógica pura)"`.

---

### Task 3: Último menú bueno y `getMenusRol` sin caché

**Files:**
- Create: `src/lib/navegacion/ultimoMenuBueno.ts`
- Test: `pruebas/unit/ultimo_menu_bueno.test.mjs`
- Modify: `src/lib/auth.ts:12-13` (quitar `cachePantallas` y `cacheMenus` y su `import { crearCacheTtl }`), `src/lib/auth.ts:196-232` (`getPantallasMenu` y `getMenusRol`)
- Modify: `src/app/(app)/page.tsx:29-37`, `src/app/(app)/layout.tsx`

**Interfaces:**
- Produces:
  ```ts
  // ultimoMenuBueno.ts
  export type EleccionMenu = { menus: MenuDeRol[]; origen: 'servidor' | 'guardado' | 'siempre'; reintentar: boolean }
  export function elegirMenu(servidor: MenuDeRol[], fallo: boolean, guardado: MenuDeRol[] | null): EleccionMenu
  export function leerMenuGuardado(usuarioId: string): MenuDeRol[] | null   // localStorage 'menu-ok:<id>', try/catch, valida que sea arreglo
  export function guardarMenu(usuarioId: string, menus: MenuDeRol[]): void  // try/catch
  // auth.ts
  export const getMenusRol: () => Promise<{ filas: MenuDeRol[]; error: boolean }>
  ```
  `elegirMenu`: sin fallo ⇒ `{menus: servidor, origen:'servidor', reintentar:false}`; con fallo y `guardado` no nulo ⇒ `{menus: guardado, origen:'guardado', reintentar:true}`; con fallo y sin guardado ⇒ `{menus: [], origen:'siempre', reintentar:true}`.

- [ ] **Step 1: Escribir las pruebas** en `pruebas/unit/ultimo_menu_bueno.test.mjs`: los tres casos de `elegirMenu` (las aserciones de arriba), y que `leerMenuGuardado`/`guardarMenu` no lanzan cuando `globalThis.localStorage` no existe o lanza en `getItem`/`setItem` (devuelve `null` / no hace nada), y que `leerMenuGuardado` devuelve `null` si el JSON guardado no es un arreglo.
- [ ] **Step 2: Verificar que falla** — Run: `node --test pruebas/unit/ultimo_menu_bueno.test.mjs`. Expected: FAIL (módulo no existe).
- [ ] **Step 3: Implementar `ultimoMenuBueno.ts`** (puro salvo el acceso a `localStorage`, siempre dentro de `try/catch`).
- [ ] **Step 4: Verificar que pasa** — Run: `node --test pruebas/unit/ultimo_menu_bueno.test.mjs`. Expected: PASS.
- [ ] **Step 5: Cambiar `getMenusRol`** en `src/lib/auth.ts` para que no use caché y devuelva `{ filas, error }` (`error: true` si el `rpc('fn_mi_menu')` devuelve error; `filas: []` en ese caso). Quitar la caché de `getPantallasMenu` (consulta directa). Dejar `crearCacheTtl` exportado en `frenos.ts` (tiene sus pruebas).
- [ ] **Step 6: Adaptar los llamadores** — `src/app/(app)/page.tsx`: usar `(await getMenusRol()).filas` (si falla, el inicio cae a la portada de siempre; es solo la ruta inicial). `src/app/(app)/layout.tsx`: pasar a `AppShell` `menusRol={menu.filas}` y `menusRolFallo={menu.error}`.
- [ ] **Step 7: Comprobar** — Run: `npx tsc --noEmit` y `node --test pruebas/unit/menu_por_rol.test.mjs pruebas/unit/frenos.test.mjs pruebas/unit/ultimo_menu_bueno.test.mjs`. Expected: sin errores de tipos; todas PASS.
- [ ] **Step 8: Commit** — `git add src/lib/navegacion/ultimoMenuBueno.ts pruebas/unit/ultimo_menu_bueno.test.mjs src/lib/auth.ts "src/app/(app)/page.tsx" "src/app/(app)/layout.tsx" && git commit -m "fix(menu): sin caché de 60 s y sin caer al menú de siempre por una falla"`.

---

### Task 4: Versión en el layout, hook y refresco en el `AppShell`

**Files:**
- Modify: `src/lib/auth.ts` (agregar `getVersionAcceso`)
- Create: `src/lib/navegacion/useVersionAcceso.ts`
- Modify: `src/app/(app)/layout.tsx`, `src/components/ui/AppShell.tsx`

**Interfaces:**
- Consumes: `crearVigilanteVersion` (Task 2); `elegirMenu`, `leerMenuGuardado`, `guardarMenu` (Task 3); `escribiendo()` de `src/lib/datos/useAvisosCambios.ts`; `useAvisoFlotante`/`AvisoFlotante` de `src/components/ui/AvisoFlotante.tsx`.
- Produces:
  ```ts
  // auth.ts
  export const getVersionAcceso: () => Promise<number | null>   // rpc('fn_mi_version_acceso'); null si falla o no existe
  // useVersionAcceso.ts
  export function useVersionAcceso(inicial: number | null): { cambioReciente: number }  // n creciente: cuántas veces se refrescó por cambio
  ```
  Props nuevas de `AppShell`: `versionAcceso?: number | null` (por omisión `null`) y `menusRolFallo?: boolean` (por omisión `false`).

- [ ] **Step 1: `getVersionAcceso`** en `auth.ts`: llama `supabase.rpc('fn_mi_version_acceso')`; devuelve el número, o `null` ante cualquier error (función ausente incluida). No loguea el error.
- [ ] **Step 2: Layout** — en `layout.tsx`, esperar `getVersionAcceso()` **antes** de lanzar el `Promise.all` del resto (así un cambio entre medio provoca un refresco posterior en vez de perderse) y pasar `versionAcceso` a `AppShell`.
- [ ] **Step 3: Implementar `useVersionAcceso(inicial)`** en `src/lib/navegacion/useVersionAcceso.ts`: crea el vigilante con `useRef`; llama a `sincronizar(inicial)` cuando cambia la prop (tras un refresco el layout trae la versión nueva); consulta con `supabase.rpc('fn_mi_version_acceso')` (cliente de `@/lib/supabase/client`) en tres disparadores: cambio de `usePathname()` (motivo `ruta`), evento `visibilitychange` a visible y `online` (motivo `foco`), y un `setInterval` de 5 s que pregunta con motivo `reloj` (el vigilante limita a 30 s). Cada llamada pasa por `debeConsultar` con `document.visibilityState === 'visible'` y `navigator.onLine`. Con veredicto `'cambio'`: si `escribiendo()` es `true`, reintenta cada 2 500 ms (máximo 20 intentos); si no, `router.refresh()` y aumenta `cambioReciente`. Limpia listeners e intervalos al desmontar.
- [ ] **Step 4: `AppShell`** — recibir `versionAcceso` y `menusRolFallo`; llamar `useVersionAcceso(versionAcceso ?? null)`; calcular el menú con `elegirMenu(menusRol, menusRolFallo, guardado)` donde `guardado` se lee con `leerMenuGuardado(usuarioId)` en un `useEffect`/estado inicial seguro para hidratación; si `origen === 'servidor'` y `menusRol.length > 0`, `guardarMenu(usuarioId, menusRol)`; si `reintentar`, programar hasta 3 `router.refresh()` espaciados 5 s (se cancelan al llegar un menú sin fallo). Usar `menus` elegidos en `construirMenu(...)`. Mostrar con `useAvisoFlotante` el texto **«Tu menú se actualizó»** (tono `info`) cuando `cambioReciente` aumenta, y montar `<AvisoFlotante aviso={aviso} />`.
- [ ] **Step 5: Comprobar** — Run: `npx tsc --noEmit`; `node scripts/revisar-ui.mjs --archivo src/components/ui/AppShell.tsx`; `node scripts/revisar-bucles.mjs` si aplica a los archivos nuevos; `node --test pruebas/unit/*.test.mjs`. Expected: sin errores de tipos ni hallazgos nuevos; todas PASS.
- [ ] **Step 6: Commit** — `git add src/lib/auth.ts src/lib/navegacion/useVersionAcceso.ts "src/app/(app)/layout.tsx" src/components/ui/AppShell.tsx && git commit -m "feat(menu): el menú y los permisos se actualizan en vivo (versión de acceso)"`.

---

### Task 5: Desarrollo, QA de Opus y seguimiento

**Files:**
- Modify: `proyecto-seguimiento.md` (ambas copias: este repo y `C:\HENRYALVARADO2022\AGLGestion_App\proyecto-seguimiento.md`), `MEMORIA_CLAUDE.md` (próximo SQL libre: 176)

- [ ] **Step 1: Correr `sql/175` en DESARROLLO dos veces** con `SUPABASE_DB_URL_DESARROLLO` (verificar que el ref es `ifzwqdstpoyoidsflvuo`; `PGCLIENTENCODING=UTF8`, `-v ON_ERROR_STOP=1 -q -f`). Expected: sin errores; `select count(*) from pg_trigger where tgname like 'trg_version_acceso%'` da el mismo número tras la segunda corrida.
- [ ] **Step 2: QA con clics (solo Opus, tope 25 min)** en copia aislada del repo contra desarrollo, con dos sesiones (una administradora, una de un rol de prueba) a 412 px, claro y oscuro. Verificar y reportar PASA/FALLA/SIN PROBAR: (a) el administrador agrega una pantalla al menú del rol y la persona la ve en ≤ 40 s sin recargar, con el aviso «Tu menú se actualizó»; (b) quita un permiso al rol y el botón desaparece en ≤ 40 s; (c) le cambia el rol principal a la persona y el menú cambia; (d) con la red cortada (sin conexión) el menú se mantiene y no hay errores en consola; (e) mientras la persona escribe en un campo no se pierde lo escrito al llegar el cambio; (f) pestaña oculta: no hay llamadas a `fn_mi_version_acceso` (revisar la red); (g) en `/fertirriego` (el `public/sw.js` guarda esa pantalla) el refresco trae el menú nuevo desde la red y no una copia del service worker; (h) sin la 175 (probar contra una base sin ella o simulando el error) el menú funciona y no hay llamadas repetidas. El usuario QA se crea y se borra al terminar (receta §5 de `MEMORIA_CLAUDE.md`).
- [ ] **Step 3: Corregir lo que falle** (Sonnet corrige con el error exacto; Opus no corrige código).
- [ ] **Step 4: Actualizar el seguimiento** (§0, la tabla de SQL «corridas hasta la 175 en desarrollo; próximo libre 176» y una línea en §3) y la memoria, en ambas copias, y commit.
- [ ] **Step 5: Avisar al usuario** que la Entrega 1 está lista en desarrollo y que para producción hace falta su «pasa a producción» (orden: código → esperar Vercel → `sql/175` en producción ×2). El código ya es seguro sin la migración (Task 4: `null` ⇒ apagado).

---

## Self-review

- **Cobertura del spec (Entrega 1):** contador y triggers (Task 1), hook con tres disparadores y freno (Tasks 2 y 4), quitar cachés y no caer al menú de siempre (Task 3), aviso «Tu menú se actualizó» (Task 4), pruebas SQL/unitarias/QA (Tasks 1–5), orden de despliegue (Task 5 / Global Constraints). Sin huecos.
- **Consistencia de tipos:** `crearVigilanteVersion`/`Consulta`/`Veredicto` (Task 2) se usan igual en Task 4; `elegirMenu`/`leerMenuGuardado`/`guardarMenu` (Task 3) igual en Task 4; `getMenusRol` devuelve `{ filas, error }` y se adapta en `layout.tsx` y `page.tsx`.
- **Proporción:** el plan describe firmas, valores y pruebas; los cuerpos los escribe quien implementa.
