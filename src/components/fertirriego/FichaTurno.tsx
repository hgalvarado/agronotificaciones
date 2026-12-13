'use client'

/**
 * Ficha de turno con ciclo (proyecto «Campo: ciclos y UX»): el mismo código de turno existe en Ciclo 1 y en Ciclo 2.
 * `FichaTurno` = botón para ELEGIR un turno (código grande + insignia del ciclo con su color + siembra);
 * `EtiquetaTurno` = el mismo dato en una línea, para títulos y listas. Reglas en lib/fertirriego/fichaTurno.ts.
 */

import { Insignia } from '@/components/ui/Primitivos'
import { diaMes, textoCiclo, tonoDeCiclo } from '@/lib/fertirriego/fichaTurno'
import type { Turno } from '@/lib/fertirriego/tipos'

type Dato = Pick<Turno, 'turno' | 'ciclo' | 'fecha_siembra'>

/** «T1002-T36 [Ciclo 2]» en una línea. */
export function EtiquetaTurno({ turno, siembra = false }: { turno: Dato; siembra?: boolean }) {
  const s = diaMes(turno.fecha_siembra)
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" data-etiqueta-turno={turno.turno}>
      <span>{turno.turno}</span>
      <Insignia tono={tonoDeCiclo(turno.ciclo)}>{textoCiclo(turno.ciclo)}</Insignia>
      {siembra && s ? <span className="text-xs font-normal text-slate-500">siembra {s}</span> : null}
    </span>
  )
}

/** Botón para elegir un turno (uno o varios). `marcado` = elegido. */
export function FichaTurno({ turno, marcado, onClick, conMarca = false }: { turno: Dato; marcado: boolean; onClick: () => void; conMarca?: boolean }) {
  const s = diaMes(turno.fecha_siembra)
  return (
    <button
      type="button"
      aria-pressed={marcado}
      data-turno-chip={turno.turno}
      data-ciclo={textoCiclo(turno.ciclo)}
      onClick={onClick}
      className={`flex min-h-14 min-w-[7.5rem] flex-col items-start gap-1 rounded-xl px-3.5 py-2 text-left ring-1 ring-inset transition-colors ${
        marcado ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300'
      }`}
    >
      <span className="text-sm font-semibold">
        {conMarca && marcado ? '✓ ' : ''}
        {turno.turno}
      </span>
      <span className="flex items-center gap-1.5 text-xs">
        <Insignia tono={tonoDeCiclo(turno.ciclo)}>{textoCiclo(turno.ciclo)}</Insignia>
        {s ? <span className={marcado ? 'text-white/90' : 'text-slate-500'}>siembra {s}</span> : null}
      </span>
    </button>
  )
}
