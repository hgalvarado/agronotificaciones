'use client'

/**
 * Datos de «Mi agenda»: se muestra de una vez lo guardado en el teléfono y se refresca; lo que se marca sin señal
 * queda en una cola y se envía al volver. Se manda la huella de lo guardado: si nada cambió, no se vuelve a bajar.
 * Sin reconsultas en bucle: al entrar, al volver (con freno) y al recuperar señal.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { tocaAlVolver } from '@/lib/campo/frenoVuelta'
import { vaciarCola, type Cola } from './colaAgenda'
import type { EstadoAgenda, Marca } from './agendaPura'

export interface Ajustes { desde: string; horas: string[] }

const leer = <T,>(llave: string, vacio: T): T => {
  try { return JSON.parse(localStorage.getItem(llave) ?? '') as T } catch { return vacio }
}
const escribir = (llave: string, valor: unknown) => {
  try { localStorage.setItem(llave, JSON.stringify(valor)) } catch { /* teléfono lleno o modo privado */ }
}

export function useAgenda(perfilId: string) {
  const kEstado = `agenda:estado:${perfilId}`
  const kCola = `agenda:cola:${perfilId}`
  const kHuella = `agenda:huella:${perfilId}`
  const [estado, setEstado] = useState<EstadoAgenda | null>(() => (typeof window === 'undefined' ? null : leer<EstadoAgenda | null>(kEstado, null)))
  const [cola, setCola] = useState<Cola>(() => (typeof window === 'undefined' ? {} : leer<Cola>(kCola, {})))
  const [error, setError] = useState<string | null>(null)
  const [rechazo, setRechazo] = useState<string | null>(null) // no lo borra una carga posterior
  const ultima = useRef(0)
  const version = useRef(0) // sube con cada cambio local: una respuesta pedida antes ya no sirve
  const enviando = useRef<Promise<void> | null>(null)
  const ajustando = useRef<Promise<void>>(Promise.resolve())
  const ajustes = useRef<Ajustes | null>(null)
  const porGuardar = useRef(0) // cambios de recordatorios aún sin guardar: lo que llegue mientras tanto está atrasado

  const guardarCola = useCallback((c: Cola) => { escribir(kCola, c); setCola(c) }, [kCola])

  const cambiarEstado = useCallback((cambio: (s: EstadoAgenda) => EstadoAgenda) => {
    version.current++
    escribir(kHuella, null) // lo guardado ya no coincide con la huella de la base
    setEstado((s) => {
      if (!s) return s
      const nuevo = cambio(s)
      escribir(kEstado, nuevo)
      return nuevo
    })
  }, [kEstado, kHuella])

  const cargar = useCallback(async () => {
    for (let intento = 0; intento < 3; intento++) {
      const pedida = version.current
      const guardado = leer<EstadoAgenda | null>(kEstado, null)
      const { data, error: e } = await createClient().rpc('fn_agm_agenda_estado', { p_huella: guardado ? leer<string | null>(kHuella, null) : null })
      if (e) {
        setError(e.code === '42501' ? e.message : 'Sin señal: se muestra lo último guardado.')
        return
      }
      if (porGuardar.current > 0) return // al guardarse el último se vuelve a cargar
      if (pedida !== version.current) continue // se marcó algo mientras llegaba
      ultima.current = Date.now()
      setError(null)
      const r = data as EstadoAgenda & { huella: string; sin_cambios?: boolean }
      if (r.sin_cambios) return
      const { huella, ...nuevo } = r
      escribir(kEstado, nuevo)
      escribir(kHuella, huella)
      ajustes.current = null
      setEstado(nuevo)
      return
    }
  }, [kEstado, kHuella])

  const enviar = useCallback((): Promise<void> => {
    enviando.current ??= vaciarCola({
      leer: () => leer<Cola>(kCola, {}),
      guardar: guardarCola,
      enviar: (p) => createClient().rpc('fn_agm_agenda_marcar', { p_turno: p.turno, p_ddt: p.ddt, p_hecho: p.fecha, p_nota: p.nota }),
      guardado: (clave, p) => cambiarEstado((s) => ({ ...s, marcas: { ...s.marcas, [clave]: { fecha: p.fecha, nota: p.nota } } })),
      rechazado: setRechazo,
      fallo: () => undefined,
    }).finally(() => { enviando.current = null })
    return enviando.current
  }, [kCola, guardarCola, cambiarEstado])

  const marcar = useCallback((turno: string, ddt: number, m: Marca) => {
    version.current++
    setRechazo(null)
    guardarCola({ ...leer<Cola>(kCola, {}), [`${turno}:${ddt}`]: { turno, ddt, ...m } })
    void enviar()
  }, [kCola, guardarCola, enviar])

  /** Los cambios se encadenan y cada uno parte del anterior: quitar dos horas seguidas no devuelve la primera. */
  const ajustar = useCallback((cambio: (a: Ajustes) => Ajustes) => {
    const actual = ajustes.current ?? (estado ? { desde: estado.desde, horas: estado.horas } : null)
    if (!actual) return
    const nuevo = cambio(actual)
    ajustes.current = nuevo
    cambiarEstado((s) => ({ ...s, ...nuevo }))
    porGuardar.current++
    ajustando.current = ajustando.current.then(async () => {
      const { error: e } = await createClient().rpc('fn_agm_agenda_ajustes', { p_desde: nuevo.desde, p_horas: nuevo.horas })
      if (e) setRechazo(e.code === '22023' || e.code === '42501' ? e.message : 'Sin señal: el cambio no se guardó.')
      porGuardar.current--
      if (porGuardar.current === 0) await cargar()
    })
  }, [estado, cambiarEstado, cargar])

  useEffect(() => {
    const volver = () => { if (document.visibilityState === 'visible' && tocaAlVolver(ultima.current, Date.now())) void enviar().then(cargar) }
    // Señal que va y viene: se envía siempre, pero solo se consulta si había algo pendiente o ya toca.
    const conSenal = () => {
      const habia = Object.keys(leer<Cola>(kCola, {})).length > 0
      void enviar().then(() => { if (habia || tocaAlVolver(ultima.current, Date.now())) return cargar() })
    }
    const t = window.setTimeout(conSenal, 0)
    document.addEventListener('visibilitychange', volver)
    window.addEventListener('online', conSenal)
    return () => { window.clearTimeout(t); document.removeEventListener('visibilitychange', volver); window.removeEventListener('online', conSenal) }
  }, [cargar, enviar, kCola])

  const marcaDe = useCallback((clave: string): Marca => cola[clave] ?? estado?.marcas[clave] ?? { fecha: null, nota: null }, [cola, estado])

  return { estado, error: rechazo ?? error, marcaDe, marcar, ajustar, sinEnviar: Object.keys(cola).length }
}
