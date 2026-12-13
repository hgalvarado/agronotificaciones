'use client'

/**
 * DEMO de la interfaz nueva de Campo (solo desarrollo; no guarda nada). Datos reales de la estación vía `useCampo`:
 * lo que se ve es lo que ve el estacionero, con el kit K1–K10 aplicado.
 */

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { useEstacionElegida } from '@/lib/campo/estacionElegida'
import { hoyIso } from '@/lib/fechas/zona'
import { cantidad, planDelDia, saldosLocales } from '@/lib/fertirriego/calculos'
import { ordenarTurnos } from '@/lib/fertirriego/fichaTurno'
import { useCampo } from '@/lib/fertirriego/useCampo'
import { EtiquetaTurno } from '@/components/fertirriego/FichaTurno'
import { IconChevronRight } from '@/components/ui/Icons'
import { AplicarDemo } from './AplicarDemo'
import { BarraContexto, BarraEstado, TituloSeccion, EstadoEnvio, IcoAplicar, IcoContar, IcoDevolver, IcoRecibir, Mosaico, type ItemEstado } from '@/components/campo/kit'
import { RecibirDemo } from './RecibirDemo'
import { PorTurnoDemo } from './PorTurnoDemo'
import { TrasladosDemo } from './TrasladosDemo'
import { BitacoraDemo } from './BitacoraDemo'
import { CapacidadesDemo } from './CapacidadesDemo'

type Pantalla = { tipo: 'inicio' } | { tipo: 'recibir' } | { tipo: 'aplicar'; turno?: string; fechaPlan?: string }
type Pestana = 'estacion' | 'turnos' | 'bitacora' | 'relevos' | 'traslados' | 'capacidades'
const PESTANAS: [Pestana, string][] = [['estacion', 'Bodega'], ['turnos', 'Por turno'], ['bitacora', 'Bitácora'], ['relevos', 'Relevos'], ['traslados', 'Traslados'], ['capacidades', 'Capacidades']]

export function DemoCampo({ usuarioId }: { usuarioId: string }) {
  const campo = useCampo(usuarioId)
  const estado = campo.estado
  const { estacionId, elegirEstacion } = useEstacionElegida(usuarioId)
  const [pantalla, setPantalla] = useState<Pantalla>({ tipo: 'inicio' })
  const [pestana, setPestana] = useState<Pestana>('estacion')
  const hoy = hoyIso()

  const estaciones = estado?.estaciones ?? []
  const estacion = estaciones.find((e) => e.id === estacionId) ?? estaciones[0] ?? null

  const saldos = useMemo(() => (estado && estacion ? saldosLocales(estado, campo.cola, estacion.id) : new Map<string, number>()), [estado, estacion, campo.cola])
  const turnos = useMemo(() => (estado && estacion ? ordenarTurnos(estado.turnos.filter((t) => t.estacion_id === estacion.id && t.activo !== false), hoy) : []), [estado, estacion, hoy])
  const hoyToca = useMemo(
    () => (estado ? turnos.map((t) => ({ t, plan: planDelDia(estado.plan, t.id, hoy) })).filter((x) => x.plan.size > 0) : []),
    [estado, turnos, hoy]
  )
  const material = (id: string) => estado?.materiales.find((m) => m.id === id)

  const items: ItemEstado[] = []
  if (estado && estacion) {
    const neg = [...saldos.values()].filter((v) => v < 0).length
    if (neg > 0) items.push({ texto: `${neg} producto${neg === 1 ? '' : 's'} en negativo: falta contar`, tono: 'rojo' })
    if (campo.rechazos.length > 0) items.push({ texto: `${campo.rechazos.length} registro${campo.rechazos.length === 1 ? '' : 's'} rechazado${campo.rechazos.length === 1 ? '' : 's'}`, tono: 'rojo' })
  }

  const banner = (
    <div className="-mx-3 bg-amber-100 px-3 py-1.5 text-center text-xs font-semibold text-amber-900" data-demo-banner>
      DEMO · con datos reales de la estación · lo que registres aquí NO se guarda
    </div>
  )

  if (!estado || !estacion) {
    return (
      <>
        {banner}
        <p className="mt-6 text-center text-base text-slate-600">{campo.cargando ? 'Cargando la estación…' : 'No hay una estación para mostrar.'}</p>
      </>
    )
  }

  const volver = () => setPantalla({ tipo: 'inicio' })
  if (pantalla.tipo === 'recibir') return <>{banner}<RecibirDemo estado={estado} estacion={estacion} saldos={saldos} turnos={turnos} onSalir={volver} /></>
  if (pantalla.tipo === 'aplicar') return <>{banner}<AplicarDemo estado={estado} estacion={estacion} saldos={saldos} turnos={turnos} turnoInicial={pantalla.turno} fechaPlanInicial={pantalla.fechaPlan} onSalir={volver} /></>

  const enBodega = [...saldos.entries()]
    .map(([id, v]) => ({ id, v, m: material(id) }))
    .filter((x) => x.m && Math.abs(x.v) > 0.0001)
    .sort((a, b) => (a.m?.descripcion ?? '').localeCompare(b.m?.descripcion ?? ''))

  const selector =
    estaciones.length > 1 ? (
      <select
        aria-label="Estación"
        value={estacion.id}
        onChange={(e) => elegirEstacion(e.target.value)}
        className="-ml-1 w-full truncate rounded-lg bg-transparent py-0.5 pr-6 text-base font-semibold text-slate-900"
      >
        {estaciones.map((e) => (
          <option key={e.id} value={e.id}>
            {e.nombre}
          </option>
        ))}
      </select>
    ) : undefined

  return (
    <>
      {banner}
      <BarraContexto modulo="Fertirriego" estacion={estacion.nombre} selector={selector} derecha={<EstadoEnvio porEnviar={campo.cola.length} enLinea={campo.conexion === 'en_linea'} />} />
      <BarraEstado items={items} />

      <div className="grid grid-cols-3 gap-2" role="tablist" data-pestanas>
        {PESTANAS.map(([k, n]) => (
          <button key={k} type="button" role="tab" aria-selected={pestana === k} data-pestana={k} onClick={() => setPestana(k)} className={`min-h-14 rounded-xl px-2 text-base font-bold leading-tight ring-2 ring-inset ${pestana === k ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300 hover:ring-brand-500'}`}>
            {n}
          </button>
        ))}
      </div>

      {pestana === 'turnos' ? <PorTurnoDemo estado={estado} turnos={turnos} onAplicar={(t, f) => setPantalla({ tipo: 'aplicar', turno: t, fechaPlan: f })} /> : null}
      {pestana === 'traslados' ? <TrasladosDemo estado={estado} estacion={estacion} saldos={saldos} /> : null}
      {pestana === 'bitacora' ? <BitacoraDemo estado={estado} estacion={estacion} /> : null}
      {pestana === 'capacidades' ? <CapacidadesDemo estado={estado} estacion={estacion} saldos={saldos} /> : null}
      {pestana === 'relevos' ? (
        <div className="rounded-xl bg-white px-4 py-5 text-center ring-1 ring-inset ring-slate-300">
          <p className="text-lg font-bold text-slate-900">{PESTANAS.find(([k]) => k === pestana)?.[1]}</p>
          <p className="mt-1 text-base text-slate-700">Esta pestaña se rediseña después. En la demo todavía no está.</p>
          <Link href="/fertirriego" className="mt-3 inline-flex min-h-12 items-center rounded-xl px-4 text-base font-bold text-brand-800 ring-2 ring-inset ring-brand-600/50">Ver la pantalla actual</Link>
        </div>
      ) : null}

      {pestana === 'estacion' ? (
      <>

      <div className="grid grid-cols-2 gap-3" data-k="acciones">
        <Mosaico principal icono={<IcoRecibir />} texto="Recibir" ayuda="Llegó producto" onClick={() => setPantalla({ tipo: 'recibir' })} />
        <Mosaico principal icono={<IcoAplicar />} texto="Aplicar" ayuda="Echar al tanque" onClick={() => setPantalla({ tipo: 'aplicar' })} />
        <Mosaico icono={<IcoContar />} texto="Contar" ayuda="Revisar saldos" onClick={() => undefined} />
        <Mosaico icono={<IcoDevolver />} texto="Devolver" ayuda="A la bodega" onClick={() => undefined} />
      </div>

      <section aria-labelledby="hoy-toca" className="flex flex-col gap-2" data-k="hoy-toca">
        <TituloSeccion id="hoy-toca" texto="Hoy toca" />
        {hoyToca.length === 0 ? (
          <p className="rounded-xl bg-white px-3.5 py-3 text-base text-slate-600 ring-1 ring-inset ring-slate-200">Hoy no hay plan para tus turnos.</p>
        ) : (
          hoyToca.map(({ t, plan }) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setPantalla({ tipo: 'aplicar', turno: t.id })}
              className="flex min-h-16 items-center gap-3 rounded-xl bg-white px-3.5 py-2.5 text-left ring-1 ring-inset ring-slate-200 hover:ring-brand-400"
              data-hoy-turno={t.turno}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold text-slate-900">
                  <EtiquetaTurno turno={t} />
                </span>
                <span className="block truncate text-sm text-slate-600">
                  {[...plan.entries()].map(([m, c]) => `${material(m)?.descripcion ?? '—'} ${cantidad(c)} ${material(m)?.unidad ?? ''}`).join(' · ')}
                </span>
              </span>
              <IconChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
            </button>
          ))
        )}
      </section>

      <section aria-labelledby="en-bodega" className="flex flex-col gap-2" data-k="bodega">
        <TituloSeccion id="en-bodega" texto="En bodega" cuenta={`${enBodega.length} productos`} />
        <ul className="flex flex-col gap-1.5">
          {enBodega.map(({ id, v, m }) => (
            <li key={id} className="flex min-h-11 items-center justify-between gap-3 rounded-lg bg-white px-3 py-1 ring-1 ring-inset ring-slate-200">
              <span className="min-w-0 text-[15px] font-medium leading-tight text-slate-900">{m?.descripcion ?? m?.codigo}</span>
              <span className={`shrink-0 text-xl font-semibold ${v < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                {cantidad(v)} <span className="text-sm font-medium text-slate-500">{m?.unidad}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="mas" className="flex flex-col gap-2" data-k="mas">
        <TituloSeccion id="mas" texto="Más" />
        <div className="grid grid-cols-2 gap-2">
          {['Envases', 'Por turno', 'Bitácora', 'Relevos', 'Traslados', 'Capacidades'].map((n) => (
            <Link key={n} href="/fertirriego" className="flex min-h-12 items-center justify-center rounded-xl bg-white text-base font-semibold text-slate-700 ring-1 ring-inset ring-slate-200 hover:ring-brand-400">
              {n}
            </Link>
          ))}
        </div>
        <p className="text-center text-xs text-slate-500">En la demo estas abren la pantalla actual.</p>
      </section>
      </>
      ) : null}
    </>
  )
}
