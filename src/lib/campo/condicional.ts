/**
 * 239 · Estado condicional: el teléfono NO vuelve a bajar lo que no cambió (egress de Supabase).
 *
 * Antes cada apertura de pantalla, cada vuelta a la app y cada aviso bajaban el estado COMPLETO (0.4–2.5 MB). Ahora se manda la
 * huella (md5) del último estado guardado a `fn_estado_si_cambio`: si coincide, la base responde `{sin_cambios}` (≈ 100 bytes) y el
 * teléfono se queda con lo que tiene; si no, baja el estado más su nueva huella.
 *
 * REGLA (no se discute): se manda huella SOLO si hay un estado guardado y nada local lo dejó viejo (nada enviado en esta vuelta,
 * nada aceptado por borrar de la cola, ningún pedido de refrescar lo viejo). Ante la duda, se baja completo.
 *
 * Puro y sin red propia: la llamada la hace quien lo usa (se prueba con `node --test pruebas/unit/campo_condicional.test.mjs`).
 */

export type CualEstado = 'fert' | 'liviano' | 'bodega' | 'motores' | 'inyeccion'

export type SinCambios = { sin_cambios: true; huella: string }

/** Lo mínimo que se necesita del almacén del teléfono. */
export type AlmacenHuella = {
  leerPreferencia<T>(clave: string): Promise<T | null>
  guardarPreferencia<T>(clave: string, valor: T): Promise<void>
}

/** Lo mínimo que se necesita del cliente de Supabase. */
export type ClienteRpc = {
  rpc(nombre: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>
}

export function claveHuella(cual: CualEstado, arg?: string | null): string {
  return `huella:${cual}${arg ? `:${arg}` : ''}`
}

export function esSinCambios(d: unknown): d is SinCambios {
  return typeof d === 'object' && d !== null && (d as { sin_cambios?: unknown }).sin_cambios === true
}

/** La base aún sin la 239: se usa la función de siempre. */
export function faltaFuncionCondicional(e: { code?: string; message?: string } | null): boolean {
  if (!e) return false
  return e.code === 'PGRST202' || e.code === '42883' || /fn_estado_si_cambio/i.test(e.message ?? '')
}

/** Quita la huella del contenido (y desenvuelve las listas que la base envuelve en `datos`). */
export function separarHuella<T>(d: unknown): { datos: T; huella: string | null } {
  if (typeof d !== 'object' || d === null || Array.isArray(d)) return { datos: d as T, huella: null }
  const o = d as Record<string, unknown>
  const huella = typeof o.huella === 'string' ? o.huella : null
  if ('datos' in o && Object.keys(o).length === 2 && huella) return { datos: o.datos as T, huella }
  const { huella: _h, ...resto } = o
  void _h
  return { datos: resto as T, huella }
}

export type ResultadoCondicional<T> =
  | { tipo: 'sin_cambios'; huella: string }
  | { tipo: 'datos'; datos: T; huella: string | null; guardarHuella: () => Promise<void> }
  | { tipo: 'error'; error: { code?: string; message?: string } }

/**
 * Pide un estado a la base. `usarHuella` = el que llama ya comprobó que hay un estado guardado y que nada local lo dejó viejo.
 * `original` = la llamada de siempre (se usa si la base aún no tiene la 239).
 * Quien recibe `datos` debe guardar el estado y DESPUÉS llamar `guardarHuella()` (así la huella nunca se adelanta a lo guardado).
 */
export async function pedirCondicional<T>(
  supabase: ClienteRpc,
  almacen: AlmacenHuella | null | undefined,
  cual: CualEstado,
  opciones: { arg?: string | null; usarHuella: boolean; original: () => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> }
): Promise<ResultadoCondicional<T>> {
  const clave = claveHuella(cual, opciones.arg)
  let huellaGuardada: string | null = null
  if (opciones.usarHuella && almacen) {
    try {
      huellaGuardada = (await almacen.leerPreferencia<string>(clave)) ?? null
    } catch {
      huellaGuardada = null
    }
  }
  const { data, error } = await supabase.rpc('fn_estado_si_cambio', { p_cual: cual, p_huella: huellaGuardada, p_arg: opciones.arg ?? null })
  if (error) {
    if (faltaFuncionCondicional(error)) {
      const r = await opciones.original()
      if (r.error) return { tipo: 'error', error: r.error }
      return { tipo: 'datos', datos: r.data as T, huella: null, guardarHuella: async () => undefined }
    }
    return { tipo: 'error', error }
  }
  if (esSinCambios(data)) return { tipo: 'sin_cambios', huella: data.huella }
  const { datos, huella } = separarHuella<T>(data)
  return {
    tipo: 'datos',
    datos,
    huella,
    guardarHuella: async () => {
      if (!almacen || !huella) return
      try {
        await almacen.guardarPreferencia(clave, huella)
      } catch {
        /* sin espacio: la próxima vez se baja completo (nunca queda una huella sin su estado) */
      }
    },
  }
}
