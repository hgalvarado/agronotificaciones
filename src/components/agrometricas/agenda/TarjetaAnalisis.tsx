'use client'

/** Una casilla de la agenda: marcar es un toque; quitar lo hecho pide un segundo toque (candado). */

import { cicloCorto, corta, restar, type Item } from '@/lib/agrometricas/agendaPura'
import { hoyIso } from '@/lib/fechas/zona'

export function TarjetaAnalisis({ i, hecho, atrasado, armado, onAlternar, onAbrir }: {
  i: Item; hecho: boolean; atrasado: boolean; armado: boolean; onAlternar: () => void; onAbrir: () => void
}) {
  return (
    <li className={`flex items-stretch rounded-xl border ${hecho ? 'border-slate-200' : atrasado ? 'border-red-600' : 'border-slate-300'}`}>
      <button type="button" role="checkbox" aria-checked={hecho} aria-label={`${i.t.turno} DDT ${i.ddt}`} onClick={onAlternar} className="flex min-h-12 w-11 shrink-0 items-center justify-center">
        <span aria-hidden="true" className={`flex h-6 w-6 items-center justify-center rounded-md border-2 text-base font-bold leading-none ${hecho ? 'border-brand-700 bg-brand-700 text-white' : atrasado ? 'border-red-600' : 'border-slate-400'}`}>
          {armado ? '?' : hecho ? '✓' : ''}
        </span>
      </button>
      <button type="button" onClick={onAbrir} className="min-w-0 flex-1 py-1 pr-1 text-left leading-tight">
        <span className={`block break-words text-[15px] font-semibold ${hecho ? 'text-slate-500' : 'text-slate-900'}`}>{i.t.turno}</span>
        {armado
          ? <span className="block text-[11px] font-bold text-amber-700">Toca otra vez para quitar</span>
          : <span className="block truncate text-[11px] text-slate-500"><span className="text-xs font-bold text-brand-800">DDT {i.ddt}</span> · {cicloCorto(i.t.ciclo)}{i.t.variedad ?? '—'}</span>}
        <span className="block text-[11px] text-slate-600" data-siembra>Siembra {corta(i.t.siembra)} · <span className="whitespace-nowrap">Hoy DDT {restar(hoyIso(), i.t.siembra)}</span></span>
      </button>
      {hecho && <span aria-hidden="true" className="self-center pr-1.5 text-xs">🔒</span>}
    </li>
  )
}
