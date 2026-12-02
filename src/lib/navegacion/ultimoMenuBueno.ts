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

// La clave lleva versión: si la forma del menú cambia (Entrega 2), lo guardado con la forma vieja se ignora
const clave = (usuarioId: string) => `menu-ok:v1:${usuarioId}`

/** Respaldo en memoria de esta pestaña: sirve aunque `localStorage` no deje escribir (modo privado, cuota). */
const enMemoria = new Map<string, MenuDeRol[]>()

/** Lo último que llegó bien para esta persona (navegador; si no, memoria de la pestaña); `null` si no hay. */
export function leerMenuGuardado(usuarioId: string): MenuDeRol[] | null {
  try {
    const crudo = globalThis.localStorage?.getItem(clave(usuarioId))
    if (crudo) {
      const valor: unknown = JSON.parse(crudo)
      if (Array.isArray(valor)) return valor as MenuDeRol[]
    }
  } catch {
    // sin lectura posible: se usa la memoria
  }
  return enMemoria.get(usuarioId) ?? null
}

export function guardarMenu(usuarioId: string, menus: MenuDeRol[]): void {
  enMemoria.set(usuarioId, menus)
  try {
    globalThis.localStorage?.setItem(clave(usuarioId), JSON.stringify(menus))
  } catch {
    // modo privado o sin cuota: el menú sigue funcionando, solo no se recuerda
  }
}
