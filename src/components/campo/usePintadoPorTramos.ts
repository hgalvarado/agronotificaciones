'use client'

import { useCallback, useEffect, useState, type RefCallback } from 'react'

/**
 * Cuántos bloques se pintan de una lista larga. Crece solo al acercarse al final (`centinela`) o con `mas`.
 * `clave` describe lo que se está viendo (filtros, estación…): al cambiar vuelve al primer tramo. Una sincronización no la
 * cambia, así que la persona no pierde su lugar. `minimo` sube el tope (enlace directo a un registro lejano).
 */
export function usePintadoPorTramos(clave: string, tramo: number, minimo: number): { tope: number; mas: () => void; centinela: RefCallback<HTMLElement> } {
  const [guardado, setGuardado] = useState({ clave, n: tramo })
  const actual = guardado.clave === clave ? guardado.n : tramo
  const tope = Math.max(actual, minimo)
  // Se guarda durante el render: el enlace se limpia de la URL al atenderse y lo ya pintado no debe desaparecer
  if (guardado.clave !== clave || guardado.n !== tope) setGuardado({ clave, n: tope })

  const mas = useCallback(() => setGuardado((g) => ({ clave: g.clave, n: g.n + tramo })), [tramo])
  const [nodo, setNodo] = useState<HTMLElement | null>(null)
  // Se vuelve a observar tras cada tramo: si el final sigue a la vista (monitor alto), pide el siguiente
  useEffect(() => {
    if (!nodo || typeof IntersectionObserver === 'undefined') return
    const o = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) {
          o.disconnect()
          mas()
        }
      },
      { rootMargin: '800px' }
    )
    o.observe(nodo)
    return () => o.disconnect()
    // bucle-ok: cada vuelta pinta un tramo más y se detiene sola cuando ya no queda nada (el centinela desaparece)
  }, [nodo, tope, mas])
  return { tope, mas, centinela: setNodo }
}
