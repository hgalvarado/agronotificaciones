'use client'

/**
 * Baja lo de Inyección (fn_iny_estado_campo) y lo guarda en el teléfono para trabajar sin señal.
 *
 * Frenos (regla de bucles): dependencias estables, intervalo mínimo de 15 s entre bajadas automáticas
 * (`crearFreno`: disyuntor de 6 en 60 s), espera creciente tras un error (nunca reintento inmediato), una sola bajada
 * a la vez, y limpieza de los oyentes al desmontar. Sin temporizador propio: baja al abrir, al volver la señal, al
 * volver a la pantalla y cuando la pantalla lo pide (`actualizar`, p. ej. tras enviar lo pendiente).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { crearFreno } from '@/lib/datos/frenos'
import { esperaMs } from '@/lib/errores/cola'
import { AlmacenLocal } from '@/lib/fertirriego/almacenLocal'
import type { EstadoInyeccion } from './estado'
import { estaOcupado, pedirCondicional } from '@/lib/campo/condicional'
import { almacenito, anotarBien, anotarFalla, esperaRestante, olvidarBajadas, tocaAlAbrir, ultimaBien } from '@/lib/campo/frenoAbrir'
import { esperaOcupado, useReintento } from '@/lib/campo/useReintento'
import { tocaAlVolver } from '@/lib/campo/frenoVuelta'

const CLAVE = 'iny_estado'

export function useInyeccion(usuarioId: string) {
  const supabase = useMemo(() => createClient(), [])
  const almacen = useRef<AlmacenLocal | null>(null)
  const [estado, setEstado] = useState<EstadoInyeccion | null>(null)
  /** Lo último que se ve y se guardó (para saber si hay algo contra qué comparar la huella). */
  const estadoRef = useRef<EstadoInyeccion | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const freno = useRef(crearFreno())
  const fallos = useRef(0)
  const proximo = useRef(0)
  const enCurso = useRef(false)
  const ultimaBajada = useRef(0)
  /** 193: bajada manual pedida mientras otra corría (p. ej. el enlace de una alerta): al terminar se hace UNA más. */
  const otraVuelta = useRef(false)

  const ocupados = useRef(0)
  const reintento = useReintento()
  const bajarRef = useRef<(manual: boolean) => Promise<void>>(async () => undefined)

  /** `manual` = el botón o el fin de un envío: no se frena, solo se anota para el disyuntor. */
  const bajar = useCallback(
    async (manual: boolean) => {
      if (enCurso.current) {
        if (manual) otraVuelta.current = true
        return
      }
      const ahora = Date.now()
      // bajada pedida (botón o tras guardar algo): los resúmenes de los otros módulos también quedan viejos
      if (manual) {
        freno.current.anotar(ahora)
        olvidarBajadas(almacenito(), usuarioId)
      } else {
        if (ahora < proximo.current) return
        if (freno.current.autorizar(ahora).accion !== 'ejecutar') return
      }
      enCurso.current = true
      setCargando(true)
      let ocupado = false
      try {
        // 239: si ya hay un estado guardado se manda su huella y la base responde «sin cambios» (≈ 100 bytes) en vez de bajar todo
        const c = await pedirCondicional<EstadoInyeccion>(supabase, almacen.current, 'inyeccion', {
          usarHuella: estadoRef.current !== null,
          original: () => supabase.rpc('fn_iny_estado_campo'),
        })
        if (c.tipo === 'error') ocupado = estaOcupado(c.error)
        if (c.tipo === 'error') throw new Error(c.error.message ?? 'No se pudo actualizar Inyección.')
        setError(null)
        fallos.current = 0
        proximo.current = 0
        anotarBien(almacenito(), usuarioId, 'inyeccion', Date.now())
        ocupados.current = 0
        if (c.tipo === 'sin_cambios') return
        const nuevo = c.datos
        estadoRef.current = nuevo
        setEstado(nuevo)
        try {
          await almacen.current?.guardarPreferencia(CLAVE, nuevo)
          await c.guardarHuella() // la huella va DESPUÉS del estado guardado
        } catch {
          // sin espacio: se sigue con lo que hay en pantalla (y sin huella: la próxima vez se baja completo)
        }
      } catch (e) {
        if (ocupado) {
          // 263: base llena: no es un fallo; se vuelve a pedir sola, repartido
          reintento.programar(esperaOcupado(++ocupados.current), () => void (document.visibilityState === 'visible' && bajarRef.current(true)))
        } else {
          fallos.current++
          anotarFalla(almacenito(), usuarioId, 'inyeccion', Date.now())
          proximo.current = Date.now() + Math.max(esperaMs(fallos.current), 60_000)
        }
        const mensaje = e instanceof Error ? e.message : ''
        const sinRed = (typeof navigator !== 'undefined' && !navigator.onLine) || /fetch|network|Failed|Load failed/i.test(mensaje)
        setError(sinRed ? 'Sin señal: se muestra lo último que se bajó.' : mensaje || 'No se pudo actualizar Inyección.')
      } finally {
        enCurso.current = false
        ultimaBajada.current = Date.now()
        setCargando(false)
        if (otraVuelta.current) {
          otraVuelta.current = false
          setTimeout(() => void bajarRef.current(true), 0)
        }
      }
    },
    [supabase, usuarioId, reintento]
  )
  useEffect(() => {
    bajarRef.current = bajar
  }, [bajar])

  // Abrir el almacén de ESTA persona, mostrar lo guardado y bajar lo nuevo
  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        const a = await AlmacenLocal.abrir(usuarioId)
        if (!vivo) return
        almacen.current = a
        const guardado = await a.leerPreferencia<EstadoInyeccion>(CLAVE)
        if (vivo && guardado) {
          estadoRef.current = guardado
          setEstado(guardado)
          // recién bajado (o recién fallado): se muestra la copia del teléfono (frenoAbrir)
          if (!tocaAlAbrir(almacenito(), usuarioId, 'inyeccion', Date.now())) {
            ultimaBajada.current = ultimaBien(almacenito(), usuarioId, 'inyeccion')
            const resta = esperaRestante(almacenito(), usuarioId, 'inyeccion', Date.now())
            if (resta) reintento.programar(resta + Math.random() * 5000, () => void bajarRef.current(true))
            setCargando(false)
            return
          }
        }
      } catch {
        // sin almacén: funciona con señal
      }
      if (vivo) await bajar(false)
    })()
    return () => {
      vivo = false
    }
  }, [usuarioId, bajar, reintento])

  // Volvió la señal / volvió a la pantalla (con el freno de siempre)
  useEffect(() => {
    const alVolver = () => {
      // Egress: al volver NO se baja de nuevo si se acaba de bajar (frenoVuelta.ts)
      if (document.visibilityState === 'visible' && tocaAlVolver(ultimaBajada.current, Date.now())) void bajar(false)
    }
    const enLinea = () => void bajar(false)
    window.addEventListener('online', enLinea)
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.removeEventListener('online', enLinea)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [bajar])

  const actualizar = useCallback(() => void bajar(true), [bajar])
  return { estado, cargando, error, actualizar }
}
