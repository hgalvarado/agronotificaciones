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
import { leerEstado, mensajeError, type EstadoLabores } from '@/lib/labores/labores'
import { planDeLote, resumenLote, type LoteTurno } from '@/lib/labores/laboresPura'
import { ListaLotes } from './ListaLotes'
import { CronogramaLote } from './CronogramaLote'

export interface PuedeLabores { ver: boolean; registrar: boolean; anular: boolean; corregir: boolean; eliminarCompleto: boolean }

export function PantallaLabores({ puede }: { puede: PuedeLabores }) {
  const [estado, setEstado] = useState<EstadoLabores | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [clave, setClave] = useMemoria<string>('labores:lote', '')
  const { aviso, mostrar } = useAvisoFlotante()

  const cargar = useCallback(async () => {
    setError(null)
    try { setEstado(await leerEstado()) } catch (e) { setError(mensajeError(e)) }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => { cargar() }, 0)
    const alVolver = () => { cargar() }
    window.addEventListener('online', alVolver)
    return () => { clearTimeout(t); window.removeEventListener('online', alVolver) }
  }, [cargar])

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
        ? <Boton type="button" variante="secundario" className="self-start" onClick={() => setClave('')} data-volver-lotes>← Todos los lotes</Boton>
        : <BotonLink href="/campo" variante="secundario" tamano="md" className="self-start">← Regresar a Campo</BotonLink>}
      <EncabezadoModulo titulo="Labores culturales" icono="tractor" subtitulo={lote ? `${lote.nombre ?? lote.lote} · ${lote.turno ?? ''}` : 'Qué toca hacer en cada lote'} />

      {error && (
        <div className="flex flex-col gap-2" data-error>
          <Alerta tono="rojo">{error}</Alerta>
          <Boton type="button" variante="secundario" className="self-start" onClick={cargar}>Reintentar</Boton>
        </div>
      )}
      {!error && !estado && <ListaEsqueleto filas={4} />}

      {estado && !lote && <ListaLotes lotes={estado.lotes} resumenes={resumenes} llave={llave} onElegir={(l) => setClave(llave(l))} />}
      {estado && lote && (
        <CronogramaLote lote={lote} estado={estado} hoy={hoy} puede={puede}
          onCambio={(msg) => { mostrar(msg); cargar() }} />
      )}
      <AvisoFlotante aviso={aviso} />
    </div>
  )
}
