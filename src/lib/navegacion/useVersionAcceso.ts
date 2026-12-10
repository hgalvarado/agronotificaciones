'use client'

/**
 * Mantiene el menú y los permisos al día (migración 175). El layout trae la versión con la que se armó la pantalla;
 * aquí se pregunta de vez en cuando por la actual y, si cambió, se vuelve a pedir el layout con `router.refresh()`
 * (conserva lo que la persona tiene escrito). Cuándo preguntar lo decide `vigilanteVersion` (con freno): al cambiar
 * de pantalla, al volver a la app y cada 2 min mientras se ve; nunca oculta, sin red ni dos a la vez.
 * Si la persona está escribiendo, el refresco espera a que termine.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { escribiendo } from '@/lib/datos/useAvisosCambios'
import { crearVigilanteVersion, decidirRefresco, type Motivo } from './vigilanteVersion'
import { servidorResponde } from './servidorResponde'

const REVISION_RELOJ_MS = 5_000       // cada cuánto se pregunta al vigilante (él limita a 2 min)
const ESPERA_ESCRITURA_MS = 2_500     // si está escribiendo, se vuelve a intentar
const TIEMPO_MAX_CONSULTA_MS = 10_000 // una consulta colgada no deja al vigilante «en curso» para siempre

/** `cambioReciente` sube en 1 cada vez que se refrescó por un cambio (para avisar «Tu menú se actualizó»). */
export function useVersionAcceso(inicial: number | null): { cambioReciente: number } {
  const router = useRouter()
  const pathname = usePathname()
  const supabase = useMemo(() => createClient(), [])
  const [cambioReciente, setCambioReciente] = useState(0)
  const vigilante = useRef<ReturnType<typeof crearVigilanteVersion> | null>(null)
  const montado = useRef(true)
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Tras un refresco el layout trae la versión nueva: el vigilante la toma como la conocida. Un null pasajero
  // (la lectura falló un instante) no apaga el refresco: se conserva la versión que ya se tenía.
  useEffect(() => {
    // Se crea al montar (no en el render: lee la hora) y desde entonces solo adopta lo que trae el layout
    if (vigilante.current === null) vigilante.current = crearVigilanteVersion(inicial, { desde: Date.now() })
    else vigilante.current.adoptar(inicial)
  }, [inicial])

  // Hay un cambio por aplicar pero no era seguro refrescar (sin red, app oculta, la persona escribiendo o el servidor
  // no contestó al sondeo): se aplica en el próximo cambio de pantalla o al volver a la app (`reanudar`)
  const pendiente = useRef(false)
  const refrescando = useRef(false)

  const refrescar = useCallback(() => {
    if (espera.current || refrescando.current) return // ya hay un refresco en espera o sondeando
    let intentos = 0
    const intentar = async () => {
      espera.current = null
      if (!montado.current) return
      const decision = decidirRefresco({
        escribiendo: escribiendo(),
        visible: document.visibilityState === 'visible',
        enLinea: navigator.onLine,
        esperasEscribiendo: intentos,
      })
      if (decision === 'diferir') {
        pendiente.current = true
        return
      }
      if (decision === 'esperar-escritura') {
        intentos++
        espera.current = setTimeout(() => void intentar(), ESPERA_ESCRITURA_MS)
        return
      }
      // Con señal débil `navigator.onLine` miente: se sondea el servidor antes (si el refresco fallara, Next recarga todo)
      refrescando.current = true
      const vivo = await servidorResponde(supabase)
      refrescando.current = false
      if (!montado.current) return
      if (!vivo) {
        pendiente.current = true
        return
      }
      pendiente.current = false
      // bucle-ok: solo llega aquí con veredicto «cambio» (la versión difiere de la conocida, que se actualiza al instante), y el vigilante limita la frecuencia (≥5 s) y no se solapa
      router.refresh()
      setCambioReciente((n) => n + 1)
    }
    void intentar()
  }, [router, supabase])

  const reanudar = useCallback(() => {
    if (pendiente.current && document.visibilityState === 'visible' && navigator.onLine) {
      pendiente.current = false
      refrescar()
    }
  }, [refrescar])

  const consultar = useCallback(
    async (motivo: Motivo) => {
      const v = vigilante.current
      if (!v) return
      const visible = document.visibilityState === 'visible'
      if (!v.debeConsultar({ ahora: Date.now(), visible, enLinea: navigator.onLine, motivo })) return
      let valor: number | null = null
      try {
        const consulta = supabase.rpc('fn_mi_version_acceso')
        const senal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TIEMPO_MAX_CONSULTA_MS) : null
        const { data, error } = await (senal ? consulta.abortSignal(senal) : consulta)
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
    reanudar()
    void consultar('ruta')
  }, [pathname, consultar, reanudar])

  // Al volver a la app y cada 2 min mientras se ve
  useEffect(() => {
    montado.current = true
    const alVolver = () => {
      reanudar()
      void consultar('foco')
    }
    // Al terminar de escribir (el campo pierde el foco) se aplica lo que quedó pendiente por escribir
    let tras: ReturnType<typeof setTimeout> | null = null
    const alSoltar = () => {
      if (tras) clearTimeout(tras)
      tras = setTimeout(() => {
        if (!escribiendo()) reanudar()
      }, 400)
    }
    document.addEventListener('focusout', alSoltar)
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('online', alVolver)
    const reloj = setInterval(() => void consultar('reloj'), REVISION_RELOJ_MS)
    return () => {
      montado.current = false
      document.removeEventListener('focusout', alSoltar)
      if (tras) clearTimeout(tras)
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('online', alVolver)
      clearInterval(reloj)
      if (espera.current) clearTimeout(espera.current)
      espera.current = null
    }
  }, [consultar, reanudar])

  return { cambioReciente }
}
