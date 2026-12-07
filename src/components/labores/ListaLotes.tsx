'use client'

/** Paso 1: los lotes de las zonas de la persona, con lo que más urge arriba. Buscador y botones de zona. */

import { useMemo, useState } from 'react'
import { Entrada, Insignia } from '@/components/ui/Primitivos'
import { norm, type LoteTurno, type resumenLote } from '@/lib/labores/laboresPura'

type Resumen = ReturnType<typeof resumenLote>

export function ListaLotes({ lotes, resumenes, llave, onElegir }: {
  lotes: LoteTurno[]
  resumenes: Map<string, Resumen>
  llave: (l: LoteTurno) => string
  onElegir: (l: LoteTurno) => void
}) {
  const [zona, setZona] = useState('')
  const [texto, setTexto] = useState('')
  const zonas = useMemo(() => [...new Set(lotes.map((l) => l.zona).filter(Boolean) as string[])].sort(), [lotes])

  const visibles = useMemo(() => {
    const t = norm(texto)
    return lotes
      .filter((l) => (!zona || l.zona === zona) && (!t || norm(`${l.lote} ${(l.uts ?? []).join(' ')} ${l.nombre ?? ''} ${(l.partes ?? []).map((p) => p.nombre ?? '').join(' ')} ${l.variedad ?? ''} ${l.zona ?? ''}`).includes(t)))
      .sort((a, b) => {
        const ra = resumenes.get(llave(a)), rb = resumenes.get(llave(b))
        return (rb?.atrasadas ?? 0) - (ra?.atrasadas ?? 0) || (rb?.hoy ?? 0) - (ra?.hoy ?? 0) || a.lote.localeCompare(b.lote)
      })
  }, [lotes, zona, texto, resumenes, llave])

  if (lotes.length === 0) {
    return <p className="rounded-2xl border border-slate-200 bg-white p-4 text-center text-base text-slate-600" data-sin-lotes>No hay lotes en tus zonas por ahora.</p>
  }

  return (
    <div className="flex flex-col gap-3" data-lista-lotes>
      <Entrada type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar por nombre o código del lote…" aria-label="Buscar lote" data-buscar-lote />
      {zonas.length > 1 && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Zona">
          {['', ...zonas].map((z) => (
            <button key={z || 'todas'} type="button" role="radio" aria-checked={zona === z} onClick={() => setZona(z)} data-zona={z || 'todas'}
              className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${zona === z ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-700'}`}>
              {z || 'Todas'}
            </button>
          ))}
        </div>
      )}
      <ul className="flex flex-col gap-2">
        {visibles.map((l) => {
          const r = resumenes.get(llave(l))
          return (
            <li key={llave(l)}>
              <button type="button" onClick={() => onElegir(l)} data-lote={l.lote}
                className="flex min-h-16 w-full flex-col gap-1 rounded-2xl border border-slate-200/80 bg-white p-3 text-left shadow-sm active:bg-slate-50">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-lg font-semibold text-slate-900">{l.nombre ?? l.lote}</span>
                  <span className="text-sm text-slate-600">{l.area_mz ?? '—'} mz</span>
                </span>
                <span className="text-sm text-slate-600">{[l.nombre && l.nombre !== l.lote ? l.lote : null, l.variedad, l.zona, (l.uts?.length ?? 1) > 1 ? `incluye ${(l.uts?.length ?? 1) - 1} sublote${(l.uts?.length ?? 1) === 2 ? '' : 's'}` : null].filter(Boolean).join(' · ')}</span>
                <span className="flex flex-wrap gap-1.5">
                  {r && r.atrasadas > 0 && <Insignia tono="rojo">{r.atrasadas} atrasada{r.atrasadas === 1 ? '' : 's'}</Insignia>}
                  {r && r.hoy > 0 && <Insignia tono="ambar">{r.hoy} para hoy</Insignia>}
                  {r && r.enCurso > 0 && <Insignia tono="azul">{r.enCurso} en curso</Insignia>}
                  {l.siembra_dudosa && <Insignia tono="ambar">Revisar fecha de siembra</Insignia>}
                  {r && r.atrasadas + r.hoy + r.enCurso === 0 && !l.siembra_dudosa && <Insignia tono="verde">Al día</Insignia>}
                </span>
              </button>
            </li>
          )
        })}
        {visibles.length === 0 && <li className="p-3 text-center text-slate-600">Ningún lote con ese nombre o código.</li>}
      </ul>
    </div>
  )
}
