'use client'

/** La semana completa, día por día, con los atrasados arriba (se despliegan al tocarlos). */

import { useState } from 'react'
import { corta, larga, sumar, type Item } from '@/lib/agrometricas/agendaPura'
import { ListaPorZona } from './ListaPorZona'
import { TarjetaAnalisis } from './TarjetaAnalisis'
import type { Acciones } from './tipos'

export function VistaSemana({ items, hoy, semana, onSemana, acciones }: {
  items: Item[]; hoy: string; semana: string; onSemana: (s: string) => void; acciones: Acciones
}) {
  const [verAtrasados, setVerAtrasados] = useState(false)
  const atrasados = items.filter((i) => acciones.estadoDe(i) === 'atrasado')
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => onSemana(sumar(semana, -7))} aria-label="Semana anterior" className="h-11 w-11 rounded-xl border border-slate-200 bg-white text-xl text-slate-700">‹</button>
        <p className="text-sm font-semibold text-slate-900">{corta(semana)} al {corta(sumar(semana, 6))}</p>
        <button type="button" onClick={() => onSemana(sumar(semana, 7))} aria-label="Semana siguiente" className="h-11 w-11 rounded-xl border border-slate-200 bg-white text-xl text-slate-700">›</button>
      </div>
      {atrasados.length > 0 && (
        <section className="rounded-2xl border-2 border-red-600 bg-white p-2">
          <button type="button" aria-expanded={verAtrasados} onClick={() => setVerAtrasados(!verAtrasados)} className="flex min-h-11 w-full items-center justify-between px-1 text-left text-sm font-semibold text-red-600">
            <span>! Tienes {atrasados.length} atrasados</span><span aria-hidden="true">{verAtrasados ? '▲' : '▼'}</span>
          </button>
          {verAtrasados && <ListaPorZona items={atrasados} acciones={acciones} />}
        </section>
      )}
      {Array.from({ length: 7 }, (_, k) => sumar(semana, k)).map((f) => {
        const xs = items.filter((i) => i.fecha === f)
        const hechos = xs.filter((i) => acciones.estadoDe(i) === 'hecho').length
        return (
          <section key={f} className={`rounded-2xl border bg-white p-2 ${f === hoy ? 'border-2 border-brand-700' : 'border-slate-200'}`}>
            <h3 className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-base font-semibold capitalize text-slate-900">{larga(f)}{f === hoy && <span className="ml-2 rounded-md bg-brand-700 px-1.5 py-0.5 text-xs font-bold text-white">HOY</span>}</span>
              <span className="text-xs font-semibold tabular-nums text-slate-600">{!xs.length ? 'Libre' : hechos === xs.length ? '✓ Completo' : `${hechos} de ${xs.length}`}</span>
            </h3>
            {xs.length > 0 && (
              <ul className="grid grid-cols-2 gap-1.5">
                {xs.map((i) => (
                  <TarjetaAnalisis key={i.clave} i={i} hecho={acciones.estadoDe(i) === 'hecho'} atrasado={acciones.estadoDe(i) === 'atrasado'}
                    armado={acciones.armado === i.clave} onAlternar={() => acciones.alternar(i)} onAbrir={() => acciones.abrir(i)} />
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
