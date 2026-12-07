'use client'

/**
 * Campo › Labores Culturales. Tres pasos y nada más: lista de lotes → cronograma del lote → registrar.
 * Pensado para supervisores que casi no usan el teléfono: botones grandes, pocas palabras, un color por estado.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alerta, Boton, BotonLink, ListaEsqueleto } from '@/components/ui/Primitivos'
import { AvisoFlotante, useAvisoFlotante } from '@/components/ui/AvisoFlotante'
import { EncabezadoModulo } from '@/components/campo/EncabezadoModulo'
import { useMemoria } from '@/lib/memoria/useMemoria'
import { hoyIso } from '@/lib/fechas/zona'
import { guardarCache, leerCache, leerEstado, mensajeError, type EstadoLabores } from '@/lib/labores/labores'
import { planDeLote, resumenLote, type LoteTurno } from '@/lib/labores/laboresPura'
import { ListaLotes } from './ListaLotes'
import { ResumenLabores } from './ResumenLabores'
import { CronogramaLote } from './CronogramaLote'

export interface PuedeLabores { ver: boolean; registrar: boolean; anular: boolean; corregir: boolean; eliminarCompleto: boolean }

export function PantallaLabores({ puede, usuarioId }: { puede: PuedeLabores; usuarioId: string }) {
  const [estado, setEstado] = useState<EstadoLabores | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [clave, setClave] = useState('')   // siempre se abre en la lista de lotes (no en el último lote visto)
  const [vista, setVista] = useMemoria<'lotes' | 'resumen'>('labores:vista', 'lotes')
  const { aviso, mostrar } = useAvisoFlotante()

  const cargar = useCallback(async () => {
    setError(null)
    try {
      const nuevo = await leerEstado()
      setEstado(nuevo); guardarCache(usuarioId, nuevo)
    } catch (e) {
      // Con algo ya a la vista (lo guardado) no se tapa la pantalla con un error: se avisa y se sigue con lo último bueno
      setError(mensajeError(e))
    }
  }, [usuarioId])

  useEffect(() => {
    // AL INSTANTE: primero lo último que se vio (guardado en el teléfono), después se actualiza en silencio
    const t = setTimeout(() => {
      const guardado = leerCache(usuarioId)
      if (guardado) setEstado(guardado)
      cargar()
    }, 0)
    let ultima = Date.now()
    const alVolver = () => { ultima = Date.now(); cargar() }
    const alEnfocar = () => { if (document.visibilityState === 'visible' && Date.now() - ultima > 30_000) alVolver() }
    window.addEventListener('online', alVolver)
    document.addEventListener('visibilitychange', alEnfocar)
    return () => { clearTimeout(t); window.removeEventListener('online', alVolver); document.removeEventListener('visibilitychange', alEnfocar) }
  }, [cargar, usuarioId])

  const hoy = estado?.hoy ?? hoyIso()
  const llave = (l: LoteTurno) => `${l.turno_ciclo_id}|${l.lote}`
  const lote = estado?.lotes.find((l) => llave(l) === clave) ?? null

  const resumenes = useMemo(() => {
    const m = new Map<string, ReturnType<typeof resumenLote>>()
    if (estado) for (const l of estado.lotes) m.set(llave(l), resumenLote(planDeLote(l, estado.catalogo, estado.registros, hoy)))
    return m
  }, [estado, hoy])

  return (
    <div className="campo-legible flex flex-col gap-3" data-labores>
      {lote
        ? <Boton type="button" variante="secundario" className="self-start" onClick={() => setClave('')} data-volver-lotes>← Atrás</Boton>
        : <BotonLink href="/campo" variante="secundario" tamano="md" className="self-start">← Atrás</BotonLink>}
      <EncabezadoModulo titulo="Labores culturales" icono="tractor" subtitulo={lote ? `${lote.nombre ?? lote.lote} · ${lote.turno ?? ''}` : 'Qué toca hacer en cada lote'} />

      {error && (
        <div className="flex flex-col gap-2" data-error>
          <Alerta tono={estado ? 'ambar' : 'rojo'}>{estado ? `${error} Estás viendo lo último guardado.` : error}</Alerta>
          <Boton type="button" variante="secundario" className="self-start" onClick={cargar}>Reintentar</Boton>
        </div>
      )}
      {!error && !estado && <ListaEsqueleto filas={4} />}

      {estado && !lote && (
        <div role="tablist" aria-label="Vista" className="flex gap-1 self-start rounded-xl bg-slate-100 p-1" data-vistas>
          {([['lotes', 'Lotes'], ['resumen', 'Resumen']] as const).map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={vista === k} onClick={() => setVista(k)} data-vista={k}
              className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors ${vista === k ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600'}`}>{t}</button>
          ))}
        </div>
      )}
      {estado && !lote && vista === 'resumen' && <ResumenLabores estado={estado} />}

      {estado && !lote && vista === 'lotes' && <ListaLotes lotes={estado.lotes} resumenes={resumenes} llave={llave} onElegir={(l) => setClave(llave(l))} />}
      {estado && lote && (
        <CronogramaLote lote={lote} estado={estado} hoy={hoy} puede={puede}
          onCambio={(msg) => { mostrar(msg); cargar() }} />
      )}
      <AvisoFlotante aviso={aviso} />
    </div>
  )
}
