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
import { almacenito, anotarBien, anotarFalla, esperaRestante, olvidarBajadas, tocaAlAbrir, ultimaBien } from '@/lib/campo/frenoAbrir'
import { esperaOcupado, useReintento } from '@/lib/campo/useReintento'
import { tocaAlVolver } from '@/lib/campo/frenoVuelta'
import { AlmacenLocal } from '@/lib/fertirriego/almacenLocal'
import { normalizarEstado, type EstadoMotores } from './estado'
import { fusionarNucleo, fusionarTramo, siguienteTramo, type TramoHistorial } from './historial'
import { hastaDondeRefrescar } from '@/lib/campo/refrescoViejo'
import { estaOcupado, pedirCondicional } from '@/lib/campo/condicional'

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
  /** Se pidió un refresco de lo viejo mientras corría otro tramo: al terminar se hace (la fecha más antigua pedida). */
  const historialPendiente = useRef<string | null>(null)
  /** Se registró/anuló/corrigió algo con fecha anterior a la ventana: la próxima bajada olvida lo viejo y lo vuelve a pedir (B1). */
  const pedidoViejo = useRef<{ fechas: string[]; sinFecha: boolean } | null>(null)
  const cargarHistorialRef = useRef<(fecha?: string) => Promise<void>>(async () => undefined)

  /** Cambia lo que se ve y lo que se guarda para trabajar sin señal. */
  const poner = useCallback((nuevo: EstadoMotores): Promise<boolean> => {
    estadoRef.current = nuevo
    setEstado(nuevo)
    // sin espacio: se sigue con lo que hay en pantalla (y NO se guarda la huella: la próxima vez se baja completo)
    return almacen.current ? almacen.current.guardarPreferencia(CLAVE, nuevo).then(() => true, () => false) : Promise.resolve(false)
  }, [])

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
      const pedido = pedidoViejo.current
      pedidoViejo.current = null
      let ocupado = false
      try {
        // 239: si nada local dejó viejo lo guardado, se manda la huella y la base responde «sin cambios» (≈ 100 bytes en vez de ~70 KB)
        const c = await pedirCondicional<EstadoMotores>(supabase, almacen.current, 'motores', {
          usarHuella: Boolean(estadoRef.current) && !(pedido && (pedido.fechas.length > 0 || pedido.sinFecha)),
          original: () => supabase.rpc('fn_mot_estado_campo'),
        })
        if (c.tipo === 'error') ocupado = estaOcupado(c.error)
        if (c.tipo === 'error') throw new Error(c.error.message ?? 'No se pudo actualizar Motores y combustible.')
        anotarBien(almacenito(), usuarioId, 'motores', Date.now())
        ocupados.current = 0
        if (c.tipo === 'sin_cambios') {
          setError(null)
          fallos.current = 0
          proximo.current = 0
          return
        }
        // 231: el núcleo (últimos 21 días) manda en su ventana; lo más viejo ya bajado se conserva
        const nucleo = normalizarEstado(c.datos)
        const previo = estadoRef.current
        // B1 (QA 2026-12-18): un registro con fecha anterior a la ventana no viene en el núcleo ni estaba en lo viejo: se olvida lo viejo y se vuelve a pedir
        const ventana = nucleo.desde ?? null
        const hasta = pedido && ventana ? hastaDondeRefrescar({ ventana, cubierto: previo?.cubierto_desde ?? null, fechas: pedido.fechas, sinFecha: pedido.sinFecha }) : null
        const nuevo = fusionarNucleo(hasta ? null : previo, nucleo)
        const guardado = await poner(nuevo)
        if (guardado && !hasta) await c.guardarHuella() // la huella va DESPUÉS del estado guardado
        if (hasta) setTimeout(() => void cargarHistorialRef.current(hasta), 0)
        setError(null)
        fallos.current = 0
        proximo.current = 0
      } catch (e) {
        if (pedido && !pedidoViejo.current) pedidoViejo.current = pedido // no se bajó: el pedido de refrescar lo viejo sigue en pie
        if (ocupado) {
          // 263: base llena: no es un fallo; se vuelve a pedir sola, repartido
          reintento.programar(esperaOcupado(++ocupados.current), () => void (document.visibilityState === 'visible' && bajarRef.current(true)))
        } else {
          fallos.current++
          anotarFalla(almacenito(), usuarioId, 'motores', Date.now())
          proximo.current = Date.now() + Math.max(esperaMs(fallos.current), 60_000)
        }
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
    [supabase, poner, usuarioId, reintento]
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
        const guardado = await a.leerPreferencia<EstadoMotores>(CLAVE)
        if (vivo && guardado) {
          estadoRef.current = normalizarEstado(guardado)
          setEstado(estadoRef.current)
          // recién bajado (o recién fallado): se muestra la copia del teléfono (frenoAbrir)
          if (!tocaAlAbrir(almacenito(), usuarioId, 'motores', Date.now())) {
            ultimaBajada.current = ultimaBien(almacenito(), usuarioId, 'motores')
            const resta = esperaRestante(almacenito(), usuarioId, 'motores', Date.now())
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
      if (historialEnCurso.current) {
        if (fecha && (!historialPendiente.current || fecha < historialPendiente.current)) historialPendiente.current = fecha
        return
      }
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
        const pendiente = historialPendiente.current
        historialPendiente.current = null
        if (pendiente) setTimeout(() => void cargarHistorialRef.current(pendiente), 0)
      }
    },
    [supabase, poner]
  )
  useEffect(() => {
    cargarHistorialRef.current = cargarHistorial
  }, [cargarHistorial])

  const actualizar = useCallback(() => void bajar(true), [bajar])
  /** Algo se registró/corrigió/anuló: si es de una fecha vieja (o no se sabe cuál), la próxima bajada vuelve a pedir lo viejo (B1). */
  const registradoEn = useCallback((fechas: string[], sinFecha: boolean) => {
    if (!fechas.length && !sinFecha) return
    const p = pedidoViejo.current ?? { fechas: [], sinFecha: false }
    pedidoViejo.current = { fechas: [...p.fechas, ...fechas], sinFecha: p.sinFecha || sinFecha }
  }, [])
  return { estado, cargando, error, actualizar, registradoEn, cargarHistorial, cargandoHistorial, errorHistorial }
}
