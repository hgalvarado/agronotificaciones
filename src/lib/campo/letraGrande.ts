'use client'

import { useCallback, useEffect, useState } from 'react'

/**
 * Tamaño de letra de los módulos de Campo (botón «Aa»), preferencia por teléfono, en TRES pasos que se recorren con cada toque:
 *   pequeño (el estándar) → normal → grande → pequeño.
 * Mientras la pantalla está abierta pone clases en <html> (agranda lo medido en rem y sube el contraste de textos, casillas y foco):
 *   · normal  = `ver-mejor` + `ver-normal` (letra intermedia, mismo contraste);
 *   · grande  = `ver-mejor` (el «Ver mejor» de siempre; quien ya lo tenía activado sigue en grande).
 * La plataforma entera ya no cambia con el «Tamaño de pantalla» de Android (layout.tsx): este botón es la forma de agrandar.
 */
const CLAVE = 'campo:ver-mejor'

export type NivelLetra = 'pequeno' | 'normal' | 'grande'
const SIGUIENTE: Record<NivelLetra, NivelLetra> = { pequeno: 'normal', normal: 'grande', grande: 'pequeno' }
const GUARDADO: Record<NivelLetra, string> = { pequeno: '0', normal: 'n', grande: '1' }   // '1' era el «Ver mejor» anterior = grande
export const ROTULO_LETRA: Record<NivelLetra, string> = { pequeno: 'Pequeño', normal: 'Normal', grande: 'Grande' }

export function useLetraGrande() {
  const [nivel, setNivel] = useState<NivelLetra>('pequeno')

  useEffect(() => {
    try {
      const v = window.localStorage.getItem(CLAVE)
      setNivel(v === '1' ? 'grande' : v === 'n' ? 'normal' : 'pequeno')
    } catch {
      /* sin almacenamiento */
    }
  }, [])

  useEffect(() => {
    const html = document.documentElement
    html.classList.toggle('ver-mejor', nivel !== 'pequeno')
    html.classList.toggle('ver-normal', nivel === 'normal')
    return () => {
      html.classList.remove('ver-mejor')
      html.classList.remove('ver-normal')
    }
  }, [nivel])

  const alternar = useCallback(() => {
    setNivel((v) => {
      const sig = SIGUIENTE[v]
      try {
        window.localStorage.setItem(CLAVE, GUARDADO[sig])
      } catch {
        /* sin almacenamiento */
      }
      return sig
    })
  }, [])

  return { nivel, activa: nivel !== 'pequeno', alternar }
}
