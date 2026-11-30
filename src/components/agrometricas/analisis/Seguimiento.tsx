'use client'

/**
 * Seguimiento semanal («Ver»): qué muestras tocan esta semana por turno × tipo × DDT plan, con estado
 * (hecha, pendiente, atrasada). Con «Registrar», tocar una pendiente abre el formulario lleno.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Alerta, Boton, EstadoVacio, ListaEsqueleto, type Tono } from '@/components/ui/Primitivos'
import { BandaLateral, InsigniaSobria } from '@/components/ui/Banda'
import { SelectorMultiple } from '@/components/ui/SelectorMultiple'
import { useMemoria } from '@/lib/memoria/useMemoria'
import { hoyIso, sumarDias } from '@/lib/fechas/zona'
import { lunesDe } from '@/lib/agrometricas/analisisPuro'
import { leerSeguimiento, mensajeError, type FilaSeguimiento } from '@/lib/agrometricas/analisis'
import type { Prefill } from './FormMuestra'

const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const ESTADO: Record<FilaSeguimiento['estado'], { texto: string; tono: Tono; banda: string }> = {
  hecho: { texto: 'Hecha', tono: 'verde', banda: 'bg-emerald-500' },
  pendiente: { texto: 'Pendiente', tono: 'gris', banda: 'bg-slate-300' },
  atrasado: { texto: 'Atrasada', tono: 'rojo', banda: 'bg-red-500' },
}
interface FiltrosSeg { zonas: string[]; tipos: string[]; turnos: string[] }
const VACIOS: FiltrosSeg = { zonas: [], tipos: [], turnos: [] }

export function Seguimiento({ puedeRegistrar, onAbrir }: { puedeRegistrar: boolean; onAbrir: (p: Prefill) => void }) {
  const [lunes, setLunes] = useState(() => lunesDe(hoyIso()))
  const [datos, setDatos] = useState<{ hoy: string; filas: FilaSeguimiento[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [intento, setIntento] = useState(0)
  const [guardados, setFiltros] = useMemoria<FiltrosSeg>('agrometricas:analisis:seguimiento', VACIOS)
  const f: FiltrosSeg = { ...VACIOS, ...guardados }
  const lectura = useRef(0)

  useEffect(() => {
    const mia = ++lectura.current
    const t = setTimeout(async () => {   // bucle-ok: una lectura por cambio de semana o «Reintentar»; sin reintento automático
      setCargando(true); setError(null)
      try {
        const r = await leerSeguimiento(lunes)
        if (mia === lectura.current) setDatos({ hoy: r.hoy, filas: r.filas ?? [] })
      } catch (e) {
        if (mia === lectura.current) setError(mensajeError(e))
      } finally {
        if (mia === lectura.current) setCargando(false)
      }
    }, 0)
    return () => clearTimeout(t)
  }, [lunes, intento])

  const filas = datos?.filas ?? []
  const opciones = useMemo(() => {
    const mapa = (pares: [string, string][]) => [...new Map(pares).entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([valor, etiqueta]) => ({ valor, etiqueta }))
    return {
      zonas: mapa(filas.filter((x) => x.zona_id).map((x) => [x.zona_id as string, x.zona ?? 'Sin zona'])),
      tipos: mapa(filas.map((x) => [x.tipo, x.tipo_nombre])),
      turnos: mapa(filas.map((x) => [x.turno_ciclo_id, x.turno])),
    }
  }, [filas])
  const visibles = filas.filter((x) =>
    (!f.zonas.length || (x.zona_id !== null && f.zonas.includes(x.zona_id)))
    && (!f.tipos.length || f.tipos.includes(x.tipo))
    && (!f.turnos.length || f.turnos.includes(x.turno_ciclo_id)))
  const cuenta = (e: FilaSeguimiento['estado']) => visibles.filter((x) => x.estado === e).length
  const hoy = datos?.hoy ?? hoyIso()
  const poner = (k: keyof FiltrosSeg) => (v: string[]) => setFiltros({ ...f, [k]: v })

  return (
    <div className="flex flex-col gap-3" data-seguimiento>
      <div className="flex items-center justify-between gap-2">
        <Boton type="button" variante="secundario" aria-label="Semana anterior" onClick={() => setLunes((l) => sumarDias(l, -7))} data-semana-anterior>←</Boton>
        <p className="text-center text-sm font-semibold text-slate-800" data-semana={lunes}>Semana {fechaCorta(lunes)} – {fechaCorta(sumarDias(lunes, 6))}</p>
        <Boton type="button" variante="secundario" aria-label="Semana siguiente" onClick={() => setLunes((l) => sumarDias(l, 7))} data-semana-siguiente>→</Boton>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <SelectorMultiple etiqueta="Zona" opciones={opciones.zonas} valores={f.zonas} onCambiar={poner('zonas')} />
        <SelectorMultiple etiqueta="Tipo" opciones={opciones.tipos} valores={f.tipos} onCambiar={poner('tipos')} />
        <SelectorMultiple etiqueta="Turno" opciones={opciones.turnos} valores={f.turnos} onCambiar={poner('turnos')} />
      </div>

      {!cargando && !error && visibles.length > 0 && (
        <div className="flex flex-wrap gap-2 text-sm" data-resumen-seguimiento>
          <InsigniaSobria tono="verde">✓ {cuenta('hecho')} hechas</InsigniaSobria>
          <InsigniaSobria tono="gris">{cuenta('pendiente')} pendientes</InsigniaSobria>
          <InsigniaSobria tono="rojo">! {cuenta('atrasado')} atrasadas</InsigniaSobria>
        </div>
      )}

      {error && (
        <div className="flex flex-col gap-2">
          <Alerta tono="rojo">{error}</Alerta>
          <Boton type="button" variante="secundario" className="self-start" onClick={() => setIntento((n) => n + 1)}>Reintentar</Boton>
        </div>
      )}
      {!error && cargando && <ListaEsqueleto filas={4} />}
      {!error && !cargando && !visibles.length && <EstadoVacio titulo="Nada esta semana" descripcion="No toca ninguna muestra en estos días." />}

      {!error && !cargando && visibles.length > 0 && (
        <ul className="flex flex-col divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white">
          {visibles.map((x) => {
            const e = ESTADO[x.estado]
            const abre = puedeRegistrar && x.puede_registrar && x.estado !== 'hecho'
            const contenido = (
              <>
                <BandaLateral absoluta clase={e.banda} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-slate-900">{x.turno} · {x.tipo_nombre} · DDT {x.ddt_plan}</span>
                  <span className="block truncate text-[13px] text-slate-600">
                    {fechaCorta(x.fecha_plan)} · {x.zona ?? 'Sin zona'}{x.variedad ? ` · ${x.variedad}` : ''}
                    {x.estado === 'hecho' && x.muestra_fecha ? ` · tomada ${fechaCorta(x.muestra_fecha)}` : ''}
                  </span>
                </span>
                <InsigniaSobria tono={e.tono}>{e.texto}</InsigniaSobria>
              </>
            )
            const clase = 'relative flex min-h-14 w-full items-center gap-3 py-2 pl-4 pr-3 text-left'
            const clave = `${x.turno_ciclo_id}|${x.tipo}|${x.ddt_plan}`
            return (
              <li key={clave} data-fila-seguimiento={x.estado}>
                {abre ? (
                  <button type="button" className={`${clase} hover:bg-slate-50`} data-abrir-muestra
                    onClick={() => onAbrir({ turnoId: x.turno_ciclo_id, tipo: x.tipo, fecha: x.fecha_plan < hoy ? x.fecha_plan : hoy })}>
                    {contenido}
                  </button>
                ) : <div className={clase}>{contenido}</div>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
