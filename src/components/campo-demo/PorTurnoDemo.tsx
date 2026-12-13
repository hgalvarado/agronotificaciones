'use client'

/**
 * «Por turno» (demo v2): una HOJA tipo ticket por DDT con todo lo que ya tiene la app: DDT plan / DDT real, fecha plan /
 * fecha real, «Hecho por», tabla Producto · Plan · Real · Var, reporte de horas, y las aplicaciones EXTRA en su propia
 * hoja. El estado (Aplicado · Toca hoy · Atrasado · Próximo) va con color, icono y palabra.
 */

import { useMemo, useState } from 'react'
import { hoyIso, sumarDias } from '@/lib/fechas/zona'
import { cantidad } from '@/lib/fertirriego/calculos'
import { nombrePersona } from '@/lib/fertirriego/bitacora'
import { aplicacionesDelTurno, ddtsDelTurno, diasEntre, tarjetasDelTurno, textoDdt, type ProductoTarjeta, type TarjetaDdt } from '@/lib/fertirriego/ddt'
import type { BitacoraRiego, EstadoCampo, Turno } from '@/lib/fertirriego/tipos'
import { EtiquetaTurno } from '@/components/fertirriego/FichaTurno'
import { datosEjemplo } from './datosEjemplo'

const DIA = new Intl.DateTimeFormat('es-HN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const dia = (iso: string) => DIA.format(new Date(`${iso}T12:00:00Z`))
const HORA = new Intl.DateTimeFormat('es-HN', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Tegucigalpa' })

type Est = 'aplicado' | 'atrasado' | 'hoy' | 'proximo' | 'extra'
const ESTILO: Record<Est, { texto: string; clase: string; borde: string; icono: string }> = {
  aplicado: { texto: 'Aplicado', clase: 'bg-brand-100 text-slate-900', borde: 'border-brand-600', icono: '✔' },
  atrasado: { texto: 'Atrasado', clase: 'bg-red-100 text-red-900', borde: 'border-red-600', icono: '⚠' },
  hoy: { texto: 'Toca hoy', clase: 'bg-amber-100 text-amber-900', borde: 'border-amber-500', icono: '●' },
  proximo: { texto: 'Próximo', clase: 'bg-slate-100 text-slate-800', borde: 'border-slate-400', icono: '○' },
  extra: { texto: 'Extra', clase: 'bg-orange-100 text-orange-900', borde: 'border-orange-500', icono: '＋' },
}

/** Variación dentro del ±5 % del plan = bien (verde); fuera = ámbar/rojo; sin plan = gris. */
function tonoVar(p: ProductoTarjeta): { clase: string; flecha: string } {
  if (p.plan <= 0) return { clase: 'text-slate-700', flecha: '' }
  if (p.real + p.pendiente === 0) return { clase: 'text-slate-500', flecha: '' }
  const ok = Math.abs(p.variacion) / p.plan <= 0.05
  return { clase: ok ? 'text-brand-800' : 'text-red-700', flecha: p.variacion > 0 ? '▲' : p.variacion < 0 ? '▼' : '' }
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-bold uppercase tracking-wide text-slate-600">{etiqueta}</dt>
      <dd className="break-words text-base font-bold text-slate-900">{valor}</dd>
    </div>
  )
}

export function PorTurnoDemo({ estado: estadoReal, turnos: turnosReales, onAplicar }: { estado: EstadoCampo; turnos: Turno[]; onAplicar: (turnoId: string, fechaPlan: string) => void }) {
  const hoy = hoyIso()
  const [ejemplo, setEjemplo] = useState(false)
  const sintetico = useMemo(() => (ejemplo ? datosEjemplo(estadoReal) : null), [ejemplo, estadoReal])
  const estado = sintetico?.estado ?? estadoReal
  const turnos = sintetico?.turnos ?? turnosReales
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({})
  const [todo, setTodo] = useState<Record<string, boolean>>({})
  const mat = (id: string) => estado.materiales.find((m) => m.id === id)
  const desde = sumarDias(hoy, -14)
  const hasta = sumarDias(hoy, 3)

  const hojas = useMemo(
    () =>
      turnos.map((t) => {
        const apls = aplicacionesDelTurno(estado.aplicaciones, [], t.id, t.fecha_siembra)
        const tarjetas = tarjetasDelTurno(ddtsDelTurno(estado.plan, t.id), apls)
        return { t, tarjetas }
      }),
    [estado.plan, estado.aplicaciones, turnos]
  )

  const estadoDe = (c: TarjetaDdt): Est => (c.tipo === 'extra' ? 'extra' : c.aplicaciones.length > 0 ? 'aplicado' : c.fecha < hoy ? 'atrasado' : c.fecha === hoy ? 'hoy' : 'proximo')
  const horasDe = (turnoId: string, fechas: string[], fecha: string): BitacoraRiego | null =>
    estado.bitacora_riego.find((b) => b.turno_ciclo_id === turnoId && (fechas.includes(b.fecha) || b.fecha === fecha)) ?? null

  const interruptor = (
    <button type="button" aria-pressed={ejemplo} onClick={() => setEjemplo((v) => !v)} className={`min-h-12 rounded-xl px-3 text-base font-bold ring-2 ring-inset ${ejemplo ? 'bg-amber-100 text-amber-900 ring-amber-500' : 'bg-white text-slate-800 ring-slate-300'}`} data-datos-ejemplo>
      {ejemplo ? '✓ Datos de ejemplo (4 turnos, ~12 DDT, extras y horas)' : 'Ver con datos de ejemplo (volumen real)'}
    </button>
  )
  if (hojas.length === 0) return <div className="flex flex-col gap-3">{interruptor}<p className="rounded-xl bg-white px-3.5 py-3 text-base text-slate-600 ring-1 ring-inset ring-slate-200">Esta estación no tiene turnos activos.</p></div>

  return (
    <div className="flex flex-col gap-3" data-demo-por-turno>
      {interruptor}
      {hojas.map(({ t, tarjetas }, idx) => {
        const abierto = abiertos[t.id] ?? idx === 0
        const verTodo = todo[t.id] ?? false
        const enVentana = (c: TarjetaDdt) => verTodo || (c.fecha >= desde && c.fecha <= hasta) || (c.tipo === 'plan' && c.aplicaciones.length === 0 && c.fecha < hoy) || c.fechasReales.some((f) => f >= desde && f <= hasta)
        const visibles = tarjetas.filter(enVentana).sort((a, b) => {
          const ra = estadoDe(a) === 'aplicado' || a.tipo === 'extra' ? 1 : 0
          const rb = estadoDe(b) === 'aplicado' || b.tipo === 'extra' ? 1 : 0
          return ra - rb || (ra ? b.fecha.localeCompare(a.fecha) : a.fecha.localeCompare(b.fecha))
        })
        const cuenta = (e: Est) => tarjetas.filter((c) => estadoDe(c) === e).length
        return (
          <section key={t.id} className="rounded-2xl bg-white shadow-sm ring-1 ring-inset ring-slate-300" data-turno-tarjeta={t.turno}>
            <button type="button" onClick={() => setAbiertos((a) => ({ ...a, [t.id]: !abierto }))} aria-expanded={abierto} className="flex min-h-16 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left">
              <span className="min-w-0">
                <span className="block text-lg font-bold text-slate-900"><EtiquetaTurno turno={t} siembra /></span>
                <span className="block text-sm text-slate-700">{t.area_mz ? `${cantidad(t.area_mz)} mz` : ''}{t.orden_sap ? ` · orden ${t.orden_sap}` : ''}</span>
                <span className="mt-1 flex flex-wrap gap-1.5 text-sm font-bold">
                  {cuenta('atrasado') > 0 && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-red-900">⚠ {cuenta('atrasado')} atrasados</span>}
                  {cuenta('hoy') > 0 && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-900">● {cuenta('hoy')} hoy</span>}
                  {cuenta('proximo') > 0 && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-800">○ {cuenta('proximo')} próximos</span>}
                  {cuenta('aplicado') > 0 && <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-slate-900">✔ {cuenta('aplicado')} aplicados</span>}
                  {cuenta('extra') > 0 && <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-orange-900">＋ {cuenta('extra')} extra</span>}
                </span>
              </span>
              <span className="shrink-0 text-xl font-bold text-brand-800" aria-hidden="true">{abierto ? '▴' : '▾'}</span>
            </button>
            {abierto ? (
              <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-100 p-2.5">
                {visibles.length === 0 ? <p className="px-1 py-2 text-base text-slate-700">Sin hojas en estos días.</p> : null}
                {visibles.map((c) => {
                  const est = estadoDe(c)
                  const e = ESTILO[est]
                  const fechaHoras = c.fechasReales[0] ?? c.fecha
                  const horas = horasDe(t.id, c.fechasReales, c.fecha)
                  const atraso = Math.max(0, diasEntre(c.fecha, hoy))
                  // «Hecho por»: quien registró cada aplicación de esta hoja (y su segundo participante)
                  const hechoPor = c.aplicaciones.map((a) => {
                    const raw = estado.aplicaciones.find((x) => x.id === a.id)
                    const nombres = [nombrePersona(estado, raw?.ejecutor_id), nombrePersona(estado, raw?.ejecutor2_id)].filter(Boolean).join(' y ')
                    return { nombres: nombres || 'Sin nombre', hora: raw?.fecha_hora ? HORA.format(new Date(raw.fecha_hora)) : '', pendiente: a.pendiente }
                  })
                  const todosOk = c.productos.length > 0 && c.productos.every((p) => p.plan <= 0 || Math.abs(p.variacion) / p.plan <= 0.05)
                  return (
                    <article key={c.clave} className={`rounded-md border-2 border-dashed bg-white px-3.5 py-3 shadow-sm ${e.borde}`} data-ddt-fila={c.ddtPlan ?? 'extra'} data-tarjeta-ddt={c.tipo === 'extra' ? 'extra' : c.ddtPlan}>
                      <header className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xl font-extrabold uppercase tracking-wide text-slate-900">{c.tipo === 'extra' ? (c.declarada ? 'Extra' : 'Sin DDT del plan') : `DDT ${textoDdt(c.ddtPlan)}`}</h3>
                        <span className={`rounded-full px-3 py-1 text-sm font-bold ${e.clase}`}>
                          {e.icono} {est === 'atrasado' ? `Atrasado ${atraso} ${atraso === 1 ? 'día' : 'días'}` : e.texto}
                        </span>
                      </header>

                      <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-t-2 border-dashed border-slate-300 pt-2.5">
                        <Dato etiqueta="DDT plan" valor={c.tipo === 'plan' ? textoDdt(c.ddtPlan) : '—'} />
                        <Dato etiqueta="DDT real" valor={c.ddtsReales.length ? c.ddtsReales.map(textoDdt).join(', ') : '—'} />
                        <Dato etiqueta="Fecha plan" valor={c.fechaPlan ? dia(c.fechaPlan) : '—'} />
                        <Dato etiqueta="Fecha real" valor={c.fechasReales.length ? c.fechasReales.map(dia).join(', ') : 'sin aplicar'} />
                      </dl>

                      <div className="mt-2.5 border-t-2 border-dashed border-slate-300 pt-2.5">
                        <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Hecho por</p>
                        {hechoPor.length === 0 ? (
                          <p className="text-base text-slate-600">Nadie todavía</p>
                        ) : (
                          <ul className="flex flex-col gap-1">
                            {hechoPor.map((h, i) => (
                              <li key={i} className="flex items-center gap-2 text-base font-bold text-slate-900">
                                <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-extrabold">{h.nombres.slice(0, 1).toUpperCase()}</span>
                                <span className="min-w-0 break-words">{h.nombres}</span>
                                {h.hora ? <span className="ml-auto shrink-0 text-sm font-semibold text-slate-700">{h.hora}</span> : null}
                                {h.pendiente ? <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-900">por enviar</span> : null}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {c.productos.length > 0 ? (
                        <div className="mt-2.5 border-t-2 border-dashed border-slate-300 pt-2" data-tabla-productos>
                          <div className="grid grid-cols-[1fr_3.4rem_3.4rem_3.8rem] gap-x-1 pb-1 text-xs font-extrabold uppercase tracking-wide text-slate-600">
                            <span>Producto</span>
                            <span className="text-right">{c.tipo === 'plan' ? 'Plan' : ''}</span>
                            <span className="text-right">Real</span>
                            <span className="text-right">{c.tipo === 'plan' ? 'Var' : ''}</span>
                          </div>
                          {c.productos.map((p) => {
                            const v = tonoVar(p)
                            const real = p.real + p.pendiente
                            return (
                              <div key={p.material_id} className="grid grid-cols-[1fr_3.4rem_3.4rem_3.8rem] items-baseline gap-x-1 border-b border-dotted border-slate-300 py-1.5 last:border-b-0" data-producto-tarjeta={mat(p.material_id)?.codigo}>
                                <span className="min-w-0 break-words text-base font-semibold leading-tight text-slate-900">
                                  {mat(p.material_id)?.descripcion ?? '—'}
                                  <span className="ml-1 text-xs font-medium text-slate-600">{mat(p.material_id)?.unidad}</span>
                                </span>
                                <span className="text-right text-base tabular-nums text-slate-700">{c.tipo === 'plan' ? cantidad(p.plan) : ''}</span>
                                <span className="text-right text-base font-extrabold tabular-nums text-slate-900">{cantidad(real)}</span>
                                <span className={`text-right text-base font-extrabold tabular-nums ${v.clase}`}>{c.tipo === 'plan' ? `${v.flecha}${p.variacion > 0 ? '+' : ''}${cantidad(p.variacion)}` : ''}</span>
                              </div>
                            )
                          })}
                          {c.tipo === 'plan' && c.aplicaciones.length > 0 ? (
                            <p className={`mt-1.5 rounded-lg px-2.5 py-1.5 text-center text-sm font-bold ${todosOk ? 'bg-brand-100 text-slate-900' : 'bg-red-100 text-red-900'}`}>{todosOk ? '✔ Cumple el plan (±5 %)' : '⚠ Se aleja del plan'}</p>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="mt-2.5 border-t-2 border-dashed border-slate-300 pt-2.5" data-reporte-horas>
                        <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Reporte de horas</p>
                        {horas && (horas.horas_riego !== null || horas.horas_fertilizacion !== null || horas.pct_fertilizacion != null || horas.ppm_cloro_cabezal != null || horas.ppm_cloro_campo != null) ? (
                          <dl className="mt-1 grid grid-cols-3 gap-2 text-center">
                            {[
                              ['Fertiliz.', horas.horas_fertilizacion != null ? `${horas.horas_fertilizacion} h` : '—'],
                              ['Riego', horas.horas_riego != null ? `${horas.horas_riego} h` : '—'],
                              ['% fert.', horas.pct_fertilizacion != null ? `${horas.pct_fertilizacion}%` : '—'],
                              ['Cloro cabezal', horas.ppm_cloro_cabezal != null ? `${horas.ppm_cloro_cabezal} ppm` : '—'],
                              ['Cloro campo', horas.ppm_cloro_campo != null ? `${horas.ppm_cloro_campo} ppm` : '—'],
                              ['Horario', horas.hora_inicio && horas.hora_fin ? `${horas.hora_inicio.slice(11, 16) || horas.hora_inicio}–${horas.hora_fin.slice(11, 16) || horas.hora_fin}` : '—'],
                            ].map(([k, v]) => (
                              <div key={k} className="rounded-lg bg-slate-100 px-1 py-1.5">
                                <dt className="text-[11px] font-bold uppercase leading-tight text-slate-600">{k}</dt>
                                <dd className="text-base font-extrabold text-slate-900">{v}</dd>
                              </div>
                            ))}
                          </dl>
                        ) : (
                          <p className="text-base text-slate-600">Sin horas registradas</p>
                        )}
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => onAplicar(t.id, c.fecha)} className="min-h-12 rounded-xl bg-brand-700 text-base font-bold text-white hover:bg-brand-800" data-aplicar-ddt>
                          {est === 'aplicado' ? 'Aplicar de nuevo' : 'Aplicar'}
                        </button>
                        <button type="button" onClick={() => onAplicar(t.id, c.fecha)} className="min-h-12 rounded-xl bg-white text-base font-bold text-brand-800 ring-2 ring-inset ring-brand-600/50 hover:bg-brand-50" data-fecha-horas={fechaHoras}>
                          {horas ? 'Cambiar horas' : 'Anotar horas'}
                        </button>
                      </div>
                    </article>
                  )
                })}
                <button type="button" onClick={() => setTodo((a) => ({ ...a, [t.id]: !verTodo }))} aria-pressed={verTodo} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-white text-base font-bold text-brand-800 ring-2 ring-inset ring-brand-600/50 hover:bg-brand-50">
                  <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 7v5l3 2" /></svg>
                  {verTodo ? 'Solo las últimas 2 semanas' : 'Todo el ciclo'}
                </button>
              </div>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}
