'use client'

/**
 * «Por aplicar» (arriba de la Bitácora): lo del plan que ya tocaba y no se ha aplicado en esta estación. Es la misma
 * cuenta de la alerta `aplicacion_pendiente` (sql/197): el enlace de la alerta cae aquí, en la tarjeta del turno.
 */

import { useMemo, useState } from 'react'
import { Insignia } from '@/components/ui/Primitivos'
import { cantidad } from '@/lib/fertirriego/calculos'
import { pendientesDelPlan, textoAtraso, type Pendiente } from '@/lib/fertirriego/cumplimiento'
import type { EstadoCampo, Operacion } from '@/lib/fertirriego/tipos'

export function PendientesPlan({ estado, cola, estacionId, hoy }: { estado: EstadoCampo; cola: Operacion[]; estacionId: string; hoy: string }) {
  const lista = useMemo(() => pendientesDelPlan(estado, cola, estacionId, hoy), [estado, cola, estacionId, hoy])
  const [abierto, setAbierto] = useState(true)
  if (lista.length === 0) return null
  const porTurno = new Map<string, Pendiente[]>()
  for (const p of lista) porTurno.set(p.turno_ciclo_id, [...(porTurno.get(p.turno_ciclo_id) ?? []), p])
  const material = (id: string) => estado.materiales.find((m) => m.id === id)
  const altas = lista.some((p) => p.alta)
  return (
    <section className={`rounded-xl ring-1 ring-inset ${altas ? 'bg-red-50 ring-red-200' : 'bg-amber-50 ring-amber-200'}`} data-pendientes-plan={lista.length} aria-label="Por aplicar">
      <button type="button" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)} data-pendientes-boton className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm font-bold text-slate-900">
        <span aria-hidden="true">{abierto ? '▾' : '▸'}</span>
        Por aplicar
        <Insignia tono={altas ? 'rojo' : 'ambar'}>{lista.length}</Insignia>
      </button>
      {abierto && (
        <div className="divide-y divide-black/5 px-3 pb-2">
          {[...porTurno.entries()].map(([turnoId, filas]) => (
            <div key={turnoId} data-destino={turnoId} className="py-2" data-turno-pendiente>
              <p className="text-sm font-semibold text-slate-900">{filas[0].turno}</p>
              <ul className="mt-1 space-y-1">
                {filas.map((p) => {
                  const m = material(p.material_id)
                  return (
                    <li key={`${p.ddt}|${p.material_id}`} className="break-words text-xs text-slate-700" data-pendiente-fila>
                      <span className="font-semibold">DDT {p.ddt}</span> · {m?.descripcion ?? m?.codigo ?? 'Producto'} · plan {cantidad(p.plan)} {m?.unidad ?? ''} ·{' '}
                      <span className={p.alta ? 'font-bold text-red-700' : 'font-semibold text-amber-800'}>{textoAtraso(p.atraso)}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
