'use client'

/**
 * Tablero semanal (sql/246): por semana (lunes a domingo), en qué falla cada estación y cada persona. Lo ven todos: el administrador y quien
 * revisa saldos ven todas las estaciones y personas; el estacionero ve su estación y su propia fila (para saber en qué falla).
 * Indicadores: rechazos por saldo insuficiente, anulaciones, correcciones, diferencias de conteo y (estaciones) días sin registro.
 * Solo lectura; necesita señal.
 */

import { useMemo, useState } from 'react'
import { Alerta, Boton } from '@/components/ui/Primitivos'
import { useLlamadaRpc } from '@/lib/motores/useLlamadaRpc'
import { hoyIso } from '@/lib/fechas/zona'

type FilaEstacion = { id: string; nombre: string; zona: string | null; activa: boolean; registros: number; rechazos: number; anulaciones: number; correcciones: number; dif_conteo: number; dias_sin_registro: number }
type FilaPersona = { perfil_id: string; nombre: string; estaciones: string; registros: number; rechazos: number; anulaciones: number; correcciones: number; dif_conteo: number }
type Tablero = { desde: string; hasta: string; dias_transcurridos: number; es_semana_actual: boolean; ve_todo: boolean; yo: string; estaciones: FilaEstacion[]; personas: FilaPersona[] }

const dia = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-HN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const sumaDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function Dato({ n, texto, malo = true }: { n: number; texto: string; malo?: boolean }) {
  const alerta = malo && n > 0
  return (
    <div className={`flex min-w-0 flex-1 flex-col items-center rounded-xl px-1 py-1.5 text-center ring-1 ring-inset ${alerta ? 'bg-red-50 ring-red-300' : 'bg-white ring-slate-200'}`}>
      <span className={`text-xl font-semibold leading-none ${alerta ? 'text-red-800' : 'text-slate-900'}`}>{n}</span>
      <span className="mt-1 text-[11px] font-semibold leading-tight text-slate-800">{texto}</span>
    </div>
  )
}

export function TableroSemanal() {
  const [semana, setSemana] = useState<string>(() => hoyIso())
  const args = useMemo(() => ({ p_semana: semana }), [semana])
  const { datos, cargando, error, recargar } = useLlamadaRpc<Tablero>('fn_fert_tablero', args)

  return (
    <div className="flex flex-col gap-3" data-tablero-semanal>
      <div className="flex items-center justify-between gap-2">
        <Boton variante="secundario" className="min-h-11" onClick={() => setSemana((s) => sumaDias(s, -7))} aria-label="Semana anterior" data-semana-anterior>‹ Anterior</Boton>
        <div className="min-w-0 text-center">
          <p className="text-base font-semibold text-slate-900">{datos ? `${dia(datos.desde)} al ${dia(datos.hasta)}` : 'Semana'}</p>
          <p className="text-xs text-slate-800">{datos?.es_semana_actual ? 'Esta semana' : 'Semana pasada'}</p>
        </div>
        <Boton variante="secundario" className="min-h-11" disabled={Boolean(datos?.es_semana_actual)} onClick={() => setSemana((s) => sumaDias(s, 7))} aria-label="Semana siguiente" data-semana-siguiente>Siguiente ›</Boton>
      </div>
      {error && <Alerta tono="rojo">{error}</Alerta>}
      {cargando && !datos && <p className="text-sm text-slate-800">Cargando…</p>}
      {datos && (
        <>
          <section className="flex flex-col gap-2" aria-label="Estaciones">
            <h3 className="text-base font-semibold text-slate-900">{datos.ve_todo ? 'Estaciones' : 'Mi estación'}</h3>
            {datos.estaciones.length === 0 && <p className="text-sm text-slate-800">No hay estaciones para mostrar.</p>}
            {datos.estaciones.map((e) => {
              const falla = e.rechazos + e.anulaciones + e.correcciones + e.dif_conteo + e.dias_sin_registro > 0
              return (
                <div key={e.id} className="rounded-2xl border border-slate-300 bg-white p-3" data-tablero-estacion={e.nombre}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="min-w-0 truncate text-base font-semibold text-slate-900">{e.nombre}</p>
                    <span className="shrink-0 text-xs text-slate-800">{e.zona ?? ''}</span>
                  </div>
                  {!e.activa ? (
                    <p className="mt-1 text-sm text-slate-800">Todavía sin registros: no empezó a trabajar.</p>
                  ) : (
                    <>
                      <p className="mt-0.5 text-sm text-slate-800">{falla ? `${e.registros} registro${e.registros === 1 ? '' : 's'} esta semana` : `✓ Todo en orden · ${e.registros} registros`}</p>
                      <div className="mt-2 grid grid-cols-5 gap-1.5">
                        <Dato n={e.rechazos} texto="Sin saldo" />
                        <Dato n={e.anulaciones} texto="Anulados" />
                        <Dato n={e.correcciones} texto="Corregidos" />
                        <Dato n={e.dif_conteo} texto="Dif. conteo" />
                        <Dato n={e.dias_sin_registro} texto="Días sin registro" />
                      </div>
                    </>
                  )}
                </div>
              )
            })}
          </section>
          <section className="flex flex-col gap-2" aria-label="Personas">
            <h3 className="text-base font-semibold text-slate-900">{datos.ve_todo ? 'Personas' : 'Yo'}</h3>
            {datos.personas.length === 0 && <p className="text-sm text-slate-800">Sin movimientos esta semana.</p>}
            {datos.personas.map((p) => (
              <div key={p.perfil_id} className="rounded-2xl border border-slate-300 bg-white p-3" data-tablero-persona={p.nombre}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="min-w-0 truncate text-base font-semibold text-slate-900">{p.nombre}{p.perfil_id === datos.yo ? ' (tú)' : ''}</p>
                  <span className="shrink-0 text-xs text-slate-800">{p.registros} registro{p.registros === 1 ? '' : 's'}</span>
                </div>
                <p className="truncate text-xs text-slate-800">{p.estaciones}</p>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  <Dato n={p.rechazos} texto="Sin saldo" />
                  <Dato n={p.anulaciones} texto="Anulados" />
                  <Dato n={p.correcciones} texto="Corregidos" />
                  <Dato n={p.dif_conteo} texto="Dif. conteo" />
                </div>
              </div>
            ))}
          </section>
          <button type="button" onClick={recargar} className="min-h-11 text-sm font-semibold text-brand-700 underline">Actualizar</button>
        </>
      )}
    </div>
  )
}
