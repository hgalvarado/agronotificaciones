'use client'

/**
 * Descartar avisos de ajuste del tanque (sql/198). El descarte se guarda en el servidor POR PERSONA (`fn_mot_descartar_aviso`):
 * vale en todos sus teléfonos y el estado ya no lo trae. Sin señal se encola en este teléfono (se oculta al instante) y se
 * envía al volver la señal o al abrir de nuevo. Con freno: un intento por aviso a la vez, solo al tocar, al abrir y con «online».
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

type Pend = Record<string, number>
const llave = (yo: string) => `mot-avisos-descartados:${yo}`

function leer(yo: string): Pend {
  try {
    const v = JSON.parse(localStorage.getItem(llave(yo)) ?? '{}') as unknown
    return v && typeof v === 'object' ? (v as Pend) : {}
  } catch {
    return {}
  }
}

export function useDescartesAviso(yo: string | null | undefined) {
  const supabase = useMemo(() => createClient(), [])
  // se lee al montar (la lista de avisos llega después, del estado guardado en el teléfono: no hay diferencia al hidratar)
  const [pend, setPend] = useState<Pend>(() => (yo && typeof window !== 'undefined' ? leer(yo) : {}))
  const enviando = useRef(false)

  const guardar = useCallback((p: Pend) => {
    if (!yo) return
    try {
      localStorage.setItem(llave(yo), JSON.stringify(p))
    } catch {
      /* sin espacio: queda en memoria */
    }
  }, [yo])

  const enviar = useCallback(async (p: Pend) => {
    if (!yo || enviando.current || Object.keys(p).length === 0) return
    enviando.current = true
    const resto: Pend = { ...p }
    try {
      for (const [clave, valor] of Object.entries(p)) {
        const { error } = await supabase.rpc('fn_mot_descartar_aviso', { p_clave: clave, p_valor: valor })
        if (error) {
          // aviso no válido (no existe la función o la clave es mala): no se reintenta para siempre
          if (error.code === '22023' || error.code === 'PGRST202') delete resto[clave]
          else break
        } else delete resto[clave]
      }
    } catch {
      /* sin señal: se queda en la cola */
    } finally {
      enviando.current = false
      guardar(resto)
      setPend(resto)
    }
  }, [yo, supabase, guardar])

  useEffect(() => {
    if (!yo) return
    void enviar(leer(yo))
    const alVolver = () => void enviar(leer(yo))
    window.addEventListener('online', alVolver)
    return () => window.removeEventListener('online', alVolver)
  }, [yo, enviar])

  const descartar = useCallback((clave: string, valor: number) => {
    if (!yo) return
    const p = { ...leer(yo), [clave]: valor }
    guardar(p)
    setPend(p)
    void enviar(p)
  }, [yo, guardar, enviar])

  // lo descartado en este teléfono (enviado o no): se oculta aunque el estado guardado sin señal aún lo traiga
  const [ocultos, setOcultos] = useState<Map<string, number>>(new Map())
  const descartarYOcultar = useCallback((clave: string, valor: number) => {
    setOcultos((m) => new Map(m).set(clave, valor))
    descartar(clave, valor)
  }, [descartar])
  const locales = useMemo(() => {
    const m = new Map(ocultos)
    for (const [k, v] of Object.entries(pend)) m.set(k, v)
    return m
  }, [ocultos, pend])

  return { descartados: locales, descartar: descartarYOcultar }
}
