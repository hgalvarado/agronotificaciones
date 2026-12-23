'use client'

/**
 * Datos de «Mi agenda»: se muestra de una vez lo guardado en el teléfono y se refresca; lo que se marca sin señal
 * queda en una cola y se envía al volver. Sin reconsultas en bucle: al entrar, al volver (con freno) y al recuperar señal.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { tocaAlVolver } from '@/lib/campo/frenoVuelta'
import type { EstadoAgenda, Marca } from './agendaPura'

interface Pendiente extends Marca { turno: string; ddt: number }

const leer = <T,>(llave: string, vacio: T): T => {
  try { return JSON.parse(localStorage.getItem(llave) ?? '') as T } catch { return vacio }
}
const escribir = (llave: string, valor: unknown) => {
  try { localStorage.setItem(llave, JSON.stringify(valor)) } catch { /* teléfono lleno o modo privado */ }
}
/** La base lo rechazó (no es falta de señal): reintentar no sirve. */
const rechazo = (codigo?: string) => codigo === '22023' || codigo === '42501'

export function useAgenda(perfilId: string) {
  const kEstado = `agenda:estado:${perfilId}`
  const kCola = `agenda:cola:${perfilId}`
  const [estado, setEstado] = useState<EstadoAgenda | null>(() => (typeof window === 'undefined' ? null : leer<EstadoAgenda | null>(kEstado, null)))
  const [cola, setCola] = useState<Record<string, Pendiente>>(() => (typeof window === 'undefined' ? {} : leer(kCola, {})))
  const [error, setError] = useState<string | null>(null)
  const ultima = useRef(0)
  const enviando = useRef(false)

  const guardarCola = useCallback((c: Record<string, Pendiente>) => { escribir(kCola, c); setCola(c) }, [kCola])

  const cargar = useCallback(async () => {
    const { data, error: e } = await createClient().rpc('fn_agm_agenda_estado')
    if (e) {
      setError(rechazo(e.code) ? e.message : 'Sin señal: se muestra lo último guardado.')
      return
    }
    ultima.current = Date.now()
    escribir(kEstado, data)
    setEstado(data as EstadoAgenda)
    setError(null)
  }, [kEstado])

  const enviar = useCallback(async () => {
    if (enviando.current) return
    enviando.current = true
    try {
      for (const [clave, p] of Object.entries(leer<Record<string, Pendiente>>(kCola, {}))) {
        const { error: e } = await createClient().rpc('fn_agm_agenda_marcar', { p_turno: p.turno, p_ddt: p.ddt, p_hecho: p.fecha, p_nota: p.nota })
        if (e && !rechazo(e.code)) break
        if (e) setError(e.message)
        const actual = leer<Record<string, Pendiente>>(kCola, {})
        // Si mientras se enviaba se volvió a tocar, queda en la cola para la siguiente vuelta.
        if (JSON.stringify(actual[clave]) === JSON.stringify(p)) {
          delete actual[clave]
          guardarCola(actual)
          if (!e) {
            setEstado((s) => {
              if (!s) return s
              const marcas = { ...s.marcas, [clave]: { fecha: p.fecha, nota: p.nota } }
              const nuevo = { ...s, marcas }
              escribir(kEstado, nuevo)
              return nuevo
            })
          }
        }
      }
    } finally {
      enviando.current = false
    }
  }, [kCola, kEstado, guardarCola])

  const marcar = useCallback((turno: string, ddt: number, m: Marca) => {
    guardarCola({ ...leer<Record<string, Pendiente>>(kCola, {}), [`${turno}:${ddt}`]: { turno, ddt, ...m } })
    void enviar()
  }, [kCola, guardarCola, enviar])

  const ajustar = useCallback(async (desde: string, horas: string[]) => {
    const { error: e } = await createClient().rpc('fn_agm_agenda_ajustes', { p_desde: desde, p_horas: horas })
    if (e) { setError(rechazo(e.code) ? e.message : 'Sin señal: el cambio no se guardó.'); return }
    await cargar()
  }, [cargar])

  useEffect(() => {
    const volver = () => { if (document.visibilityState === 'visible' && tocaAlVolver(ultima.current, Date.now())) void enviar().then(cargar) }
    const conSenal = () => { void enviar().then(cargar) }
    const t = window.setTimeout(conSenal, 0)
    document.addEventListener('visibilitychange', volver)
    window.addEventListener('online', conSenal)
    return () => { window.clearTimeout(t); document.removeEventListener('visibilitychange', volver); window.removeEventListener('online', conSenal) }
  }, [cargar, enviar])

  const marcaDe = useCallback((clave: string): Marca => cola[clave] ?? estado?.marcas[clave] ?? { fecha: null, nota: null }, [cola, estado])

  return { estado, error, marcaDe, marcar, ajustar, sinEnviar: Object.keys(cola).length }
}
