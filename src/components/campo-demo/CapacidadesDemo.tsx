'use client'

/**
 * Capacidades (demo v2): un TANQUE por solución, lo más lleno primero. Cada tanque dice con palabras y color si hay
 * espacio, casi lleno o lleno, y la respuesta que importa en grande: «Cabe N más».
 */

import { cantidad } from '@/lib/fertirriego/calculos'
import { capacidadesDeEstacion, espacioDisponible, medidorCapacidad, type ZonaCapacidad } from '@/lib/fertirriego/capacidad'
import type { EstadoCampo, Estacion } from '@/lib/fertirriego/tipos'
import { TituloSeccion } from '@/components/campo/kit'

const ZONA: Record<ZonaCapacidad, { relleno: string; pill: string; texto: string; icono: string }> = {
  verde: { relleno: 'bg-emerald-600', pill: 'bg-brand-100 text-slate-900', texto: 'Hay espacio', icono: '✔' },
  amarillo: { relleno: 'bg-amber-500', pill: 'bg-amber-100 text-amber-900', texto: 'Casi lleno', icono: '⚠' },
  rojo: { relleno: 'bg-red-600', pill: 'bg-red-100 text-red-900', texto: 'Lleno', icono: '⛔' },
  gris: { relleno: 'bg-slate-400', pill: 'bg-slate-200 text-slate-800', texto: 'Sin capacidad', icono: '—' },
}

export function CapacidadesDemo({ estado, estacion, saldos }: { estado: EstadoCampo; estacion: Estacion; saldos: Map<string, number> }) {
  const caps = capacidadesDeEstacion(estado.capacidades, estacion.id)
  const nombre = (id: string) => estado.materiales.find((m) => m.id === id)?.descripcion ?? 'Solución'
  const unidad = (id: string) => estado.materiales.find((m) => m.id === id)?.unidad ?? 'L'
  const tanques = [...caps.values()]
    .filter((c) => c.capacidad_base > 0 || c.capacidad > 0)
    .map((c) => {
      const saldo = saldos.get(c.material_id) ?? 0
      const { pct, zona } = medidorCapacidad(saldo, c.capacidad)
      return { c, saldo, pct, zona, espacio: espacioDisponible(c.capacidad, saldo) }
    })
    .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1))
  const criticos = tanques.filter((t) => t.zona === 'rojo' || t.zona === 'amarillo').length

  if (tanques.length === 0) return <p className="rounded-xl bg-white px-4 py-5 text-center text-lg text-slate-700 ring-1 ring-inset ring-slate-300">Esta estación no tiene capacidades publicadas desde AGL.</p>

  return (
    <div className="flex flex-col gap-3" data-demo-capacidades>
      <TituloSeccion texto="Tanques" cuenta={`${tanques.length}`} />
      <p className={`rounded-xl px-3.5 py-2.5 text-base font-bold ring-2 ring-inset ${criticos > 0 ? 'bg-amber-50 text-amber-900 ring-amber-500/60' : 'bg-brand-50 text-slate-900 ring-brand-600/40'}`}>
        {criticos > 0 ? `⚠ ${criticos} tanque${criticos === 1 ? '' : 's'} casi lleno${criticos === 1 ? '' : 's'} o lleno${criticos === 1 ? '' : 's'}` : '✔ Todos los tanques tienen espacio'}
      </p>
      {tanques.map(({ c, saldo, pct, zona, espacio }) => {
        const z = ZONA[zona]
        const prestado = c.cede_a ? `Su tanque llena ${nombre(c.cede_a)}` : c.recibe_de ? `Usa también el tanque de ${nombre(c.recibe_de)}` : null
        return (
          <article key={c.material_id} className="rounded-md border-2 border-dashed border-slate-400 bg-white px-3.5 py-3 shadow-sm" data-tanque={nombre(c.material_id)}>
            <header className="flex items-start justify-between gap-2">
              <h3 className="min-w-0 break-words text-lg font-extrabold uppercase leading-tight tracking-wide text-slate-900">{nombre(c.material_id)}</h3>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-sm font-bold ${z.pill}`}>{z.icono} {z.texto}</span>
            </header>
            <div className="mt-3 flex items-center gap-2">
              <span aria-hidden="true" className="text-xs font-extrabold text-slate-600">VACÍO</span>
              <div className="relative h-9 min-w-0 flex-1 overflow-hidden rounded-lg bg-slate-200 ring-2 ring-inset ring-slate-400" role="meter" aria-label={`${nombre(c.material_id)} ${pct ?? 0} % lleno`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0}>
                {pct !== null && pct > 0 ? <div className={`absolute inset-y-0 left-0 ${z.relleno}`} style={{ width: `${Math.max(pct, 4)}%` }} /> : null}
                {[25, 50, 75].map((m) => <span key={m} aria-hidden="true" className="absolute inset-y-0 w-px bg-white/50" style={{ left: `${m}%` }} />)}
                <span className="absolute inset-0 flex items-center justify-center text-lg font-extrabold text-white [text-shadow:0_1px_2px_rgba(0,0,0,.7)]">{pct === null ? '' : `${pct} %`}</span>
              </div>
              <span aria-hidden="true" className="text-xs font-extrabold text-slate-600">LLENO</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 border-t-2 border-dashed border-slate-300 pt-2.5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Hay</p>
                <p className="text-xl font-extrabold tabular-nums text-slate-900">{cantidad(saldo)} <span className="text-base font-bold text-slate-700">{unidad(c.material_id)}</span></p>
                <p className="text-sm text-slate-700">de {cantidad(c.capacidad)} que caben</p>
              </div>
              <div className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-right">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Puede recibir</p>
                <p className={`text-xl font-extrabold tabular-nums ${espacio === 0 ? 'text-red-700' : 'text-slate-900'}`} data-puede-recibir>
                  {espacio === 0 ? 'Nada' : `${cantidad(espacio ?? 0)} ${unidad(c.material_id)}`}
                </p>
              </div>
            </div>
            {prestado ? <p className="mt-2 text-sm font-semibold text-slate-700">↔ {prestado}</p> : null}
          </article>
        )
      })}
      {estacion.permisos.capacidad ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="min-h-12 rounded-xl bg-white text-base font-bold text-brand-800 ring-2 ring-inset ring-brand-600/50" data-cambiar-capacidad>Cambiar capacidad</button>
          {[...caps.values()].some((c) => c.prestable_con) ? <button type="button" className="min-h-12 rounded-xl bg-white text-base font-bold text-brand-800 ring-2 ring-inset ring-brand-600/50">Prestar tanque</button> : null}
        </div>
      ) : null}
    </div>
  )
}
