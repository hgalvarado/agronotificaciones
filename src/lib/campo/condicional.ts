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

import { aplicarParcial, deltaValido, esParcial, separarControl, type Delta, type MapaSecciones } from './deltaSecciones.ts'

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

/** 263: la base está armando demasiados resúmenes a la vez y pide esperar (no es un error del teléfono). */
export const CODIGO_OCUPADO = 'PT429'
export function estaOcupado(e: { code?: string } | null | undefined): boolean {
  return e?.code === CODIGO_OCUPADO
}
/** Esperas (ms) entre intentos cuando está ocupado; se les suma hasta otro tanto al azar para repartir los teléfonos. */
const ESPERAS_OCUPADO = [2000, 4000, 7000]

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

/** Dónde se guarda la copia cruda + su mapa de secciones (249). */
export function claveDelta(cual: CualEstado, arg?: string | null): string {
  return `delta:${cual}${arg ? `:${arg}` : ''}`
}

type RespuestaRpc = { data: unknown; error: { code?: string; message?: string } | null }

/**
 * Pide un estado a la base. `usarHuella` = el que llama ya comprobó que hay un estado guardado y que nada local lo dejó viejo.
 * `original` = la llamada de siempre (se usa si la base aún no tiene la 239).
 * Quien recibe `datos` debe guardar el estado y DESPUÉS llamar `guardarHuella()` (así la huella nunca se adelanta a lo guardado).
 *
 * 249 · además de la huella completa se manda el MAPA de secciones de la copia cruda guardada: si algo cambió, la base responde
 * solo las secciones (y los días de las listas) que cambiaron y aquí se arma el estado completo; `datos` es siempre el estado
 * completo, igual que antes. El mapa no depende de `usarHuella`: describe la copia cruda, no lo que hay en pantalla.
 */
export async function pedirCondicional<T>(
  supabase: ClienteRpc,
  almacen: AlmacenHuella | null | undefined,
  cual: CualEstado,
  opciones: { arg?: string | null; usarHuella: boolean; original: () => PromiseLike<RespuestaRpc>; esperar?: (ms: number) => Promise<void> }
): Promise<ResultadoCondicional<T>> {
  const clave = claveHuella(cual, opciones.arg)
  const claveD = claveDelta(cual, opciones.arg)
  let huellaGuardada: string | null = null
  if (opciones.usarHuella && almacen) {
    try {
      huellaGuardada = (await almacen.leerPreferencia<string>(clave)) ?? null
    } catch {
      huellaGuardada = null
    }
  }
  // la bodega es una lista chica: sin secciones
  const porSecciones = cual !== 'bodega'
  let previo: Delta | null = null
  if (porSecciones && almacen) {
    try {
      const d = await almacen.leerPreferencia<Delta>(claveD)
      previo = deltaValido(d) ? d : null
    } catch {
      previo = null
    }
  }

  const esperar = opciones.esperar ?? ((ms: number) => new Promise<void>((listo) => setTimeout(listo, ms)))
  const llamar = async (huella: string | null, secciones: MapaSecciones | null): Promise<RespuestaRpc> => {
    const args: Record<string, unknown> = { p_cual: cual, p_huella: huella, p_arg: opciones.arg ?? null }
    if (secciones) args.p_secciones = secciones
    let r = await supabase.rpc('fn_estado_si_cambio', args)
    for (const base of ESPERAS_OCUPADO) {
      if (!estaOcupado(r.error)) break
      await esperar(base + Math.random() * base)
      r = await supabase.rpc('fn_estado_si_cambio', args)
    }
    // La base aún sin la 249: se pide como en la 239 (con huella, sin mapa)
    if (r.error && secciones && faltaFuncionCondicional(r.error)) {
      r = await supabase.rpc('fn_estado_si_cambio', { p_cual: cual, p_huella: huella, p_arg: opciones.arg ?? null })
    }
    return r
  }

  let { data, error } = await llamar(huellaGuardada, porSecciones ? (previo ? previo.mapa : {}) : null)
  if (!error && previo && esParcial(data)) {
    const armado = aplicarParcial(previo, data)
    if (!armado) {
      // lo guardado no cuadra con lo que cambió: se pide completo (sin huella, con mapa vacío) y se vuelve a empezar
      previo = null
      ;({ data, error } = await llamar(null, {}))
    } else {
      const nuevo = armado
      const huella = data.huella
      if (almacen) {
        try {
          await almacen.guardarPreferencia(claveD, nuevo)
        } catch {
          /* sin espacio: la próxima vez se pide completo */
        }
      }
      return {
        tipo: 'datos',
        datos: nuevo.crudo as T,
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
  }
  if (error) {
    if (faltaFuncionCondicional(error)) {
      const r = await opciones.original()
      if (r.error) return { tipo: 'error', error: r.error }
      return { tipo: 'datos', datos: r.data as T, huella: null, guardarHuella: async () => undefined }
    }
    return { tipo: 'error', error }
  }
  if (esSinCambios(data)) return { tipo: 'sin_cambios', huella: data.huella }

  // Estado completo (primera vez, base sin 249 o teléfono sin copia): si trae el mapa, se guarda la copia cruda con él
  if (porSecciones && typeof data === 'object' && data !== null && !Array.isArray(data) && 'secciones' in (data as object)) {
    const { crudo, huella, secciones, campos } = separarControl(data)
    if (secciones && campos && almacen) {
      try {
        await almacen.guardarPreferencia(claveD, { mapa: secciones, campos, crudo } satisfies Delta)
      } catch {
        /* sin espacio: la próxima vez se pide completo */
      }
    }
    return {
      tipo: 'datos',
      datos: crudo as T,
      huella,
      guardarHuella: async () => {
        if (!almacen || !huella) return
        try {
          await almacen.guardarPreferencia(clave, huella)
        } catch {
          /* sin espacio */
        }
      },
    }
  }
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
