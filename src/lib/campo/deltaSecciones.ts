/**
 * 249 · Estado por secciones: el teléfono baja SOLO lo que cambió (egress de Supabase).
 *
 * La base (fn_estado_si_cambio con p_secciones) compara el mapa de huellas que el teléfono guardó contra el estado de hoy y responde
 * solo las secciones que cambiaron; las listas grandes (movimientos, aplicaciones, plan…) van partidas en DÍAS y solo se reenvían
 * los días que cambiaron. Aquí se arma el estado COMPLETO con lo guardado + eso, para que quien lo use reciba lo mismo de siempre.
 *
 * Lo guardado (`Delta`) es la copia CRUDA de lo que respondió la base (nunca lo que se ve en pantalla: tramos, turnos completos y
 * ediciones optimistas no la tocan) y su mapa: siempre son un par consistente, por eso mandarlo nunca puede dejar un estado viejo.
 * Ante cualquier inconsistencia `aplicarParcial` devuelve null y quien llama pide el estado completo.
 *
 * Puro (sin red ni almacén): se prueba con `node --test pruebas/unit/campo_delta_secciones.test.mjs`.
 */

/** Huella de una sección plana (texto) o de una lista partida en días ({ día: huella }). */
export type MapaSecciones = Record<string, string | Record<string, string>>

export type Delta = {
  /** Huellas por sección tal como las calculó la base para `crudo`. */
  mapa: MapaSecciones
  /** Listas que van partidas en días y el campo de fecha que las parte (lo manda la base). */
  campos: Record<string, string>
  /** Lo que respondió la base, sin huella ni mapa. */
  crudo: Record<string, unknown>
}

export type ListaParcial = {
  /** Tramos seguidos de un mismo día, en el orden original de las filas: [día, cuántas]. */
  orden: [string, number][]
  /** Las filas de cada día que CAMBIÓ (completas, en su orden). */
  datos: Record<string, unknown[]>
  mapa: Record<string, string>
  /** Cuántas filas tiene la lista en total (para comprobar). */
  n: number
}

export type Parcial = {
  parcial: true
  huella: string
  servidor_en?: unknown
  claves: string[]
  campos: Record<string, string>
  planas: Record<string, unknown>
  mapas: Record<string, string>
  listas: Record<string, ListaParcial>
}

export function esParcial(d: unknown): d is Parcial {
  return typeof d === 'object' && d !== null && (d as { parcial?: unknown }).parcial === true
}

/** El día (primeros 10 caracteres) de una fila según el campo que parte su lista. Igual que la base: left(coalesce(campo, ''), 10). */
export function diaDe(fila: unknown, campo: string): string {
  const v = typeof fila === 'object' && fila !== null ? (fila as Record<string, unknown>)[campo] : undefined
  return v === null || v === undefined ? '' : String(v).slice(0, 10)
}

/** ¿Lo guardado tiene la forma esperada? (un registro dañado o de otra versión no se usa) */
export function deltaValido(d: unknown): d is Delta {
  if (typeof d !== 'object' || d === null) return false
  const x = d as Partial<Delta>
  const objeto = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v)
  return objeto(x.mapa) && objeto(x.campos) && objeto(x.crudo) && Object.keys(x.mapa as object).length > 0
}

/** Separa del estado que llega completo (primera vez) lo que es de control: huella, mapa y campos. */
export function separarControl(d: unknown): { crudo: Record<string, unknown>; huella: string | null; secciones: MapaSecciones | null; campos: Record<string, string> | null } {
  const o = (typeof d === 'object' && d !== null ? d : {}) as Record<string, unknown>
  const { huella, secciones, campos, ...crudo } = o
  return {
    crudo,
    huella: typeof huella === 'string' ? huella : null,
    secciones: typeof secciones === 'object' && secciones !== null ? (secciones as MapaSecciones) : null,
    campos: typeof campos === 'object' && campos !== null ? (campos as Record<string, string>) : null,
  }
}

/**
 * Arma el estado nuevo con lo guardado + lo que cambió. Devuelve null si algo no cuadra (falta una sección guardada, un día que
 * debía estar, el conteo de filas no coincide…): quien llama pide entonces el estado completo.
 */
export function aplicarParcial(previo: Delta, p: Parcial): Delta | null {
  const crudo: Record<string, unknown> = {}
  const mapa: MapaSecciones = {}
  for (const k of p.claves) {
    const lista = p.listas[k]
    if (lista) {
      const campo = p.campos[k]
      if (!campo) return null
      // las filas que ya se tenían, repartidas por día (para sacar de ahí los días que no cambiaron)
      const guardada = previo.crudo[k]
      const colas: Record<string, unknown[]> = {}
      if (Array.isArray(guardada)) for (const fila of guardada) (colas[diaDe(fila, campo)] ??= []).push(fila)
      const cursores: Record<string, number> = {}
      const arma: unknown[] = []
      for (const [dia, n] of lista.orden) {
        const fuente = dia in lista.datos ? lista.datos[dia] : colas[dia]
        if (!Array.isArray(fuente)) return null
        const desde = cursores[dia] ?? 0
        if (desde + n > fuente.length) return null
        for (let i = 0; i < n; i++) arma.push(fuente[desde + i])
        cursores[dia] = desde + n
      }
      if (arma.length !== lista.n) return null
      crudo[k] = arma
      mapa[k] = lista.mapa
    } else if (k in p.planas) {
      if (typeof p.mapas[k] !== 'string') return null
      crudo[k] = p.planas[k]
      mapa[k] = p.mapas[k]
    } else {
      // sin cambios: tiene que estar en lo guardado, con su huella
      if (!(k in previo.crudo) || previo.mapa[k] === undefined) return null
      crudo[k] = previo.crudo[k]
      mapa[k] = previo.mapa[k]
    }
  }
  if (p.servidor_en !== undefined) crudo.servidor_en = p.servidor_en
  return { mapa, campos: p.campos, crudo }
}
