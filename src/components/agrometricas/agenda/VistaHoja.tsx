'use client'

/** La hoja: turnos hacia abajo y DDT hacia la derecha, como su Excel. */

import { Fragment, useState } from 'react'
import { EstadoVacio } from '@/components/ui/Primitivos'
import { cicloCorto, corta, porTurno, restar, type EstadoItem, type Item } from '@/lib/agrometricas/agendaPura'
import { hoyIso } from '@/lib/fechas/zona'
import type { Acciones } from './tipos'

const CELDA: Record<EstadoItem, string> = {
  hecho: 'border-brand-700 bg-brand-700 text-white', atrasado: 'border-2 border-red-600 text-red-600 font-bold', hoy: 'border-2 border-amber-500 text-amber-700 font-bold',
  pronto: 'border-2 border-dashed border-brand-600 text-brand-800 font-semibold', despues: 'border-slate-200 text-slate-500', antes: 'border-slate-200 text-slate-400',
}

export function VistaHoja({ items, buscando, acciones }: { items: Item[]; buscando: boolean; acciones: Acciones }) {
  const [soloCerca, setSoloCerca] = useState(true)
  const ddts = [...new Set(items.map((i) => i.ddt))].sort((a, b) => a - b)
  const mapa = new Map<string, Item[]>()
  for (const i of items) mapa.set(i.t.id, [...(mapa.get(i.t.id) ?? []), i])
  const cercano = (xs: Item[]) => xs.some((i) => ['atrasado', 'hoy', 'pronto'].includes(acciones.estadoDe(i)))
  const filas = [...mapa.values()].filter((xs) => !soloCerca || buscando || cercano(xs)).sort((a, b) => porTurno(a[0], b[0]))
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        {([[true, 'Solo lo cercano'], [false, 'Todos los turnos']] as [boolean, string][]).map(([v, texto]) => (
          <button key={texto} type="button" aria-pressed={soloCerca === v} onClick={() => setSoloCerca(v)}
            className={`min-h-11 rounded-lg text-sm font-semibold ${soloCerca === v ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600'}`}>{texto}</button>
        ))}
      </div>
      <p className="flex flex-wrap gap-x-3 text-xs text-slate-600">
        <span>✓ hecho (2 toques para quitar)</span><span className="text-red-600">▢ atrasado</span><span className="text-amber-700">▢ hoy</span><span className="text-brand-800">┆ en 2 días</span>
      </p>
      <div className="-mx-2 rounded-xl border border-slate-200 bg-white">
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="text-xs text-slate-600">
              <th className="sticky top-16 z-20 w-[5.4rem] border-b border-slate-300 bg-white px-1 py-1.5 text-left font-semibold">Turno · DDT</th>
              {ddts.map((d) => <th key={d} className="sticky top-16 z-20 border-b border-slate-300 bg-white py-1.5 text-sm font-bold text-slate-900">{d}</th>)}
            </tr>
          </thead>
          <tbody>
            {filas.map((xs, k) => (
              <Fragment key={xs[0].t.id}>
                {(k === 0 || filas[k - 1][0].t.zona !== xs[0].t.zona) && (
                  <tr><th colSpan={ddts.length + 1} className="border-t border-slate-200 px-1 pt-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">{xs[0].t.zona}</th></tr>
                )}
                <tr className="border-t border-slate-100">
                  <th className="px-1 py-0.5 text-left">
                    <button type="button" onClick={() => acciones.abrir(xs.find((i) => acciones.estadoDe(i) !== 'hecho') ?? xs[0])} className="block min-h-11 w-full text-left leading-tight">
                      <span className="block break-words text-[13px] font-semibold text-slate-900">{xs[0].t.turno}</span>
                      <span className="block truncate text-[10px] font-normal text-slate-500">{cicloCorto(xs[0].t.ciclo)}{xs[0].t.variedad}</span>
                      <span className="block text-[10px] font-normal text-slate-600" data-siembra>Siembra {corta(xs[0].t.siembra)}</span>
                      <span className="block text-[10px] font-bold text-brand-800">Hoy DDT {restar(hoyIso(), xs[0].t.siembra)}</span>
                    </button>
                  </th>
                  {ddts.map((d) => {
                    const i = xs.find((x) => x.ddt === d)
                    if (!i) return <td key={d} />
                    const e = acciones.estadoDe(i)
                    return (
                      <td key={d} className="p-px">
                        <button type="button" onClick={() => (e === 'despues' ? acciones.abrir(i) : acciones.alternar(i))} aria-label={`${i.t.turno} DDT ${i.ddt}, ${corta(i.fecha)}: ${e}`}
                          className={`flex h-11 w-full items-center justify-center rounded-md border text-[10px] tabular-nums ${CELDA[e]}`}>
                          {acciones.armado === i.clave ? <span className="text-base font-bold">?</span>
                            : e === 'hecho' ? <span className="flex flex-col items-center leading-none"><span className="text-base">✓</span><span aria-hidden="true" className="text-[8px]">🔒</span></span>
                            : corta(i.fecha)}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {!filas.length && <EstadoVacio titulo="Nada cercano" descripcion="Toca «Todos los turnos»." />}
    </div>
  )
}
