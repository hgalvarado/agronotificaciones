'use client'

/**
 * Informe gerencial de análisis (papel o PDF): encabezado de la empresa y, por turno, el detalle en vertical
 * (ciclo, turno, área, variedades, responsables), cada DDT con su tabla y notas, y las gráficas al final del tipo.
 */

import { agruparPorTurno } from '@/lib/agrometricas/analisisPuro'
import type { ConfigAnalisis, Muestra } from '@/lib/agrometricas/analisis'
import { BloqueTurno } from './BloqueTurno'

export function InformeAnalisis({ muestras, config, temporada, generado, total }: {
  muestras: Muestra[]; config: ConfigAnalisis; temporada: string; generado: string; total: number
}) {
  const grupos = agruparPorTurno(muestras)
  return (
    <div className="hoja-informe flex flex-col gap-4 rounded-2xl bg-white p-4 print:rounded-none print:p-0" data-informe-analisis>
      <header className="flex flex-col items-center gap-0.5 border-b border-slate-200 pb-3 text-center">
        <p className="text-lg font-bold tracking-wide text-slate-900">Agropecuaria Montelíbano S.A.</p>
        <p className="text-sm text-slate-700">Laboratorio Nutrición Valle | {temporada}</p>
        <p className="text-base font-semibold text-brand-800">Reporte de resultados de análisis</p>
        <p className="text-xs text-slate-500">Generado {generado} · {muestras.length} {muestras.length === 1 ? 'muestra' : 'muestras'}{total > muestras.length ? ` de ${total}` : ''}</p>
      </header>
      {!grupos.length && <p className="text-center text-sm text-slate-500">No hay análisis con estos filtros.</p>}
      {grupos.map((g) => <BloqueTurno key={g.turno_ciclo_id} grupo={g} config={config} impresion />)}
    </div>
  )
}
