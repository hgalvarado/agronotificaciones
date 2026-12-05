'use client'

/**
 * Enlace profundo de las alertas, del lado de cada módulo de Campo (Motores, Fertirriego, Inyección).
 *
 *   const alerta = useDestinoAlerta()                 // lee ?pestana=&estacion=&tanque=&motor=&registro=&fecha= una sola vez
 *   alerta.destino                                    // lo leído (o {})
 *   alerta.activo                                     // hay enlace profundo por aplicar
 *   useResaltarDestino(alerta, { listo, ids })        // desplaza y resalta el elemento [data-destino~="<id>"]
 *   <AvisoDestinoPerdido alerta={alerta} />           // «Ese registro ya no existe» + botón al listado
 *
 * El destino se lee de la URL VIVA (useSearchParams): si ya estás en la pantalla y llega otro enlace, se aplica de nuevo
 * (cada enlace distinto = un destino nuevo; `clave` lo identifica).
 *
 * Con freno: reintenta hasta 12 veces cada 300 ms (esperando a que pinte la lista) y termina. Al aplicarse limpia
 * los parámetros de la barra de direcciones para que recargar no repita el salto.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { hayDestino, leerDestino, type DestinoLeido } from './destinos'

export type EstadoDestino = {
  destino: DestinoLeido
  /** Identifica el enlace actual (cambia con cada enlace distinto). */
  clave: string
  activo: boolean
  perdido: boolean
  /** Marca el enlace como atendido (limpia la URL). */
  terminar: (perdido?: boolean) => void
  descartar: () => void
}

export function useDestinoAlerta(): EstadoDestino {
  const params = useSearchParams()
  const clave = params.toString()
  const destino = useMemo<DestinoLeido>(() => leerDestino(clave), [clave])
  const activo = hayDestino(destino)
  const [perdido, setPerdido] = useState(false)

  const terminar = useCallback(
    (noEncontrado = false) => {
      try {
        window.history.replaceState(null, '', window.location.pathname)
      } catch {
        /* sin historial: no pasa nada */
      }
      if (noEncontrado) setPerdido(true)
    },
    []
  )
  const descartar = useCallback(() => setPerdido(false), [])
  return { destino, clave, activo, perdido, terminar, descartar }
}

const INTENTOS = 12
const ESPERA_MS = 300

/**
 * Cuando `listo` (los datos ya están en pantalla), busca el primer elemento cuyo `data-destino` contenga alguno de
 * `ids` (en orden de prioridad), lo desplaza al centro y lo resalta ~3 s. Si no aparece, marca «perdido».
 */
export function useResaltarDestino(alerta: EstadoDestino, opciones: { listo: boolean; ids: (string | undefined)[]; permitirPerdido?: boolean }) {
  const { activo, terminar, clave: claveEnlace } = alerta
  const { listo, ids, permitirPerdido = true } = opciones
  const clave = ids.filter(Boolean).join('|')
  const hecho = useRef<string | null>(null) // clave del enlace ya resuelto

  useEffect(() => {
    if (!activo) {
      hecho.current = null
      return
    }
    if (!listo || hecho.current === claveEnlace) return
    const lista = clave ? clave.split('|') : []
    if (lista.length === 0) {
      hecho.current = claveEnlace
      const t = setTimeout(() => terminar(false), 0) // solo era abrir la pestaña/estación: ya está
      return () => clearTimeout(t)
    }
    let intento = 0
    let id: ReturnType<typeof setTimeout>
    const probar = () => {
      for (const valor of lista) {
        const el = document.querySelector<HTMLElement>(`[data-destino~="${CSS.escape(valor)}"]`)
        if (el) {
          hecho.current = claveEnlace
          el.scrollIntoView({ block: 'center', behavior: 'smooth' })
          el.classList.add('destino-resaltado')
          setTimeout(() => el.classList.remove('destino-resaltado'), 3500)
          terminar(false)
          return
        }
      }
      if (++intento >= INTENTOS) {
        hecho.current = claveEnlace
        terminar(permitirPerdido)
        return
      }
      id = setTimeout(probar, ESPERA_MS)
    }
    id = setTimeout(probar, 50)
    return () => clearTimeout(id)
  }, [activo, listo, clave, claveEnlace, terminar, permitirPerdido])
}

/** Aviso corto cuando el registro de la alerta ya no está (se eliminó, se archivó o es de otra estación). */
export function AvisoDestinoPerdido({ alerta, onListado }: { alerta: EstadoDestino; onListado?: () => void }) {
  if (!alerta.perdido) return null
  return (
    <div role="status" data-destino-perdido className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-inset ring-amber-200">
      <span>Ese registro ya no existe.</span>
      <button
        type="button"
        onClick={() => {
          onListado?.()
          alerta.descartar()
        }}
        className="min-h-11 rounded-lg px-3 font-bold underline"
      >
        Ver el listado
      </button>
    </div>
  )
}

/**
 * Aplica el enlace profundo UNA vez cuando ya hay datos: elige la estación y la pestaña, y avisa (`alListo`) para que
 * `useResaltarDestino` busque el elemento. Si la estación del enlace no es de la persona: «Ese registro ya no existe».
 * `pestanaPorDefecto`: qué pestaña abrir cuando el enlace trae registro/fecha/tanque/motor pero no pestana.
 * `refrescar` (193): baja de nuevo los datos del módulo UNA vez por enlace (la alerta dice que algo cambió en la base: sin
 * esto el supervisor veía el saldo viejo hasta tocar «Actualizar»).
 * Las funciones que se pasan deben ser estables (setters de useState o useCallback).
 */
export function useAplicarDestino(o: {
  alerta: EstadoDestino
  hayEstado: boolean
  estaciones: { id: string }[]
  pestanasValidas: string[]
  pestanaPorDefecto: (d: DestinoLeido) => string | null
  setEstacionId: (id: string) => void
  setPestana: (p: string) => void
  alListo: () => void
  refrescar?: () => void
}) {
  const { alerta, hayEstado, estaciones, pestanasValidas, pestanaPorDefecto, setEstacionId, setPestana, alListo, refrescar } = o
  const { activo, terminar, destino, clave: claveEnlace, descartar } = alerta
  const refrescado = useRef<string | null>(null)
  // bucle-ok: una sola bajada por enlace (refrescado guarda la clave del enlace ya refrescado)
  useEffect(() => {
    if (!activo || !refrescar || refrescado.current === claveEnlace) return
    refrescado.current = claveEnlace
    refrescar()
  }, [activo, claveEnlace, refrescar])
  const aplicada = useRef<string | null>(null)
  const hayEstacion = Boolean(destino.estacion && estaciones.some((e) => e.id === destino.estacion))
  const validas = pestanasValidas.join('|')
  // bucle-ok: corre una sola vez (aplicada); los setters son de useState
  useEffect(() => {
    if (!activo) {
      aplicada.current = null
      return
    }
    if (aplicada.current === claveEnlace || !hayEstado) return
    aplicada.current = claveEnlace
    setTimeout(() => {
      descartar()
      if (destino.estacion && !hayEstacion) return terminar(true)
      if (destino.estacion) setEstacionId(destino.estacion)
      const p = validas.split('|').find((v) => v === destino.pestana) ?? pestanaPorDefecto(destino)
      if (p) setPestana(p)
      alListo()
    }, 0)
  }, [activo, hayEstado, hayEstacion, destino, claveEnlace, descartar, validas, terminar, pestanaPorDefecto, setEstacionId, setPestana, alListo])
}
