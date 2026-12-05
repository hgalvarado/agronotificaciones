'use client'

import { useState } from 'react'
import { crearAccionUnica, type AccionUnica } from './accionUnica'

/**
 * Hook de `crearAccionUnica`: `const { ocupado, ejecutar } = useAccionUnica()`; en el botón `disabled={ocupado}` y
 * `onClick={() => void ejecutar(async () => { ... })}`. Los clics extra mientras está en vuelo no hacen nada.
 */
export function useAccionUnica(): { ocupado: boolean; ejecutar: AccionUnica['ejecutar'] } {
  const [ocupado, setOcupado] = useState(false)
  const [accion] = useState(() => crearAccionUnica(setOcupado))
  return { ocupado, ejecutar: accion.ejecutar }
}
