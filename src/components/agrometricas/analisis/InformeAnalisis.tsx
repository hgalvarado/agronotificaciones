'use client'

/**
 * Informe gerencial de análisis (papel o PDF), con la línea visual del Reporte Gerencial de Trasplante de AGL:
 * encabezado con franja verde arriba y línea marino abajo, nombre de la empresa en serif, «GRUPO AGROLÍBANO» espaciado,
 * título en verde; cada turno en hoja nueva (el mismo BloqueTurno de la pantalla) y pie con ondas. Meta: 1 hoja por turno.
 */

import { agruparPorTurno } from '@/lib/agrometricas/analisisPuro'
import type { ConfigAnalisis, Muestra } from '@/lib/agrometricas/analisis'
import { BloqueTurno } from './BloqueTurno'

export function InformeAnalisis({ muestras, config, temporada, generado, total }: {
  muestras: Muestra[]; config: ConfigAnalisis; temporada: string; generado: string; total: number
}) {
  const grupos = agruparPorTurno(muestras)
  return (
    <div className="hoja-informe flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 print:gap-2 print:rounded-none print:border-0 print:p-0" data-informe-analisis>
      <header className="encabezado-informe flex flex-col items-center gap-0.5 border-b-[3px] border-t-[7px] border-b-slate-800 border-t-brand-700 pb-2 pt-2.5 text-center">
        <p className="font-display text-2xl font-semibold tracking-tight text-slate-900">Agropecuaria Montelíbano S.A.</p>
        <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-slate-700">Grupo Agrolíbano · Laboratorio Nutrición Valle</p>
        <p className="mt-1 font-display text-lg font-semibold text-brand-700">Reporte de resultados de análisis · Extractor y savia</p>
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-600">
          <span className="text-slate-900">{/^(sin|temporada)/i.test(temporada) ? temporada : `Temporada ${temporada}`}</span>
          {' · '}{grupos.length} {grupos.length === 1 ? 'turno' : 'turnos'} · {muestras.length} {muestras.length === 1 ? 'muestra' : 'muestras'}{total > muestras.length ? ` de ${total}` : ''} · Generado {generado}
        </p>
      </header>
      {!grupos.length && <p className="text-center text-sm text-slate-500">No hay análisis con estos filtros.</p>}
      {grupos.map((g, i) => <BloqueTurno key={g.turno_ciclo_id} grupo={g} config={config} impresion numero={i + 1} />)}
    </div>
  )
}
