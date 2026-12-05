'use client'

/**
 * Cumplimiento de una aplicación contra el plan (Bitácora). Una línea compacta con el chip «DDT 24 · a tiempo / +2 d» y
 * el indicador (✓ cumple · ⚠ revisar · ✕ fuera); al tocarla se despliega el comparativo producto por producto
 * (plan, aplicado, diferencia y % con color). Sin plan: «Sin plan para comparar» y el motivo. Todo sale de
 * `lib/fertirriego/cumplimiento.ts` con lo que el teléfono ya tiene (funciona sin señal).
 */

import { useState } from 'react'
import { Insignia, type Tono } from '@/components/ui/Primitivos'
import { cantidad } from '@/lib/fertirriego/calculos'
import { TOLERANCIA_DDT_DIAS, TOLERANCIA_PCT, type Cumplimiento, type EstadoProducto, type Indicador } from '@/lib/fertirriego/cumplimiento'

const INDICADOR: Record<Indicador, { tono: Tono; icono: string; texto: string }> = {
  cumple: { tono: 'verde', icono: '✓', texto: 'Cumple' },
  revisar: { tono: 'ambar', icono: '⚠', texto: 'Revisar' },
  fuera: { tono: 'rojo', icono: '✕', texto: 'Fuera' },
}

const PRODUCTO: Record<EstadoProducto, { tono: Tono; texto: string }> = {
  ok: { tono: 'verde', texto: 'Dentro' },
  cerca: { tono: 'ambar', texto: 'Cerca' },
  fuera: { tono: 'rojo', texto: 'Fuera' },
  no_aplicado: { tono: 'rojo', texto: 'No aplicado' },
  extra: { tono: 'ambar', texto: 'Fuera del plan' },
}

const TEXTO_COLOR: Record<Tono, string> = { verde: 'text-brand-700', ambar: 'text-amber-700', rojo: 'text-red-700', azul: '', violeta: '', gris: 'text-slate-500' }

export function CumplimientoAplicacion({
  c,
  producto,
  unidad,
}: {
  c: Cumplimiento
  /** Nombre del producto por id. */
  producto: (id: string) => string
  unidad: (id: string) => string
}) {
  const [abierto, setAbierto] = useState(false)
  if (c.sinPlan) {
    return (
      <div className="pl-4 pr-3 pb-2" data-cumplimiento="sin-plan">
        <span className="inline-flex min-h-11 items-center gap-2 text-xs text-slate-500">
          <Insignia tono="gris">Sin plan para comparar</Insignia>
          {c.motivo}
        </span>
      </div>
    )
  }
  const ind = INDICADOR[c.indicador]
  const tonoDias = c.dias === 0 ? 'verde' : c.dentro ? 'ambar' : 'rojo'
  return (
    <div className="pl-4 pr-3 pb-1" data-cumplimiento={c.indicador}>
      <button
        type="button"
        aria-expanded={abierto}
        onClick={() => setAbierto((v) => !v)}
        data-cumplimiento-boton
        className="flex min-h-11 w-full flex-wrap items-center gap-2 text-left"
      >
        <span aria-hidden="true" className="text-xs font-semibold text-slate-500">{abierto ? '▾' : '▸'}</span>
        <Insignia tono={tonoDias}>{c.chip}</Insignia>
        <Insignia tono={ind.tono}>
          <span aria-hidden="true">{ind.icono}</span> {ind.texto}
        </Insignia>
      </button>
      {abierto && (
        <div className="mb-2 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200" data-cumplimiento-detalle>
          <p className="text-xs text-slate-600">
            Plan: DDT {c.ddtPlan} · {fechaLarga(c.fechaPlan)}
            {c.ddtReal !== null && c.ddtReal !== c.ddtPlan ? ` · aplicado en DDT ${c.ddtReal}` : ''}
            <span className="block text-slate-500">
              {c.dentro ? `Dentro de rango (±${TOLERANCIA_DDT_DIAS} día)` : `Fuera de rango (±${TOLERANCIA_DDT_DIAS} día)`} · producto verde hasta ±{TOLERANCIA_PCT} %
            </span>
            {c.otras > 0 && <span className="block text-slate-500">Suma {c.otras + 1} registros de este DDT.</span>}
          </p>
          <ul className="mt-2 divide-y divide-slate-200">
            {c.productos.map((p) => {
              const e = PRODUCTO[p.estado]
              return (
                <li key={p.material_id} className="grid grid-cols-[1fr_auto] gap-x-3 py-2" data-producto-cumplimiento={p.estado}>
                  <span className="min-w-0 break-words text-sm font-medium text-slate-900">{producto(p.material_id)}</span>
                  <Insignia tono={e.tono}>{e.texto}</Insignia>
                  <span className="text-xs tabular-nums text-slate-600">
                    Plan {cantidad(p.plan)} · Aplicado {cantidad(p.real)} {unidad(p.material_id)}
                  </span>
                  <span className={`text-right text-xs font-semibold tabular-nums ${TEXTO_COLOR[e.tono]}`}>
                    {p.dif > 0 ? '+' : p.dif < 0 ? '−' : ''}
                    {cantidad(Math.abs(p.dif))}
                    {p.pct !== null ? ` · ${p.pct > 0 ? '+' : p.pct < 0 ? '−' : ''}${Math.abs(p.pct)} %` : ''}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

const fechaLarga = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-HN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }) : '')
