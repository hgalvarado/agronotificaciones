import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import type { Perfil, Rol } from '@/lib/types'
import { leerAlcance, leerCondicion } from '@/lib/permisos/abac'
import { REGLA_ABIERTA, type Reglas } from '@/lib/permisos/clientABAC'
import { SIN_MIGRACION } from '@/lib/permisos/puede'
import type { MenuDeRol } from '@/lib/navegacion/menuRol'

// Nada de esto se cachea entre peticiones: un cambio del menú o de los permisos debe verse enseguida (migración 175:
// `getVersionAcceso` avisa al navegador cuándo volver a pedirlo).

// `cache()` de React deduplica dentro de UN MISMO request: aunque el
// layout, la página y un componente anidado llamen a getPerfilActual(),
// se ejecuta una sola vez. Antes se hacían hasta 4 viajes a Supabase por
// pantalla (getUser + perfil + rol, repetidos en layout y página).
export const getUsuarioActual = cache(async (): Promise<{ id: string } | null> => {
  const supabase = await createClient()
  // Va en un try porque una sesión caducada hace que `getUser` LANCE, no
  // que devuelva error, y una excepción aquí tumba la pantalla entera con
  // un 500 en vez de mandar a entrar de nuevo. De limpiar la cookie y
  // redirigir se encarga el middleware, que corre antes; esto sólo evita
  // que el camino intermedio reviente.
  try {
    // `getClaims` verifica la firma del JWT en local (sin viaje a /auth/v1/user cuando el proyecto usa llaves
    // asimétricas; si no, cae a getUser por dentro: igual de seguro). El proxy (updateSession) ya validó la
    // sesión con `getUser` en esta misma petición, así que aquí solo se lee la identidad. Antes: 2 viajes por
    // navegación (proxy + layout); ahora 1. Solo hace falta el id (lo único que usan los 14 llamadores).
    const { data } = await supabase.auth.getClaims()
    const id = data?.claims?.sub
    return id ? { id } : null
  } catch {
    return null
  }
})

// Una sola consulta con JOIN embebido en vez de dos secuenciales.
export const getPerfilActual = cache(async (): Promise<{
  perfil: Perfil | null
  rol: Rol | null
  /** true = la consulta FALLÓ (red, tiempo, base ocupada): no significa que la cuenta no tenga perfil. */
  error?: boolean
}> => {
  const user = await getUsuarioActual()
  if (!user) return { perfil: null, rol: null }

  const supabase = await createClient()
  const consultar = () =>
    supabase
      .from('perfiles')
      // La relación se nombra (perfiles.rol_id): si algún día hay otro camino entre perfiles y roles,
      // un `roles(*)` a secas se vuelve ambiguo, la consulta falla y nadie puede entrar.
      .select('*, roles!perfiles_rol_id_fkey(*)')
      .eq('id', user.id)
      .maybeSingle()

  // Antes se ignoraba el error: una falla momentánea (red, base ocupada) se leía como «sin perfil» y salía
  // «Cuenta pendiente de activación» a quien SÍ tiene perfil. Ahora se reintenta una vez y, si sigue fallando,
  // se avisa como falla temporal (no como cuenta sin perfil).
  let { data, error } = await consultar()
  if (error) {
    await new Promise((r) => setTimeout(r, 400))
    ;({ data, error } = await consultar())
  }
  if (error) return { perfil: null, rol: null, error: true }

  if (!data) return { perfil: null, rol: null }

  const { roles, ...perfil } = data as Perfil & { roles: Rol | Rol[] | null }
  const rol = Array.isArray(roles) ? (roles[0] ?? null) : roles

  return { perfil: perfil as Perfil, rol }
})

/**
 * Permisos efectivos del usuario, como un conjunto de claves
 * `"pantalla:accion"` (por ejemplo `"costos:ver"`).
 *
 * Sale de `fn_mis_permisos()`, que ya resuelve el caso del Administrador
 * devolviéndole todas las combinaciones. Va con `cache()` como los otros:
 * el layout lo pide para dibujar el menú y cada página lo vuelve a pedir
 * para esconder botones, y así se consulta una sola vez por request.
 */
export const getReglas = cache(async (): Promise<Reglas> => {
  const user = await getUsuarioActual()
  if (!user) return new Map()

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('fn_mis_permisos')

  // Si la migración 12 todavía no se ha corrido, la función no existe. En
  // vez de dejar la app sin menú, se cae al comportamiento anterior: el
  // rol manda. Así actualizar el código y correr el SQL pueden ir en
  // momentos distintos sin que nadie se quede sin poder trabajar.
  if (error) return new Map([[SIN_MIGRACION, REGLA_ABIERTA]])

  const filas =
    (data as
      | { recurso: string; accion: string; alcance?: string; condicion?: string }[]
      | null) ?? []

  const reglas: Reglas = new Map()
  for (const f of filas) {
    reglas.set(`${f.recurso}:${f.accion}`, {
      // Antes de la 53 la fila no traía los otros dos ejes: existir era
      // permitir, sin recorte. Ése es el valor que se asume.
      alcance: leerAlcance(f.alcance),
      condicion: leerCondicion(f.condicion),
    })
  }
  return reglas
})

/**
 * Las claves `"pantalla:accion"` concedidas.
 *
 * Se deriva de `getReglas()` —no es otro viaje a Supabase, las dos van
 * con el `cache()` de React— para que los cien sitios que preguntan
 * `puede(...)` sigan funcionando igual mientras las pantallas que
 * necesitan los tres ejes van pasando a `canExecuteAction`.
 */
export const getPermisos = cache(async (): Promise<Set<string>> => {
  return new Set((await getReglas()).keys())
})

/**
 * Las zonas que el Administrador le asignó a esta persona.
 *
 * Hace falta en el navegador para dos cosas: decidir si una fila cae en
 * su zona, y recortar los selectores de Lote y Zona cuando el alcance de
 * «crear» es zonal. Vacío quiere decir «sin zonas asignadas», que en la
 * base equivale a verlo todo.
 */
export const getMisZonas = cache(async (): Promise<string[]> => {
  const user = await getUsuarioActual()
  if (!user) return []

  const supabase = await createClient()

  // Migración 92: «Todas las zonas» es una casilla del perfil. Con ella encendida, sus zonas son todas
  // (así los selectores ofrecen todo y el recorte zonal no recorta). Sin la 92, la columna no existe.
  const { data: perfil } = await supabase
    .from('perfiles')
    .select('todas_las_zonas')
    .eq('id', user.id)
    .maybeSingle()
  if ((perfil as { todas_las_zonas?: boolean } | null)?.todas_las_zonas) {
    const { data: todas } = await supabase.from('zonas').select('id')
    return ((todas as { id: string }[] | null) ?? []).map((z) => z.id)
  }

  const { data, error } = await supabase
    .from('perfiles_zonas')
    .select('zona_id')
    .eq('perfil_id', user.id)

  if (error) return []
  return ((data as { zona_id: string }[] | null) ?? []).map((z) => z.zona_id)
})

/**
 * Qué accesos quiere el Administrador en la barra del teléfono para el
 * rol de este usuario, ya en orden.
 *
 * Devuelve una lista vacía cuando no hay nada configurado O cuando la
 * migración 39 todavía no se ha corrido: en los dos casos la barra vuelve
 * al orden del código, que es exactamente lo que había antes. Una
 * preferencia de presentación nunca puede dejar a nadie sin menú.
 */
export const getNavegacion = cache(async (): Promise<string[]> => {
  const user = await getUsuarioActual()
  if (!user) return []

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('fn_mi_navegacion')
  if (error) return []

  const filas = (data as { pantalla: string }[] | null) ?? []
  return filas.map((f) => f.pantalla)
})

/** Una pantalla que la base pone en el menú (migración 93: `pantallas.en_menu`). */
export type PantallaMenu = {
  codigo: string
  nombre: string
  ruta: string
  icono: string | null
  modulo: string | null
}

/**
 * Las pantallas NUEVAS que salen solas en el menú (Fertirriego, combustible, parámetros…). El menú de siempre
 * sigue escrito en AppShell; esto solo agrega. Sin la 93 la columna no existe y devuelve vacío.
 */
export const getPantallasMenu = cache(async (): Promise<PantallaMenu[]> => {
  const user = await getUsuarioActual()
  if (!user) return []
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('pantallas')
    .select('codigo, nombre, ruta, icono, modulo')
    .eq('en_menu', true)
    .not('ruta', 'is', null)
    .order('orden')
  if (error) return []
  return (data as PantallaMenu[] | null) ?? []
})

/**
 * Los roles de la persona y el menú que el administrador diseñó para cada uno (migración 103), principal primero.
 * `error: true` quiere decir «la consulta falló» (no «no hay menús diseñados»): el navegador conserva entonces el
 * último menú bueno (lib/navegacion/ultimoMenuBueno) en vez de caer al menú de siempre. Sin la 103 también sale
 * `error: true`; sin menú guardado, el menú es el de siempre.
 */
export const getMenusRol = cache(async (): Promise<{ filas: MenuDeRol[]; error: boolean }> => {
  const user = await getUsuarioActual()
  if (!user) return { filas: [], error: false }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('fn_mi_menu')
  if (error) return { filas: [], error: true }
  return { filas: (data as MenuDeRol[] | null) ?? [], error: false }
})

/**
 * La versión de lo que ve esta persona (migración 175: sube cuando cambia su menú, sus permisos, sus roles o las
 * pantallas). El layout la lee ANTES que el menú y los permisos: si algo cambia entre medio, el navegador lo nota en
 * su próxima revisión en vez de perderlo. `null` = la función no está instalada o falló: el refresco en vivo queda
 * apagado y el menú funciona igual.
 */
export const getVersionAcceso = cache(async (): Promise<number | null> => {
  const user = await getUsuarioActual()
  if (!user) return null
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('fn_mi_version_acceso')
  if (error || data === null || data === undefined) return null
  const n = Number(data)
  return Number.isFinite(n) ? n : null
})

export { canExecuteAction, zonasParaCrear, filtrarPorZona } from '@/lib/permisos/clientABAC'
export type { Regla, Reglas } from '@/lib/permisos/clientABAC'

// `puede` vive en `lib/permisos/puede` —sin ninguna importación— porque
// también la usan componentes de cliente, y este archivo abre el cliente
// de Supabase del servidor. Se reexporta para no cambiar los cien sitios
// que la importan de aquí.
export { puede } from '@/lib/permisos/puede'
