'use client'

/**
 * Al abrir Fertirriego: una llamada liviana que pide a la base revisar las aplicaciones del plan que ya tocaban y no se
 * hicieron (alerta `aplicacion_pendiente`, sql/197). Con freno: una vez por pantalla abierta y, además, no más de una
 * cada 5 minutos por teléfono (la base también lo frena). Una falla no molesta a nadie (la revisión corre sola al
 * sincronizar y desde la ruta con secreto).
 */

import { useEffect, useRef } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

const CLAVE = 'fert-pendientes-revisado'
const CADA_MS = 5 * 60 * 1000

export function useRevisarPendientes(supabase: SupabaseClient | null | undefined, enLinea: boolean, listo: boolean) {
  const hecho = useRef(false)
  // bucle-ok: una sola llamada por pantalla abierta (hecho) y no más de una cada 5 min (localStorage)
  useEffect(() => {
    if (hecho.current || !supabase || !enLinea || !listo) return
    hecho.current = true
    try {
      const ultima = Number(window.localStorage.getItem(CLAVE) ?? 0)
      if (Date.now() - ultima < CADA_MS) return
      window.localStorage.setItem(CLAVE, String(Date.now()))
    } catch {
      /* sin almacenamiento: se llama una vez y ya */
    }
    void Promise.resolve(supabase.rpc('fn_fert_revisar_pendientes', { p_forzar: false })).catch(() => undefined)
  }, [supabase, enLinea, listo])
}
