'use client'

/**
 * «Por turno»: por turno (el ciclo en curso abierto), una HOJA tipo ticket por DDT del plan con: DDT plan / DDT real, fecha
 * plan / fecha real, «Hecho por», la tabla Producto · Plan · Real · Var (lo pendiente de enviar cuenta en lo real y se
 * marca), el reporte de horas y los botones Aplicar / Horas. Las aplicaciones extra (o viejas sin DDT del plan) van en su
 * propia hoja. El estado (Aplicado · Toca hoy · Atrasado · Próximo · Extra) va con color, icono y palabra.
 * Piloto 1, punto 7 / rediseño 2026-12-13.
 */

import { useEffect, useState } from 'react'
import { hoyIso } from '@/lib/fechas/zona'
import { cantidad } from '@/lib/fertirriego/calculos'
import { nombrePersona } from '@/lib/fertirriego/bitacora'
import { aplicacionesDelTurno, ddtsDelTurno, diasEntre, tarjetasDelTurno, textoDdt, type ProductoTarjeta, type TarjetaDdt } from '@/lib/fertirriego/ddt'
import { VENTANA_PENDIENTES_DIAS } from '@/lib/fertirriego/cumplimiento'
import { ordenarTurnos, tonoDeCiclo } from '@/lib/fertirriego/fichaTurno'
import { Segmentos } from '@/components/campo/kit'
import type { EstadoCampo, Estacion, Material, Operacion, Persona } from '@/lib/fertirriego/tipos'
import { EtiquetaTurno } from './FichaTurno'
import { puedeRegistrar } from './MarcoRegistro'
import { useModoAcceso } from '@/lib/campo/modoAcceso'

const DIA = new Intl.DateTimeFormat('es-HN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
const dia = (iso: string) => DIA.format(new Date(`${iso}T12:00:00Z`))
const HORA = new Intl.DateTimeFormat('es-HN', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Tegucigalpa' })

type Est = 'aplicado' | 'atrasado' | 'viejo' | 'hoy' | 'proximo' | 'extra'
const ESTILO: Record<Est, { texto: string; clase: string; borde: string; icono: string }> = {
  aplicado: { texto: 'Aplicado', clase: 'bg-brand-100 text-slate-900', borde: 'border-brand-600', icono: '✔' },
  atrasado: { texto: 'Atrasado', clase: 'bg-red-100 text-red-900', borde: 'border-red-600', icono: '⚠' },
  viejo: { texto: 'Sin aplicar', clase: 'bg-red-50 text-red-900', borde: 'border-red-400', icono: '⚠' },
  hoy: { texto: 'Toca hoy', clase: 'bg-amber-100 text-amber-900', borde: 'border-amber-500', icono: '●' },
  proximo: { texto: 'Próximo', clase: 'bg-slate-100 text-slate-800', borde: 'border-slate-400', icono: '○' },
  extra: { texto: 'Extra', clase: 'bg-orange-100 text-orange-900', borde: 'border-orange-500', icono: '＋' },
}

/** Variación dentro del ±5 % del plan = bien (verde con ▲▼); fuera = rojo; sin plan = gris. */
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

export function VistaTurnos({
  estado,
  cola,
  estacion,
  yo,
  onAplicar,
  onHoras,
  cargarTurno,
  turnosCargando = [],
  erroresTurno = {},
}: {
  estado: EstadoCampo
  cola: Operacion[]
  estacion: Estacion
  /** Quien mira: sin la estación a su cargo (ni «registrar por otro») no puede Aplicar ni registrar Horas. */
  yo: Persona
  /** eleccion: `plan:AAAA-MM-DD` (DDT de la tarjeta) o `extra`. */
  onAplicar: (turnoId: string, fecha: string, eleccion?: string) => void
  onHoras: (turnoId: string, fecha: string) => void
  /** 232: el plan y las aplicaciones de un turno bajan completos al abrirlo (el teléfono solo trae los últimos 14 días y hasta hoy+14 de todos). */
  cargarTurno?: (turnoId: string) => void
  turnosCargando?: string[]
  erroresTurno?: Record<string, string>
}) {
  const hoy = hoyIso()
  const turnos = ordenarTurnos(estado.turnos.filter((t) => t.estacion_id === estacion.id), hoy)
  const modoAcceso = useModoAcceso()
  const regla = puedeRegistrar(estacion, yo, modoAcceso)
  const [sel, setSel] = useState<string>('')
  const idSel = (turnos.find((x) => x.id === sel) ?? turnos[0])?.id ?? ''
  const cargandoTurno = turnosCargando.includes(idSel)
  const errorTurno = erroresTurno[idSel] ?? null
  useEffect(() => {
    if (idSel) cargarTurno?.(idSel)
    // bucle-ok: una sola petición por turno elegido (cargarTurno no repite si ya está o si falló)
  }, [idSel, cargarTurno])
  // Orden: lo nuevo primero (por defecto) o lo viejo primero. Vista: las últimas 3 y las próximas 3, o todo.
  const [orden, setOrden] = useState<'nuevo' | 'viejo'>('nuevo')
  const [vista, setVista] = useState<'recientes' | 'todo'>('recientes')
  const material = (id: string): Material | undefined => estado.materiales.find((m) => m.id === id)

  if (turnos.length === 0) {
    return <p className="rounded-xl bg-white px-4 py-6 text-center text-lg text-slate-700 ring-1 ring-inset ring-slate-300">La estación no tiene turnos activos publicados desde AGL.</p>
  }

  // «Atrasado» = lo mismo que cuenta el botón «Atrasados» de Bodega (plan de los últimos días); más viejo = «Sin aplicar»
  const estadoDe = (c: TarjetaDdt): Est =>
    c.tipo === 'extra' ? 'extra' : c.aplicaciones.length > 0 ? 'aplicado' : c.fecha < hoy ? (diasEntre(c.fecha, hoy) <= VENTANA_PENDIENTES_DIAS ? 'atrasado' : 'viejo') : c.fecha === hoy ? 'hoy' : 'proximo'

  const turnoSel = turnos.find((x) => x.id === sel) ?? turnos[0]
  /** Cuántos DDT atrasados tiene un turno (para la marca roja de su pestaña). */
  const atrasadosDe = (id: string, siembra: string | null) =>
    tarjetasDelTurno(ddtsDelTurno(estado.plan, id), aplicacionesDelTurno(estado.aplicaciones, cola, id, siembra)).filter((c) => c.tipo === 'plan' && c.aplicaciones.length === 0 && c.fecha < hoy && diasEntre(c.fecha, hoy) <= VENTANA_PENDIENTES_DIAS).length

  return (
    <div className="flex flex-col gap-3" data-vista-turnos>
      {/* Los turnos como PESTAÑAS: cambiar de uno a otro es un toque */}
      {turnos.length > 1 && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Turnos" data-pestanas-turnos>
          {turnos.map((t) => {
            const activo = t.id === turnoSel.id
            const atr = atrasadosDe(t.id, t.fecha_siembra)
            const tono = tonoDeCiclo(t.ciclo)
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={activo}
                data-pestana-turno={t.turno}
                onClick={() => setSel(t.id)}
                className={`relative min-h-14 shrink-0 rounded-t-xl border-b-4 px-3.5 py-1.5 text-left ${activo ? 'border-brand-600 bg-white shadow-sm ring-1 ring-inset ring-slate-300' : 'border-transparent bg-slate-200 text-slate-700 hover:bg-slate-100'}`}
              >
                <span className="block whitespace-nowrap text-base font-extrabold text-slate-900">{t.turno}</span>
                <span className={`block whitespace-nowrap text-xs font-bold ${tono === 'violeta' ? 'text-violet-800' : tono === 'azul' ? 'text-sky-800' : 'text-slate-700'}`}>{t.ciclo ?? 'sin ciclo'}</span>
                {atr > 0 && <span className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-extrabold text-white" aria-label={`${atr} atrasados`}>{atr}</span>}
              </button>
            )
          })}
        </div>
      )}
      {cargandoTurno && <p role="status" className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700" data-cargando-turno>Cargando el plan completo del turno…</p>}
      {!cargandoTurno && errorTurno && (
        <p role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" data-error-turno>
          {errorTurno}
          <button type="button" className="min-h-11 rounded-lg px-3 font-semibold underline" onClick={() => cargarTurno?.(idSel)} data-reintentar-turno>Reintentar</button>
        </p>
      )}
      <div className="grid grid-cols-1 gap-2" data-controles-turnos>
        <Segmentos etiqueta="Qué hojas ver" valor={vista} onCambiar={setVista} opciones={[['recientes', 'Últimas 3 · próximas 3'], ['todo', 'Todo']]} data="vista" />
        <Segmentos etiqueta="Orden" valor={orden} onCambiar={setOrden} opciones={[['nuevo', '↓ Nuevo a viejo'], ['viejo', '↑ Viejo a nuevo']]} data="orden" />
      </div>
      {[turnoSel].map((t) => {
        const tarjetas = tarjetasDelTurno(ddtsDelTurno(estado.plan, t.id), aplicacionesDelTurno(estado.aplicaciones, cola, t.id, t.fecha_siembra))
        const horasDe = (fechas: string[], fecha: string) => estado.bitacora_riego.find((b) => b.turno_ciclo_id === t.id && (fechas.includes(b.fecha) || b.fecha === fecha)) ?? null
        const abierto = true
        // «Últimas 3 · próximas 3»: las 3 hojas más recientes de hoy hacia atrás (sean aplicadas, de hoy, atrasadas o extra) + las
        // 3 próximas. Lo que queda fuera se avisa abajo (sobre todo los atrasados viejos) con un botón para ver todo.
        const pasadas = tarjetas.filter((c) => c.fecha <= hoy).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 3)
        const futuras = tarjetas.filter((c) => c.fecha > hoy).sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(0, 3)
        const elegidas = vista === 'todo' ? tarjetas : [...new Set([...pasadas, ...futuras])]
        const ocultas = tarjetas.length - elegidas.length
        const atrasadosOcultos = tarjetas.filter((c) => estadoDe(c) === 'atrasado' && !elegidas.includes(c)).length
        const visibles = [...elegidas].sort((a, b) => (orden === 'nuevo' ? b.fecha.localeCompare(a.fecha) : a.fecha.localeCompare(b.fecha)))
        const cuenta = (e: Est) => tarjetas.filter((c) => estadoDe(c) === e).length
        /** Fertilizantes (los del análisis) primero; después por nombre. */
        const ordenarProductos = (ps: ProductoTarjeta[]) =>
          [...ps].sort((a, b) => Number(Boolean(material(b.material_id)?.analisis)) - Number(Boolean(material(a.material_id)?.analisis)) || (material(a.material_id)?.descripcion ?? '').localeCompare(material(b.material_id)?.descripcion ?? '', 'es'))
        return (
          <section key={t.id} className="rounded-2xl bg-white shadow-sm ring-1 ring-inset ring-slate-300" data-turno={t.turno}>
            <div className="flex min-h-16 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left">
              <span className="min-w-0">
                <span className="block text-lg font-bold text-slate-900"><EtiquetaTurno turno={t} siembra /></span>
                <span className="block text-sm text-slate-700">{t.area_mz ? `${cantidad(t.area_mz)} mz` : ''}{t.orden_sap ? ` · orden ${t.orden_sap}` : ''}</span>
                <span className="mt-1 flex flex-wrap items-center gap-1.5 text-sm font-bold">
                  {cuenta('atrasado') > 0 && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-red-900">⚠ {cuenta('atrasado')} atrasados</span>}
                  {cuenta('hoy') > 0 && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-900">● {cuenta('hoy')} hoy</span>}
                  <span className="text-sm font-semibold text-slate-700">
                    {[cuenta('viejo') > 0 ? `${cuenta('viejo')} sin aplicar viejos` : '', cuenta('proximo') > 0 ? `${cuenta('proximo')} próximos` : '', cuenta('aplicado') > 0 ? `${cuenta('aplicado')} aplicados` : '', cuenta('extra') > 0 ? `${cuenta('extra')} extra` : ''].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </span>
            </div>
            {abierto && (
              <div className="grid grid-cols-1 items-start gap-3 border-t border-slate-200 bg-slate-100 p-2.5 lg:grid-cols-2">
                {visibles.length === 0 && <p className="px-1 py-2 text-base text-slate-700 lg:col-span-2">Este turno no tiene hojas todavía (ni plan ni aplicaciones).</p>}
                {vista === 'recientes' && ocultas > 0 && (
                  <button type="button" onClick={() => setVista('todo')} className={`min-h-12 rounded-xl px-3 text-base font-bold lg:col-span-2 ring-2 ring-inset ${atrasadosOcultos > 0 ? 'bg-red-50 text-red-900 ring-red-400' : 'bg-white text-brand-800 ring-brand-600/50'}`} data-ver-ocultas>
                    {atrasadosOcultos > 0 ? `⚠ ${atrasadosOcultos} atrasado${atrasadosOcultos === 1 ? '' : 's'} más viejo${atrasadosOcultos === 1 ? '' : 's'} · ` : ''}Ver {ocultas} hojas más (todo el ciclo)
                  </button>
                )}
                {visibles.map((c) => {
                  const est = estadoDe(c)
                  const e = ESTILO[est]
                  const fechaHoras = c.fechasReales[0] ?? c.fecha
                  const horas = horasDe(c.fechasReales, c.fecha)
                  const atraso = Math.max(0, diasEntre(c.fecha, hoy))
                  // «Hecho por»: quién aplicó cada registro de esta hoja (y su segundo participante)
                  const hechoPor = c.aplicaciones.map((a) => {
                    const raw = estado.aplicaciones.find((x) => x.id === a.id)
                    const nombres = a.pendiente ? yo.nombre : [nombrePersona(estado, raw?.ejecutor_id), nombrePersona(estado, raw?.ejecutor2_id)].filter(Boolean).join(' y ')
                    return { nombres: nombres || 'Sin nombre', hora: raw?.fecha_hora ? HORA.format(new Date(raw.fecha_hora)) : '', pendiente: a.pendiente }
                  })
                  const hayPlan = c.tipo === 'plan'
                  const todosOk = c.productos.length > 0 && c.productos.every((p) => p.plan <= 0 || Math.abs(p.variacion) / p.plan <= 0.05)
                  const hayHoras = horas && (horas.horas_riego !== null || horas.horas_fertilizacion !== null || horas.ppm_cloro_cabezal != null || horas.ppm_cloro_campo != null || horas.pct_fertilizacion != null)
                  return (
                    <article key={c.clave} className={`rounded-md border-2 border-dashed bg-white px-3.5 py-3 shadow-sm ${e.borde}`} data-dia-turno={c.fecha} data-tarjeta-ddt={c.tipo === 'extra' ? 'extra' : c.ddtPlan}>
                      <header className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xl font-extrabold uppercase tracking-wide text-slate-900">{hayPlan ? `DDT ${textoDdt(c.ddtPlan)}` : c.declarada ? 'Extra' : 'Sin DDT del plan'}</h3>
                        <span className={`rounded-full px-3 py-1 text-sm font-bold ${e.clase}`}>{e.icono} {est === 'atrasado' ? `Atrasado ${atraso} ${atraso === 1 ? 'día' : 'días'}` : est === 'viejo' ? `Sin aplicar (${atraso} días)` : e.texto}</span>
                      </header>

                      <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-t-2 border-dashed border-slate-300 pt-2.5">
                        <Dato etiqueta="DDT plan" valor={hayPlan ? textoDdt(c.ddtPlan) : '—'} />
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
                                {h.pendiente ? <span className="ml-auto shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-900">por enviar</span> : null}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {c.productos.length > 0 && (
                        <div className="mt-2.5 border-t-2 border-dashed border-slate-300 pt-2" data-tabla-productos>
                          <div className="grid grid-cols-[1fr_3.4rem_3.4rem_3.8rem] gap-x-1 pb-1 text-xs font-extrabold uppercase tracking-wide text-slate-600">
                            <span>Producto</span>
                            <span className="text-right">{hayPlan ? 'Plan' : ''}</span>
                            <span className="text-right">Real</span>
                            <span className="text-right">{hayPlan ? 'Var' : ''}</span>
                          </div>
                          {ordenarProductos(c.productos).map((p) => {
                            const v = tonoVar(p)
                            return (
                              <div key={p.material_id} className="grid grid-cols-[1fr_3.4rem_3.4rem_3.8rem] items-baseline gap-x-1 border-b border-dotted border-slate-300 py-1.5 last:border-b-0" data-producto-tarjeta={material(p.material_id)?.codigo}>
                                <span className="min-w-0 break-words text-base font-semibold leading-tight text-slate-900">
                                  {material(p.material_id)?.descripcion ?? '—'}
                                  <span className="ml-1 text-xs font-medium text-slate-600">{material(p.material_id)?.unidad}</span>
                                  {p.pendiente > 0 && <span className="block text-xs font-bold text-sky-800">({cantidad(p.pendiente)} por enviar)</span>}
                                </span>
                                <span className="text-right text-base tabular-nums text-slate-700">{hayPlan ? cantidad(p.plan) : ''}</span>
                                <span className="text-right text-base font-extrabold tabular-nums text-slate-900">{cantidad(p.real + p.pendiente)}</span>
                                <span className={`text-right text-base font-extrabold tabular-nums ${v.clase}`}>{hayPlan ? `${v.flecha}${p.variacion > 0 ? '+' : ''}${cantidad(p.variacion)}` : ''}</span>
                              </div>
                            )
                          })}
                          {hayPlan && c.aplicaciones.length > 0 && (
                            <p className={`mt-1.5 rounded-lg px-2.5 py-1.5 text-center text-sm font-bold ${todosOk ? 'bg-brand-100 text-slate-900' : 'bg-red-100 text-red-900'}`}>{todosOk ? '✔ Cumple el plan (±5 %)' : '⚠ Se aleja del plan'}</p>
                          )}
                        </div>
                      )}

                      <div className="mt-2.5 border-t-2 border-dashed border-slate-300 pt-2.5" data-reporte-horas>
                        <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Reporte de horas</p>
                        {hayHoras && horas ? (
                          <dl className="mt-1 grid grid-cols-3 gap-2 text-center">
                            {[
                              ['Fertiliz.', horas.horas_fertilizacion != null ? `${horas.horas_fertilizacion} h` : '—'],
                              ['Riego', horas.horas_riego != null ? `${horas.horas_riego} h` : '—'],
                              ['% fert.', horas.pct_fertilizacion != null ? `${horas.pct_fertilizacion}%` : '—'],
                              ['Cloro cabezal', horas.ppm_cloro_cabezal != null ? `${horas.ppm_cloro_cabezal} ppm` : '—'],
                              ['Cloro campo', horas.ppm_cloro_campo != null ? `${horas.ppm_cloro_campo} ppm` : '—'],
                              ['Horario', horas.hora_inicio && horas.hora_fin ? `${horas.hora_inicio.slice(11, 16) || horas.hora_inicio}–${horas.hora_fin.slice(11, 16) || horas.hora_fin}` : '—'],
                            ].map(([k, val]) => (
                              <div key={k} className="rounded-lg bg-slate-100 px-1 py-1.5">
                                <dt className="text-[11px] font-bold uppercase leading-tight text-slate-600">{k}</dt>
                                <dd className="text-base font-extrabold text-slate-900">{val}</dd>
                              </div>
                            ))}
                          </dl>
                        ) : (
                          <p className="text-base text-slate-600">Sin horas registradas</p>
                        )}
                      </div>
                      {c.aplicaciones.some((a) => a.pendiente) && <p className="mt-2 text-sm font-bold text-sky-800">Hay aplicaciones por enviar (cuentan en lo real).</p>}

                      {/* Aplicar y Horas grandes (para el dedo) en TODAS las hojas. Una hoja futura abre con hoy como día
                          (no se registra en el futuro) y su DDT ya elegido. */}
                      {estacion.permisos.aplicar && (
                        <div className="mt-3 grid grid-cols-2 gap-2" data-acciones-tarjeta>
                          <button
                            type="button"
                            disabled={!regla.si}
                            onClick={() => onAplicar(t.id, hayPlan ? (c.fecha <= hoy ? c.fecha : hoy) : (c.fechasReales[0] ?? hoy), hayPlan ? `plan:${c.fecha}` : 'extra')}
                            className="min-h-12 rounded-xl bg-brand-700 text-base font-bold text-white hover:bg-brand-800 disabled:opacity-50"
                            data-aplicar-dia
                          >
                            {est === 'aplicado' ? 'Aplicar de nuevo' : 'Aplicar'}
                          </button>
                          <button
                            type="button"
                            disabled={!regla.si}
                            onClick={() => onHoras(t.id, fechaHoras <= hoy ? fechaHoras : hoy)}
                            className="min-h-12 rounded-xl bg-white text-base font-bold text-brand-800 ring-2 ring-inset ring-brand-600/50 hover:bg-brand-50 disabled:opacity-50"
                            data-horas-dia
                          >
                            {hayHoras ? 'Cambiar horas' : 'Anotar horas'}
                          </button>
                          {!regla.si && (
                            <p className="col-span-2 text-sm font-medium text-amber-900" data-sin-estacion-asignada>
                              {regla.motivo}
                            </p>
                          )}
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
