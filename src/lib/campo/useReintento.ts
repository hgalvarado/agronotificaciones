'use client'

import { useEffect, useMemo, useRef } from 'react'

/** 263 · Base llena: cuánto esperar antes del intento n (1, 2, 3…), repartido al azar para que no insistan todos a la vez. */
export function esperaOcupado(n: number): number {
  return Math.min(3000 * 1.7 ** (n - 1), 30_000) * (1 + Math.random())
}

/** UN temporizador de reintento por pantalla; se cancela al salir de ella. */
export function useReintento() {
  const reloj = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(reloj.current), [])
  return useMemo(
    () => ({
      programar(ms: number, hacer: () => void) {
        window.clearTimeout(reloj.current)
        // con la pantalla oculta no se pide nada, pero el intento NO se pierde: se vuelve a mirar en 10 s
        const probar = () => {
          if (document.visibilityState === 'visible') hacer()
          else reloj.current = window.setTimeout(probar, 10_000)
        }
        reloj.current = window.setTimeout(probar, ms)
      },
      cancelar() {
        window.clearTimeout(reloj.current)
      },
    }),
    []
  )
}
