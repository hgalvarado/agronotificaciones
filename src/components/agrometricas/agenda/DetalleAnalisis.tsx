'use client'

/** Ficha de un análisis: datos del turno, fecha en que se hizo, recordatorio personal y sus demás DDT. */

import { useState } from 'react'
import { Boton, Entrada } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { corta, larga, relativo, restar, type Item, type Marca } from '@/lib/agrometricas/agendaPura'
import type { Acciones } from './tipos'

export function DetalleAnalisis({ i, items, hoy, marca, onMarca, onCerrar, acciones }: {
  i: Item; items: Item[]; hoy: string; marca: Marca; onMarca: (m: Marca) => void; onCerrar: () => void; acciones: Acciones
}) {
  const [nota, setNota] = useState(marca.nota ?? '')
  const hecho = marca.fecha !== null
  const guardarNota = () => { if (nota.trim() !== (marca.nota ?? '')) onMarca({ fecha: marca.fecha, nota: nota.trim() || null }) }
  const datos: [string, string][] = [
    ['Toca', `${larga(i.fecha)} · ${relativo(i.fecha, hoy)}`], ['Hoy va en', `DDT ${restar(hoy, i.t.siembra)}`], ['Siembra', corta(i.t.siembra)], ['Ciclo', i.t.ciclo ?? '—'],
    ['Variedad', i.t.variedad ?? '—'], ['Zona', `${i.t.zona} · ${i.t.responsable ?? 'Sin responsable'}`], ['Lote(s)', i.t.lotes.join(', ') || '—'],
  ]
  return (
    <Modal abierto onCerrar={() => { guardarNota(); onCerrar() }} titulo={`${i.t.turno} · DDT ${i.ddt}`}>
      <div className="flex flex-col gap-3">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          {datos.map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold text-slate-900">{v}</dd></div>)}
        </dl>
        {hecho && (
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">Lo hice el
            <Entrada type="date" max={hoy} value={marca.fecha as string} onChange={(e) => e.target.value && onMarca({ fecha: e.target.value, nota: nota.trim() || null })} />
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">Recordatorio para ti
          <Entrada value={nota} maxLength={300} placeholder="Opcional" onChange={(e) => setNota(e.target.value)} onBlur={guardarNota} />
        </label>
        <div className="grid grid-cols-4 gap-1.5">
          {items.filter((x) => x.t.id === i.t.id).map((x) => (
            <button key={x.clave} type="button" onClick={() => { guardarNota(); acciones.abrir(x) }}
              className={`min-h-12 rounded-lg border text-center leading-tight ${x.clave === i.clave ? 'border-2 border-brand-700' : 'border-slate-200'}`}>
              <span className="block text-sm font-semibold text-slate-900">{acciones.estadoDe(x) === 'hecho' ? '✓ ' : ''}{x.ddt}</span>
              <span className={`block text-xs ${acciones.estadoDe(x) === 'atrasado' ? 'text-red-600' : 'text-slate-500'}`}>{corta(x.fecha)}</span>
            </button>
          ))}
        </div>
        <Boton type="button" onClick={() => { if (acciones.alternar(i)) onCerrar() }}>
          {!hecho ? 'Marcar como hecho' : acciones.armado === i.clave ? 'Toca otra vez para desmarcar' : '🔒 Desmarcar'}
        </Boton>
      </div>
    </Modal>
  )
}
