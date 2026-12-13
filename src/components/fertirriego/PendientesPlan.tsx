'use client'

/**
 * «Atrasados»: lo del plan que ya tocaba y no se ha aplicado en esta estación. Es la misma cuenta de la alerta
 * `aplicacion_pendiente` (sql/197). Ya no estorba en la Bitácora: es un botón del inicio que abre una ventana flotante,
 * una tarjeta por turno y DDT, con su botón «Aplicar» (abre Aplicar en ese turno y ese DDT).
 */

import { useMemo, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Boton } from '@/components/ui/Primitivos'
import { cantidad } from '@/lib/fertirriego/calculos'
import { pendientesDelPlan, textoAtraso, type Pendiente } from '@/lib/fertirriego/cumplimiento'
import type { EstadoCampo, Operacion } from '@/lib/fertirriego/tipos'
import { EtiquetaTurno } from './FichaTurno'

export function PendientesPlan({
  estado,
  cola,
  estacionId,
  hoy,
  puedeAplicar,
  onAplicar,
}: {
  estado: EstadoCampo
  cola: Operacion[]
  estacionId: string
  hoy: string
  puedeAplicar: boolean
  onAplicar: (turnoId: string, fechaPlan: string) => void
}) {
  const lista = useMemo(() => pendientesDelPlan(estado, cola, estacionId, hoy), [estado, cola, estacionId, hoy])
  const [abierto, setAbierto] = useState(false)
  if (lista.length === 0) return null
  const altas = lista.some((p) => p.alta)
  // Turno → DDT (fecha del plan) → productos
  const porTurno = new Map<string, Map<string, Pendiente[]>>()
  for (const p of lista) {
    const d = porTurno.get(p.turno_ciclo_id) ?? new Map<string, Pendiente[]>()
    d.set(p.fecha_plan, [...(d.get(p.fecha_plan) ?? []), p])
    porTurno.set(p.turno_ciclo_id, d)
  }
  const material = (id: string) => estado.materiales.find((m) => m.id === id)
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        data-pendientes-plan={lista.length}
        data-pendientes-boton
        className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-xl px-4 text-left ring-2 ring-inset ${altas ? 'bg-red-50 text-red-900 ring-red-500' : 'bg-amber-50 text-amber-900 ring-amber-500'}`}
      >
        <span className="flex items-center gap-2 text-lg font-bold">
          <span aria-hidden="true">⚠</span> Atrasados
        </span>
        <span className={`flex h-9 min-w-9 items-center justify-center rounded-full px-2 text-lg font-bold text-white ${altas ? 'bg-red-600' : 'bg-amber-600'}`}>{lista.length}</span>
      </button>
      <Modal
        abierto={abierto}
        onCerrar={() => setAbierto(false)}
        titulo="Atrasados: no se han aplicado"
        pie={
          <Boton className="min-h-14 w-full" variante="secundario" onClick={() => setAbierto(false)} data-cerrar-atrasados>
            Cerrar
          </Boton>
        }
      >
        <div className="flex flex-col gap-3" data-lista-atrasados>
          {[...porTurno.entries()].map(([turnoId, ddts]) => {
            const t = estado.turnos.find((x) => x.id === turnoId)
            return (
              <section key={turnoId} data-turno-pendiente data-destino={turnoId} className="flex flex-col gap-2 rounded-xl bg-white p-3 ring-1 ring-inset ring-slate-300">
                <p className="text-lg font-bold text-slate-900">{t ? <EtiquetaTurno turno={t} /> : [...ddts.values()][0][0].turno}</p>
                {[...ddts.entries()].map(([fechaPlan, filas]) => {
                  const atraso = Math.max(...filas.map((f) => f.atraso))
                  const alta = filas.some((f) => f.alta)
                  return (
                    <div key={fechaPlan} className="flex flex-col gap-2 rounded-lg bg-slate-50 p-2.5 ring-1 ring-inset ring-slate-200" data-pendiente-ddt>
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-slate-900">DDT {filas[0].ddt}</span>
                        <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${alta ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'}`}>{textoAtraso(atraso)}</span>
                      </p>
                      <ul className="text-base text-slate-800">
                        {filas.map((p) => {
                          const m = material(p.material_id)
                          return (
                            <li key={p.material_id} data-pendiente-fila>
                              {m?.descripcion ?? m?.codigo ?? 'Producto'} · <span className="font-semibold">{cantidad(p.plan)} {m?.unidad ?? ''}</span>
                            </li>
                          )
                        })}
                      </ul>
                      {puedeAplicar && (
                        <Boton
                          className="min-h-12"
                          onClick={() => {
                            setAbierto(false)
                            onAplicar(turnoId, fechaPlan)
                          }}
                          data-aplicar-atrasado
                        >
                          Aplicar este DDT
                        </Boton>
                      )}
                    </div>
                  )
                })}
              </section>
            )
          })}
        </div>
      </Modal>
    </>
  )
}
