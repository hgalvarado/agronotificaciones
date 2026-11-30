/**
 * Semáforo de un resultado: icono + texto (nunca solo color). Dentro ✓ verde, bajo ↓ ámbar, alto ↑ rojo,
 * sin referencia gris. «No medido» no se dibuja.
 */

import type { Tono } from '@/components/ui/Primitivos'
import { InsigniaSobria } from '@/components/ui/Banda'
import { textoDesviacion, type Evaluacion } from '@/lib/agrometricas/analisisPuro'

const ESTILO: Record<string, { tono: Tono; icono: string }> = {
  dentro: { tono: 'verde', icono: '✓' },
  bajo: { tono: 'ambar', icono: '↓' },
  alto: { tono: 'rojo', icono: '↑' },
  sin_referencia: { tono: 'gris', icono: '·' },
}

export function SemaforoValor({ evaluacion }: { evaluacion: Evaluacion }) {
  const e = ESTILO[evaluacion.estado]
  if (!e) return null
  return (
    <span data-semaforo={evaluacion.estado}>
      <InsigniaSobria tono={e.tono}><span aria-hidden="true">{e.icono}</span>{textoDesviacion(evaluacion)}</InsigniaSobria>
    </span>
  )
}

/** Clase de la banda lateral según el peor estado de una muestra. */
export function claseBanda(estados: string[]): string {
  if (estados.includes('alto')) return 'bg-red-500'
  if (estados.includes('bajo')) return 'bg-amber-500'
  if (estados.includes('dentro')) return 'bg-emerald-500'
  return 'bg-slate-300'
}
