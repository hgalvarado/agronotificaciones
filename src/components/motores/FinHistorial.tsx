'use client'

/**
 * 231 · Final del Historial de Motores: el historial baja por partes (los últimos 21 días siempre; lo anterior, a pedido).
 * Al llegar al final de la lista se pide UN tramo anterior (con un freno: la siguiente vez solo si la persona vuelve a
 * desplazarse), y siempre hay un botón para pedirlo con el teclado o el dedo. Nunca se repite solo tras un error.
 */

import { useEffect, useRef, useState, type RefCallback } from 'react'
import { Boton } from '@/components/ui/Primitivos'

export type HistorialPorPartes = {
  /** Pide tramos anteriores (hasta la fecha, o UN tramo si no se dice). */
  cargar: (fecha?: string) => Promise<void>
  cargando: boolean
  error: string | null
}

/**
 * Devuelve la referencia del «centinela» que se pone justo después de la lista. Cuando entra en pantalla (la persona llegó al
 * final) y está «armado», pide el siguiente tramo; se vuelve a armar solo cuando la persona se desplaza otra vez.
 */
export function useCargaAlFinal(activo: boolean, cargando: boolean, error: string | null, pedir: () => void): RefCallback<HTMLElement> {
  const armado = useRef(true)
  const pedirRef = useRef(pedir)
  useEffect(() => {
    pedirRef.current = pedir
  })
  useEffect(() => {
    const rearmar = () => {
      armado.current = true
    }
    window.addEventListener('scroll', rearmar, { passive: true })
    window.addEventListener('touchmove', rearmar, { passive: true })
    return () => {
      window.removeEventListener('scroll', rearmar)
      window.removeEventListener('touchmove', rearmar)
    }
  }, [])
  const [nodo, setNodo] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!nodo || !activo || cargando || error || typeof IntersectionObserver === 'undefined') return
    const o = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting) && armado.current) {
          armado.current = false
          pedirRef.current()
        }
      },
      { rootMargin: '200px' }
    )
    o.observe(nodo)
    return () => o.disconnect()
  }, [nodo, activo, cargando, error])
  return setNodo
}

export function FinHistorial({
  cubiertoDesde,
  hayMas,
  cargando,
  error,
  onCargar,
  centinela,
}: {
  cubiertoDesde: string | null
  hayMas: boolean
  cargando: boolean
  error: string | null
  onCargar: () => void
  centinela: RefCallback<HTMLElement>
}) {
  return (
    <div className="flex flex-col items-center gap-1 py-2" data-fin-historial data-hay-mas={hayMas ? 'si' : 'no'}>
      {cargando && (
        <p role="status" className="text-sm font-semibold text-slate-600" data-cargando-anteriores>
          Cargando lo anterior…
        </p>
      )}
      {!cargando && error && (
        <p role="alert" className="text-sm text-red-700" data-error-anteriores>
          {error}
        </p>
      )}
      {!cargando && hayMas && (
        <Boton variante="fantasma" className="min-h-11" onClick={onCargar} data-cargar-anteriores>
          {error ? 'Reintentar' : 'Cargar 30 días anteriores'}
        </Boton>
      )}
      {!cargando && !hayMas && <p className="text-sm text-slate-500">No hay nada más anterior.</p>}
      {cubiertoDesde && !cargando && <p className="text-xs text-slate-500">Mostrando desde el {cubiertoDesde}.</p>}
      <div ref={centinela} aria-hidden className="h-px w-full" data-centinela-historial />
    </div>
  )
}
