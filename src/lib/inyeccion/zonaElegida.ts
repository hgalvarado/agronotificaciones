'use client'

import { useCallback, useEffect, useState } from 'react'

/**
 * Zona elegida en Inyección (sql/166), por persona y teléfono, en localStorage (lectura inmediata). null = nunca eligió
 * (se usa la zona de la estación que usa en Campo); '' = «Sin zona».
 */
const clave = (usuarioId: string) => `campo:iny-zona:${usuarioId}`

export function useZonaInyeccion(usuarioId: string): [string | null, (zonaId: string) => void] {
  const [zona, setZona] = useState<string | null>(null)

  useEffect(() => {
    try {
      setZona(window.localStorage.getItem(clave(usuarioId)))
    } catch {
      setZona(null)
    }
  }, [usuarioId])

  const elegir = useCallback(
    (z: string) => {
      setZona(z)
      try {
        window.localStorage.setItem(clave(usuarioId), z)
      } catch {
        /* sin almacenamiento: queda en memoria */
      }
    },
    [usuarioId]
  )
  return [zona, elegir]
}
