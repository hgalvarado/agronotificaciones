'use client'

/**
 * Gráfica de UN elemento de un turno por DDT, con la franja de referencia (mínimo–máximo de cada DDT).
 * Reutiliza GraficaLinea (SVG puro); punto rojo = fuera de rango.
 */

import { GraficaLinea } from '@/components/agrometricas/GraficaLinea'
import { serieElemento, type MuestraVista, type Rango } from '@/lib/agrometricas/analisisPuro'
import type { Elemento } from '@/lib/agrometricas/analisis'

export function GraficaElemento({ muestras, elemento, tipo, rangos }: {
  muestras: MuestraVista[]; elemento: Elemento; tipo: string; rangos: Rango[]
}) {
  const { puntos, banda } = serieElemento(muestras, elemento.columna, elemento.codigo, tipo, rangos)
  if (!puntos.length) return null
  const unidad = elemento.unidad ?? ''
  return (
    <figure className="flex flex-col gap-1 rounded-xl border border-slate-200/80 bg-white p-2" data-grafica-elemento={elemento.codigo}>
      <figcaption className="text-xs font-semibold text-slate-700">
        {elemento.nombre}{unidad ? <span className="font-normal text-slate-500"> · {unidad}</span> : null}
      </figcaption>
      <GraficaLinea etiqueta={`${elemento.nombre} por DDT`} unidad={unidad} intervalo={banda}
        series={[{ campo: elemento.columna, etiqueta: elemento.nombre, puntos }]} />
    </figure>
  )
}
