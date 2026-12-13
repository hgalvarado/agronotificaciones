'use client'

import type { ReactNode } from 'react'
import { IcoOk } from '@/components/campo/kit'

/** Pantalla final de la demo (nada se guardó). */
export function PantallaListo({ titulo, lineas, onVolver }: { titulo: string; lineas: string[]; onVolver: () => void }) {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 px-2 text-center" data-k="listo">
      <span className="flex h-20 w-20 items-center justify-center rounded-full bg-brand-100 text-brand-800">
        <IcoOk className="h-10 w-10" />
      </span>
      <h1 className="text-2xl font-semibold text-slate-900">{titulo}</h1>
      <ul className="flex flex-col gap-1 text-base text-slate-700">
        {lineas.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 ring-1 ring-inset ring-amber-600/25">Demo: así se vería al guardar. No se registró nada.</p>
      <button type="button" onClick={onVolver} className="min-h-14 w-full rounded-xl bg-brand-700 px-4 text-lg font-semibold text-white hover:bg-brand-800" data-volver-inicio>
        Volver al inicio
      </button>
    </div>
  )
}

/** Fila «producto con casilla y cantidad»: marcado = entra en el registro. */
export function FilaProducto({
  nombre,
  unidad,
  nota,
  marcado,
  onMarcar,
  children,
  etiqueta,
}: {
  nombre: string
  unidad: string | null
  nota?: string
  marcado: boolean
  onMarcar: (v: boolean) => void
  children?: ReactNode
  etiqueta?: ReactNode
}) {
  return (
    <li className={`flex flex-col gap-2 rounded-xl px-3.5 py-3 ring-1 ring-inset ${marcado ? 'bg-brand-50 ring-brand-600/30' : 'bg-white ring-slate-200'}`} data-producto={nombre}>
      <label className="flex min-h-12 items-center gap-3">
        <input type="checkbox" checked={marcado} onChange={(e) => onMarcar(e.target.checked)} className="h-6 w-6 shrink-0 accent-brand-700" aria-label={`Incluir ${nombre}`} />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-slate-900">
            {nombre} {etiqueta}
          </span>
          {nota ? <span className="block text-sm text-slate-600">{nota}</span> : null}
        </span>
        {unidad ? <span className="shrink-0 text-sm font-medium text-slate-500">{unidad}</span> : null}
      </label>
      {marcado ? children : null}
    </li>
  )
}
