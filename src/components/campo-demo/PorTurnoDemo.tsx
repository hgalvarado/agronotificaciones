'use client'

/**
 * «Por turno» (demo): una tarjeta por turno (ciclo en curso primero y abierto); cada DDT con su estado en color,
 * icono y palabra (Aplicado · Toca hoy · Atrasado · Próximo) y «Plan · Aplicó · Falta» en vez de «Var.».
 */

import { useMemo, useState } from 'react'
import { hoyIso } from '@/lib/fechas/zona'
import { cantidad } from '@/lib/fertirriego/calculos'
import { aplicacionesDelTurno, ddtsDelTurno, diasEntre, fechaPlanDe, textoDdt } from '@/lib/fertirriego/ddt'
import type { EstadoCampo, Turno } from '@/lib/fertirriego/tipos'
import { EtiquetaTurno } from '@/components/fertirriego/FichaTurno'
import { datosEjemplo } from './datosEjemplo'

const DIA = new Intl.DateTimeFormat('es-HN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const diaCorto = (iso: string) => DIA.format(new Date(`${iso}T12:00:00Z`))

type Estado = 'aplicado' | 'atrasado' | 'hoy' | 'proximo'
const ESTILO: Record<Estado, { texto: string; clase: string; borde: string; icono: string }> = {
  aplicado: { texto: 'Aplicado', clase: 'bg-brand-100 text-slate-900', borde: 'border-brand-600', icono: '✔' },
  atrasado: { texto: 'Atrasado', clase: 'bg-red-100 text-red-900', borde: 'border-red-600', icono: '⚠' },
  hoy: { texto: 'Toca hoy', clase: 'bg-amber-100 text-amber-900', borde: 'border-amber-500', icono: '●' },
  proximo: { texto: 'Próximo', clase: 'bg-slate-100 text-slate-800', borde: 'border-slate-400', icono: '○' },
}

export function PorTurnoDemo({ estado: estadoReal, turnos: turnosReales, onAplicar }: { estado: EstadoCampo; turnos: Turno[]; onAplicar: (turnoId: string, fechaPlan: string) => void }) {
  const hoy = hoyIso()
  const [ejemplo, setEjemplo] = useState(false)
  const sintetico = useMemo(() => (ejemplo ? datosEjemplo(estadoReal) : null), [ejemplo, estadoReal])
  const estado = sintetico?.estado ?? estadoReal
  const turnos = sintetico?.turnos ?? turnosReales
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({})
  const [conAplicados, setConAplicados] = useState<Record<string, boolean>>({})
  const mat = (id: string) => estado.materiales.find((m) => m.id === id)

  const tarjetas = useMemo(
    () =>
      turnos.map((t) => {
        const ddts = ddtsDelTurno(estado.plan, t.id)
        const apls = aplicacionesDelTurno(estado.aplicaciones, [], t.id, t.fecha_siembra)
        const fechas = new Set(ddts.map((d) => d.fecha))
        const filas = ddts.map((d) => {
          const hechas = apls.filter((a) => fechaPlanDe(a, fechas) === d.fecha)
          const aplicado = new Map<string, number>()
          for (const a of hechas) for (const [m, c] of a.lineas) aplicado.set(m, (aplicado.get(m) ?? 0) + c)
          const est: Estado = hechas.length > 0 ? 'aplicado' : d.fecha < hoy ? 'atrasado' : d.fecha === hoy ? 'hoy' : 'proximo'
          return { d, est, aplicado, atraso: Math.max(0, diasEntre(d.fecha, hoy)) }
        })
        return { t, filas }
      }),
    [estado.plan, estado.aplicaciones, turnos, hoy]
  )

  const interruptor = (
    <button type="button" aria-pressed={ejemplo} onClick={() => setEjemplo((v) => !v)} className={`min-h-12 rounded-xl px-3 text-base font-bold ring-2 ring-inset ${ejemplo ? 'bg-amber-100 text-amber-900 ring-amber-500' : 'bg-white text-slate-800 ring-slate-300'}`} data-datos-ejemplo>
      {ejemplo ? '✓ Datos de ejemplo (4 turnos, ~12 DDT cada uno)' : 'Ver con datos de ejemplo (volumen real)'}
    </button>
  )
  if (tarjetas.length === 0) return <div className="flex flex-col gap-3">{interruptor}<p className="rounded-xl bg-white px-3.5 py-3 text-base text-slate-600 ring-1 ring-inset ring-slate-200">Esta estación no tiene turnos activos.</p></div>

  return (
    <div className="flex flex-col gap-3" data-demo-por-turno>
      {interruptor}
      {tarjetas.map(({ t, filas }, idx) => {
        const abierto = abiertos[t.id] ?? idx === 0
        const cuenta = (e: Estado) => filas.filter((f) => f.est === e).length
        const verAplicados = conAplicados[t.id] ?? false
        const visibles = filas.filter((f) => verAplicados || f.est !== 'aplicado')
        return (
          <section key={t.id} className="rounded-2xl bg-white shadow-sm ring-1 ring-inset ring-slate-300" data-turno-tarjeta={t.turno}>
            <button type="button" onClick={() => setAbiertos((a) => ({ ...a, [t.id]: !abierto }))} aria-expanded={abierto} className="flex min-h-16 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left">
              <span className="min-w-0">
                <span className="block text-lg font-bold text-slate-900"><EtiquetaTurno turno={t} siembra /></span>
                <span className="mt-1 flex flex-wrap gap-1.5 text-sm font-bold">
                  {cuenta('atrasado') > 0 && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-red-900">⚠ {cuenta('atrasado')} atrasados</span>}
                  {cuenta('hoy') > 0 && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-900">● {cuenta('hoy')} hoy</span>}
                  {cuenta('proximo') > 0 && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-800">○ {cuenta('proximo')} próximos</span>}
                  {cuenta('aplicado') > 0 && <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-slate-900">✔ {cuenta('aplicado')} aplicados</span>}
                </span>
              </span>
              <span className="shrink-0 text-xl font-bold text-brand-800" aria-hidden="true">{abierto ? '▴' : '▾'}</span>
            </button>
            {abierto ? (
              <div className="flex flex-col gap-2.5 border-t border-slate-200 bg-slate-100 p-2.5">
                {visibles.length === 0 ? <p className="px-1 py-2 text-base text-slate-700">Sin DDT pendientes en este turno.</p> : null}
                {visibles.map(({ d, est, aplicado, atraso }) => {
                  const e = ESTILO[est]
                  return (
                    <div key={d.fecha} className={`flex flex-col gap-2 rounded-xl border-l-4 bg-white px-3 py-2.5 ring-1 ring-inset ring-slate-200 ${e.borde}`} data-ddt-fila={d.ddt}>
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-bold text-slate-900">DDT {textoDdt(d.ddt)}</span>
                        <span className="text-base text-slate-700">{diaCorto(d.fecha)}</span>
                        <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${e.clase}`}>
                          {e.icono} {est === 'atrasado' ? `Atrasado ${atraso} ${atraso === 1 ? 'día' : 'días'}` : e.texto}
                        </span>
                      </p>
                      <ul className="flex flex-col gap-1">
                        {[...d.productos.entries()].map(([m, plan]) => {
                          const hecho = aplicado.get(m) ?? 0
                          const falta = Math.max(0, Math.round((plan - hecho) * 100) / 100)
                          return (
                            <li key={m} className="text-base text-slate-900">
                              <span className="font-semibold">{mat(m)?.descripcion ?? 'Producto'}</span>
                              <span className="block text-sm text-slate-700">
                                Plan {cantidad(plan)} · Aplicó {cantidad(hecho)} · <span className={falta > 0 && est !== 'proximo' ? 'font-bold text-red-800' : ''}>Falta {cantidad(falta)}</span> {mat(m)?.unidad}
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => onAplicar(t.id, d.fecha)} className="min-h-12 flex-1 rounded-xl bg-brand-700 text-base font-bold text-white hover:bg-brand-800" data-aplicar-ddt>
                          {est === 'aplicado' ? 'Aplicar de nuevo' : 'Aplicar'}
                        </button>
                        <button type="button" onClick={() => onAplicar(t.id, d.fecha)} className="min-h-12 flex-1 rounded-xl bg-white text-base font-bold text-brand-800 ring-2 ring-inset ring-brand-600/50 hover:bg-brand-50">
                          Horas de riego
                        </button>
                      </div>
                    </div>
                  )
                })}
                {cuenta('aplicado') > 0 ? (
                  <button type="button" onClick={() => setConAplicados((a) => ({ ...a, [t.id]: !verAplicados }))} className="min-h-12 rounded-xl bg-white text-base font-semibold text-brand-800 ring-1 ring-inset ring-brand-300">
                    {verAplicados ? 'Ocultar los ya aplicados' : `Ver los ${cuenta('aplicado')} ya aplicados`}
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}
