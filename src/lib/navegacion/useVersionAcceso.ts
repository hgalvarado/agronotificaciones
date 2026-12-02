'use client'

/**
 * Mantiene el menú y los permisos al día (migración 175). El layout trae la versión con la que se armó la pantalla;
 * aquí se pregunta de vez en cuando por la actual y, si cambió, se vuelve a pedir el layout con `router.refresh()`
 * (conserva lo que la persona tiene escrito). Cuándo preguntar lo decide `vigilanteVersion` (con freno): al cambiar
 * de pantalla, al volver a la app y cada 30 s mientras se ve; nunca oculta, sin red ni dos a la vez.
 * Si la persona está escribiendo, el refresco espera a que termine.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { escribiendo } from '@/lib/datos/useAvisosCambios'
import { crearVigilanteVersion, type Motivo } from './vigilanteVersion'

const REVISION_RELOJ_MS = 5_000       // cada cuánto se pregunta al vigilante (él limita a 30 s)
const ESPERA_ESCRITURA_MS = 2_500     // si está escribiendo, se vuelve a intentar
const MAX_ESPERAS_ESCRITURA = 20      // y a los ~50 s se refresca igual (el refresco no pierde lo escrito)

/** `cambioReciente` sube en 1 cada vez que se refrescó por un cambio (para avisar «Tu menú se actualizó»). */
export function useVersionAcceso(inicial: number | null): { cambioReciente: number } {
  const router = useRouter()
  const pathname = usePathname()
  const supabase = useMemo(() => createClient(), [])
  const [cambioReciente, setCambioReciente] = useState(0)
  const vigilante = useRef<ReturnType<typeof crearVigilanteVersion> | null>(null)
  if (vigilante.current === null) vigilante.current = crearVigilanteVersion(inicial, { desde: Date.now() })
  const montado = useRef(true)
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Tras un refresco el layout trae la versión nueva: el vigilante la toma como la conocida
  useEffect(() => {
    vigilante.current?.sincronizar(inicial)
  }, [inicial])

  const refrescar = useCallback(() => {
    if (espera.current) return // ya hay un refresco esperando a que la persona termine de escribir
    let intentos = 0
    const intentar = () => {
      espera.current = null
      if (!montado.current) return
      if (escribiendo() && intentos < MAX_ESPERAS_ESCRITURA) {
        intentos++
        espera.current = setTimeout(intentar, ESPERA_ESCRITURA_MS)
        return
      }
      // bucle-ok: solo llega aquí con veredicto «cambio» (la versión difiere de la conocida, que se actualiza al instante), y el vigilante limita la frecuencia (≥5 s) y no se solapa
      router.refresh()
      setCambioReciente((n) => n + 1)
    }
    intentar()
  }, [router])

  const consultar = useCallback(
    async (motivo: Motivo) => {
      const v = vigilante.current
      if (!v) return
      const visible = document.visibilityState === 'visible'
      if (!v.debeConsultar({ ahora: Date.now(), visible, enLinea: navigator.onLine, motivo })) return
      let valor: number | null = null
      try {
        const { data, error } = await supabase.rpc('fn_mi_version_acceso')
        const n = Number(data)
        if (!error && data !== null && data !== undefined && Number.isFinite(n)) valor = n
      } catch {
        valor = null
      }
      if (v.resultado(valor, Date.now()) === 'cambio' && montado.current) refrescar()
    },
    [supabase, refrescar],
  )

  // Al cambiar de pantalla
  useEffect(() => {
    void consultar('ruta')
  }, [pathname, consultar])

  // Al volver a la app y cada 30 s mientras se ve
  useEffect(() => {
    montado.current = true
    const alVolver = () => void consultar('foco')
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('online', alVolver)
    const reloj = setInterval(() => void consultar('reloj'), REVISION_RELOJ_MS)
    return () => {
      montado.current = false
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('online', alVolver)
      clearInterval(reloj)
      if (espera.current) clearTimeout(espera.current)
      espera.current = null
    }
  }, [consultar])

  return { cambioReciente }
}
