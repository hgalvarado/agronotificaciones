/**
 * «Último menú bueno» (probado en pruebas/unit/ultimo_menu_bueno.test.mjs).
 *
 * Si la consulta del menú falla un instante, el servidor entrega una lista vacía: sin esto la persona veía el
 * menú «de siempre» y creía que le habían quitado el suyo. Aquí se distingue «sin menús diseñados» (lista vacía
 * sin falla) de «falló» y, ante una falla, se conserva el último menú que sí llegó (guardado por persona en el
 * navegador). Una preferencia de presentación nunca puede dejar a nadie sin menú.
 */

import type { MenuDeRol } from './menuRol'

export type EleccionMenu = {
  menus: MenuDeRol[]
  origen: 'servidor' | 'guardado' | 'siempre'
  /** ¿Conviene volver a pedirlo en unos segundos? */
  reintentar: boolean
}

export function elegirMenu(servidor: MenuDeRol[], fallo: boolean, guardado: MenuDeRol[] | null): EleccionMenu {
  if (!fallo) return { menus: servidor, origen: 'servidor', reintentar: false }
  if (guardado) return { menus: guardado, origen: 'guardado', reintentar: true }
  return { menus: [], origen: 'siempre', reintentar: true }
}

const clave = (usuarioId: string) => `menu-ok:${usuarioId}`

/** Lo último que llegó bien para esta persona; `null` si no hay, no se puede leer o no es una lista. */
export function leerMenuGuardado(usuarioId: string): MenuDeRol[] | null {
  try {
    const crudo = globalThis.localStorage?.getItem(clave(usuarioId))
    if (!crudo) return null
    const valor: unknown = JSON.parse(crudo)
    return Array.isArray(valor) ? (valor as MenuDeRol[]) : null
  } catch {
    return null
  }
}

export function guardarMenu(usuarioId: string, menus: MenuDeRol[]): void {
  try {
    globalThis.localStorage?.setItem(clave(usuarioId), JSON.stringify(menus))
  } catch {
    // modo privado o sin cuota: el menú sigue funcionando, solo no se recuerda
  }
}
