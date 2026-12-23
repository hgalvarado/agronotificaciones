'use client'

/**
 * «Corregir» un registro que la base no aceptó: se abre su formulario tal como la persona lo llenó (la copia va en la
 * operación, solo en el teléfono), arregla lo que falló y al guardar el rechazado sale de la lista (sql/253 `reemplaza`).
 */

import { createContext, useContext, useEffect, useRef } from 'react'
import type { Operacion } from './tipos'

export type Modulo = 'fertirriego' | 'inyeccion' | 'motores'

const CON_FORMULARIO: Record<string, Modulo> = {
  recepcion: 'fertirriego',
  aplicacion: 'fertirriego',
  aplicacion_historica: 'fertirriego',
  conteo: 'fertirriego',
  devolucion_bodega: 'fertirriego',
  aplicacion_lote: 'inyeccion',
  motor_registro_diario: 'motores',
}

export const moduloDe = (tipo: string): Modulo | null => CON_FORMULARIO[tipo] ?? null

/** Solo si hay qué mostrar: nunca se abre un formulario vacío para «corregir». */
export const sePuedeCorregir = (o: Operacion) => Boolean(o.formulario) && moduloDe(o.tipo) !== null

export type Reenvio = { op: Operacion; listo: () => Promise<void> }

const Contexto = createContext<Reenvio | null>(null)
export const ProveedorReenvio = Contexto.Provider
export const useReenvio = () => useContext(Contexto)

/** Llegada desde otra pantalla (`?corregir=id`): abre ese registro una sola vez, cuando la cola ya cargó. */
export function useCorregirPedido(cola: Operacion[], listo: boolean, abrir: (o: Operacion) => void) {
  const hecho = useRef(false)
  useEffect(() => {
    if (hecho.current || !listo) return
    const url = new URL(window.location.href)
    const id = url.searchParams.get('corregir')
    if (!id) return
    const o = cola.find((x) => x.id === id)
    if (!o) return
    hecho.current = true
    url.searchParams.delete('corregir')
    window.history.replaceState(window.history.state, '', url)
    abrir(o)
  })
}
