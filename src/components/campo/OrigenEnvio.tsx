'use client'

import { fechaDelHecho } from '@/lib/campo/fechaHecho'
import { origenDe, type DatosOrigen } from '@/lib/fertirriego/origenEnvio'
import type { Operacion } from '@/lib/fertirriego/tipos'

const VISIBLES = 4

/** «Dónde · Quién · Qué» de un envío, en letra grande y siempre en el mismo orden. */
export function OrigenEnvio({ op, estado, sinQue = false }: { op: Operacion; estado: DatosOrigen; /** En el formulario lo llenado ya está a la vista. */ sinQue?: boolean }) {
  const o = origenDe(op, estado)
  const filas: [string, string][] = [
    ['Dónde', o.donde],
    ['Quién', o.quien],
    ['Cuándo', fechaDelHecho(op)],
    ['Qué', sinQue ? '' : o.que.length ? [...o.que.slice(0, VISIBLES), ...(o.que.length > VISIBLES ? [`y ${o.que.length - VISIBLES} más`] : [])].join('\n') : op.resumen],
  ]
  return (
    <dl className="mt-1 flex flex-col gap-0.5 text-sm" data-origen>
      {filas
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div key={k} className="flex items-baseline gap-2">
            <dt className="w-16 shrink-0 text-slate-500">{k}</dt>
            <dd className="min-w-0 whitespace-pre-line break-words font-bold text-slate-900">{v}</dd>
          </div>
        ))}
    </dl>
  )
}
