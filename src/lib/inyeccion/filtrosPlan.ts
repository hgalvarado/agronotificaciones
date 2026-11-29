/**
 * Filtros rápidos del Plan de Inyección en el teléfono (pedido 2026-11-29): variedad, tipo de plan (categoría), ciclo y
 * DDT, con botones. Vacío = todos. Cuentas puras.
 */

import type { FilaPlanInyeccion } from './aplicarLote'

export type FiltroPlan = { variedades: string[]; categorias: string[]; ciclos: string[]; ddts: number[] }
export const SIN_FILTRO_PLAN: FiltroPlan = { variedades: [], categorias: [], ciclos: [], ddts: [] }
export const SIN_CICLO = 'Sin ciclo'
export const SIN_VARIEDAD_FILTRO = 'Sin variedad'

/** «Valentina / Palo Verde» → ['Valentina', 'Palo Verde']; vacío → ['Sin variedad']. */
export function variedadesDe(f: Pick<FilaPlanInyeccion, 'variedad'>): string[] {
  const xs = (f.variedad ?? '').split('/').map((x) => x.trim()).filter(Boolean)
  return xs.length ? xs : [SIN_VARIEDAD_FILTRO]
}

const cicloDe = (f: Pick<FilaPlanInyeccion, 'ciclo'>) => (f.ciclo && f.ciclo.trim() ? f.ciclo.trim() : SIN_CICLO)
const ordenar = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))

/** Opciones de cada filtro (solo las que existen en el plan), con cuántas líneas tiene cada una. */
export function opcionesFiltroPlan(plan: FilaPlanInyeccion[]): {
  variedades: string[]
  categorias: string[]
  ciclos: string[]
  ddts: number[]
} {
  return {
    variedades: ordenar(plan.flatMap(variedadesDe)),
    categorias: ordenar(plan.map((p) => p.categoria_clave)),
    ciclos: ordenar(plan.map(cicloDe)),
    ddts: [...new Set(plan.map((p) => p.ddt).filter((d): d is number => d !== null && d !== undefined))].sort((a, b) => a - b),
  }
}

/** Las líneas que pasan los filtros (cada filtro vacío = no filtra). */
export function aplicarFiltroPlan(plan: FilaPlanInyeccion[], f: FiltroPlan): FilaPlanInyeccion[] {
  return plan.filter(
    (p) =>
      (f.categorias.length === 0 || f.categorias.includes(p.categoria_clave)) &&
      (f.ciclos.length === 0 || f.ciclos.includes(cicloDe(p))) &&
      (f.ddts.length === 0 || (p.ddt !== null && f.ddts.includes(p.ddt))) &&
      (f.variedades.length === 0 || variedadesDe(p).some((v) => f.variedades.includes(v)))
  )
}

/** Cuántos filtros están puestos. */
export const filtrosPuestos = (f: FiltroPlan) => [f.variedades, f.categorias, f.ciclos, f.ddts].filter((x) => x.length > 0).length

type CategoriaNombre = { clave: string; departamento: string | null; categoria: string | null; etiqueta: string | null }

/**
 * Nombre corto del tipo de plan. Si dos categorías se llaman igual («Inyeccion» de Ferti-Riego y de Fito-Proteccion),
 * se agrega el departamento para no confundir.
 */
export function etiquetaCategoria(categorias: CategoriaNombre[], clave: string): string {
  const nombre = (c: CategoriaNombre) => (c.etiqueta ?? c.categoria ?? c.clave).trim()
  const c = categorias.find((x) => x.clave === clave)
  if (!c) return clave
  const repetida = categorias.some((x) => x.clave !== clave && nombre(x).toLowerCase() === nombre(c).toLowerCase())
  return repetida && c.departamento ? `${nombre(c)} · ${c.departamento}` : nombre(c)
}

/** Marca o desmarca un valor (selección múltiple). */
export function alternar<T>(xs: T[], x: T): T[] {
  return xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]
}
