'use client'

/**
 * Baja lo de Motores y combustible (fn_mot_estado_campo, sql/130) y lo guarda en el teléfono para trabajar sin señal.
 * Mismo molde y mismos frenos que useInyeccion (regla de bucles): dependencias estables, intervalo mínimo de 15 s entre
 * bajadas automáticas (`crearFreno`: disyuntor de 6 en 60 s), espera creciente tras un error (nunca reintento inmediato),
 * una sola bajada a la vez y limpieza de los oyentes al desmontar.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { crearFreno } from '@/lib/datos/frenos'
import { useAvisosCambios } from '@/lib/datos/useAvisosCambios'
import { esperaMs } from '@/lib/errores/cola'
import { AlmacenLocal } from '@/lib/fertirriego/almacenLocal'
import { normalizarEstado, type EstadoMotores } from './estado'
import { fusionarNucleo, fusionarTramo, siguienteTramo, type TramoHistorial } from './historial'

const CLAVE = 'mot_estado'

export function useMotores(usuarioId: string) {
  const supabase = useMemo(() => createClient(), [])
  const almacen = useRef<AlmacenLocal | null>(null)
  const [estado, setEstado] = useState<EstadoMotores | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const freno = useRef(crearFreno())
  const fallos = useRef(0)
  const proximo = useRef(0)
  const enCurso = useRef(false)
  /** Se pidió una bajada manual (botón, enlace de una alerta) mientras otra corría: al terminar se hace UNA más (no se pierde). */
  const otraVuelta = useRef(false)
  const ultimaBajada = useRef(0)
  /** Lo último en pantalla (la bajada del núcleo y los tramos anteriores se juntan sobre esto, no sobre un render viejo). */
  const estadoRef = useRef<EstadoMotores | null>(null)
  // 231 · tramos anteriores del historial: uno a la vez, solo cuando la persona los necesita
  const [cargandoHistorial, setCargandoHistorial] = useState(false)
  const [errorHistorial, setErrorHistorial] = useState<string | null>(null)
  const historialEnCurso = useRef(false)

  /** Cambia lo que se ve y lo que se guarda para trabajar sin señal. */
  const poner = useCallback((nuevo: EstadoMotores) => {
    estadoRef.current = nuevo
    setEstado(nuevo)
    void almacen.current?.guardarPreferencia(CLAVE, nuevo).catch(() => undefined) // sin espacio: se sigue con lo que hay en pantalla
  }, [])

  /** `manual` = el botón o el fin de un envío: no se frena, solo se anota para el disyuntor. */
  const bajar = useCallback(
    async (manual: boolean) => {
      if (enCurso.current) {
        if (manual) otraVuelta.current = true
        return
      }
      const ahora = Date.now()
      if (manual) freno.current.anotar(ahora)
      else {
        if (ahora < proximo.current) return
        if (freno.current.autorizar(ahora).accion !== 'ejecutar') return
      }
      enCurso.current = true
      setCargando(true)
      try {
        const { data, error: e } = await supabase.rpc('fn_mot_estado_campo')
        if (e) throw new Error(e.message)
        // 231: el núcleo (últimos 21 días) manda en su ventana; lo más viejo ya bajado se conserva
        const nuevo = fusionarNucleo(estadoRef.current, normalizarEstado(data as EstadoMotores))
        poner(nuevo)
        setError(null)
        fallos.current = 0
        proximo.current = 0
      } catch (e) {
        fallos.current++
        proximo.current = Date.now() + Math.max(esperaMs(fallos.current), 60_000)
        const mensaje = e instanceof Error ? e.message : ''
        const sinRed = (typeof navigator !== 'undefined' && !navigator.onLine) || /fetch|network|Failed|Load failed/i.test(mensaje)
        setError(sinRed ? 'Sin señal: se muestra lo último que se bajó.' : mensaje || 'No se pudo actualizar Motores y combustible.')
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
    [supabase, poner]
  )
  const bajarRef = useRef(bajar)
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
        const guardado = await a.leerPreferencia<EstadoMotores>(CLAVE)
        if (vivo && guardado) {
          estadoRef.current = normalizarEstado(guardado)
          setEstado(estadoRef.current)
        }
      } catch {
        // sin almacén: funciona con señal
      }
      if (vivo) await bajar(false)
    })()
    return () => {
      vivo = false
    }
  }, [usuarioId, bajar])

  // Volvió la señal / volvió a la pantalla (con el freno de siempre)
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === 'visible') void bajar(false)
    }
    const enLinea = () => void bajar(false)
    window.addEventListener('online', enLinea)
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.removeEventListener('online', enLinea)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [bajar])

  // 193/194: cuando otra persona registra o recibe en un tanque (o cambia una alerta) se baja lo nuevo, con los frenos de
  // useAvisosCambios (agrupa avisos, mínimo 15 s, disyuntor) y los de esta bajada. Antes solo se escuchaba `alertas` y la
  // pantalla se quedaba con un saldo viejo cuando el cambio no creaba alerta (F9).
  const alAlerta = useCallback(() => void bajar(false), [bajar])
  const ultima = useCallback(() => ultimaBajada.current, [])
  useAvisosCambios({ tablas: ['alertas', 'mot_registros', 'mot_recepciones'], alCambiar: alAlerta, ultima })

  /**
   * 231 · Pide tramos anteriores del historial hasta cubrir `fecha` (o UN tramo de 30 días si no se dice fecha).
   * Uno a la vez; lo ya pedido se guarda en el teléfono. Nunca se repite solo: si falla, avisa y espera a que la persona reintente.
   */
  const cargarHistorial = useCallback(
    async (fecha?: string) => {
      if (historialEnCurso.current) return
      historialEnCurso.current = true
      setCargandoHistorial(true)
      setErrorHistorial(null)
      try {
        for (let vuelta = 0; vuelta < 6; vuelta++) {
          const actual = estadoRef.current
          if (!actual || actual.hay_mas === false) break
          const cubierto = actual.cubierto_desde ?? actual.desde
          if (!cubierto || (fecha && cubierto <= fecha)) break
          const tramo = siguienteTramo(cubierto, fecha)
          const { data, error: e } = await supabase.rpc('fn_mot_historial', { p_desde: tramo.desde, p_hasta: tramo.hasta })
          if (e) throw new Error(e.message)
          const crudo = data as TramoHistorial
          // la base quita las claves vacías: se rellenan igual que con el núcleo
          const n = normalizarEstado({ registros: crudo.registros, recepciones: crudo.recepciones, devoluciones: crudo.devoluciones, ajustes: crudo.ajustes } as EstadoMotores)
          poner(fusionarTramo(estadoRef.current ?? actual, { ...crudo, registros: n.registros, recepciones: n.recepciones, devoluciones: n.devoluciones, ajustes: n.ajustes }))
          if (!fecha) break // al desplazarse: un tramo por vez
        }
      } catch (e) {
        const mensaje = e instanceof Error ? e.message : ''
        const sinRed = (typeof navigator !== 'undefined' && !navigator.onLine) || /fetch|network|Failed|Load failed/i.test(mensaje)
        setErrorHistorial(sinRed ? 'Sin señal: no se pudo traer lo anterior.' : mensaje || 'No se pudo traer lo anterior.')
      } finally {
        historialEnCurso.current = false
        setCargandoHistorial(false)
      }
    },
    [supabase, poner]
  )

  const actualizar = useCallback(() => void bajar(true), [bajar])
  return { estado, cargando, error, actualizar, cargarHistorial, cargandoHistorial, errorHistorial }
}
