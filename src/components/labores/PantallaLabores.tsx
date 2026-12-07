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
import { RegistroServiceWorker } from '@/components/fertirriego/RegistroServiceWorker'
import { guardarCache, leerCache, leerEstado, mensajeError, MSG_SIN_SENAL, type EstadoLabores } from '@/lib/labores/labores'
import { agruparLotes, planDeLote, resumenLote, validarSiembras, type LoteTurno, type RegistroLabor } from '@/lib/labores/laboresPura'
import { descartarRechazado, enviarCola, pendientes as leerPendientes, rechazados as leerRechazados, type PendienteLabor, type RechazadoLabor } from '@/lib/labores/cola'
import { ListaLotes } from './ListaLotes'
import { ResumenLabores } from './ResumenLabores'
import { CronogramaLote } from './CronogramaLote'

export interface PuedeLabores { ver: boolean; registrar: boolean; anular: boolean; corregir: boolean; eliminarCompleto: boolean }

const RUTAS_SW = ['/labores-culturales']

export function PantallaLabores({ puede, usuarioId }: { puede: PuedeLabores; usuarioId: string }) {
  const [base, setEstado] = useState<EstadoLabores | null>(null)
  const [espera, setEspera] = useState<PendienteLabor[]>([])
  const [rechazados, setRechazados] = useState<RechazadoLabor[]>([])
  const [sublotes, setSublotes] = useMemoria<boolean>('labores:sublotes', false)
  const [error, setError] = useState<string | null>(null)
  const [clave, setClave] = useState('')   // siempre se abre en la lista de lotes (no en el último lote visto)
  const [vista, setVista] = useMemoria<'lotes' | 'resumen'>('labores:vista', 'lotes')
  const { aviso, mostrar } = useAvisoFlotante()

  const leerCola = useCallback(() => { setEspera(leerPendientes(usuarioId)); setRechazados(leerRechazados(usuarioId)) }, [usuarioId])

  const cargar = useCallback(async () => {
    setError(null)
    try {
      await enviarCola(usuarioId)   // primero lo que quedó esperando señal; si no hay señal, queda y se sigue con lo guardado
      leerCola()
      const nuevo = await leerEstado()
      setEstado(nuevo); guardarCache(usuarioId, nuevo)
    } catch (e) {
      // Con algo ya a la vista (lo guardado) no se tapa la pantalla con un error: se avisa y se sigue con lo último bueno
      setError(mensajeError(e))
    }
  }, [usuarioId, leerCola])

  useEffect(() => {
    // AL INSTANTE: primero lo último que se vio (guardado en el teléfono), después se actualiza en silencio
    const t = setTimeout(() => {
      const guardado = leerCache(usuarioId)
      if (guardado) setEstado(guardado)
      leerCola()
      cargar()
    }, 0)
    let ultima = Date.now()
    const alVolver = () => { ultima = Date.now(); cargar() }
    const alEnfocar = () => { if (document.visibilityState === 'visible' && Date.now() - ultima > 30_000) alVolver() }
    window.addEventListener('online', alVolver)
    document.addEventListener('visibilitychange', alEnfocar)
    return () => { clearTimeout(t); window.removeEventListener('online', alVolver); document.removeEventListener('visibilitychange', alEnfocar) }
  }, [cargar, usuarioId, leerCola])

  // Lo registrado sin señal se ve ya en el cronograma (marcado «sin enviar») y se suma al avance
  const estado = useMemo<EstadoLabores | null>(() => {
    if (!base) return null
    const ya = new Set(base.registros.map((r) => r.id))
    const locales: RegistroLabor[] = espera.filter((p) => !ya.has(p.id)).map((p) => ({
      ...p.datos, nota: p.datos.nota ?? null, puede_anular: false, puede_corregir: false, puede_eliminar: false, pendiente: true,
    }))
    return { ...base, lotes: agruparLotes(validarSiembras(base.lotes, base.temporada_inicio, base.temporada_fin), sublotes), registros: [...locales, ...base.registros] }
  }, [base, espera, sublotes])

  const hoy = estado?.hoy ?? hoyIso()
  const llave = (l: LoteTurno) => l.clave ?? `${l.lote}|${l.ciclo ?? ''}`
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
      <EncabezadoModulo titulo="Labores culturales" icono="tractor" subtitulo={lote ? tituloLote(lote, sublotes) : 'Qué toca hacer en cada lote'} />

      {error && (
        <div className="flex flex-col gap-2" data-error>
          <Alerta tono={estado ? 'ambar' : 'rojo'}>
            {!estado ? (error === MSG_SIN_SENAL ? 'Sin señal y todavía no hay nada guardado en este teléfono. Abre esta pantalla una vez con señal.' : error)
              : error === MSG_SIN_SENAL ? 'Sin señal. Ves lo último guardado; lo que registres se envía solo cuando vuelva la señal.' : `${error} Estás viendo lo último guardado.`}
          </Alerta>
          <Boton type="button" variante="secundario" className="self-start" onClick={cargar}>Reintentar</Boton>
        </div>
      )}
      {espera.length > 0 && (
        <Alerta tono="azul"><span data-sin-enviar>{espera.length === 1 ? '1 registro espera señal para enviarse.' : `${espera.length} registros esperan señal para enviarse.`} No se pierde nada.</span></Alerta>
      )}
      {rechazados.map((r) => (
        <div key={r.id} className="flex flex-col gap-2" data-rechazado>
          <Alerta tono="rojo">No se pudo guardar un registro del {r.datos.fecha.slice(8, 10)}/{r.datos.fecha.slice(5, 7)} ({r.datos.personas} personas, {r.datos.area_mz} mz): {r.mensaje}</Alerta>
          <Boton type="button" variante="secundario" className="self-start" onClick={() => { descartarRechazado(usuarioId, r.id); leerCola() }}>Entendido</Boton>
        </div>
      ))}
      {!error && !estado && <ListaEsqueleto filas={4} />}

      {estado && !lote && vista === 'lotes' && (
        <label className="flex min-h-11 items-center gap-3 rounded-xl border border-slate-200/80 bg-white px-3 text-base text-slate-800" data-sublotes>
          <input type="checkbox" role="switch" checked={sublotes} onChange={(e) => setSublotes(e.target.checked)} className="h-6 w-6 accent-brand-700" />
          <span className="flex flex-col"><span className="font-semibold">Ver sublotes</span>
            <span className="text-sm text-slate-600">{sublotes ? 'Cada parte del lote por separado.' : 'Apagado: el área de las partes se suma al lote.'}</span></span>
        </label>
      )}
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
        <CronogramaLote lote={lote} estado={estado} hoy={hoy} usuarioId={usuarioId} puede={puede}
          onCambio={(msg) => { mostrar(msg); cargar() }} />
      )}
      <AvisoFlotante aviso={aviso} />
      <RegistroServiceWorker rutas={RUTAS_SW} />
    </div>
  )
}

/** «Gasolina-2 · 1003-090» (con sublotes: más la variedad). Nunca el turno: el turno es del riego. */
export function tituloLote(l: LoteTurno, sublotes: boolean): string {
  return [l.nombre && l.nombre !== l.lote ? l.nombre : null, l.lote, sublotes ? l.variedad : null].filter(Boolean).join(' · ')
}
