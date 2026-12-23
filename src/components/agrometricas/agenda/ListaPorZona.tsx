'use client'

/** Análisis agrupados por zona, con su responsable. */

import { porZona, type Item } from '@/lib/agrometricas/agendaPura'
import { TarjetaAnalisis } from './TarjetaAnalisis'
import type { Acciones } from './tipos'

export function ListaPorZona({ items, acciones }: { items: Item[]; acciones: Acciones }) {
  return (
    <div className="flex flex-col gap-2">
      {porZona(items).map((z) => (
        <div key={`${z.zona}|${z.responsable}`}>
          <p className="mb-1 text-xs font-semibold text-slate-600">{z.zona} · {z.responsable}</p>
          <ul className="grid grid-cols-2 gap-1.5">
            {z.items.map((i) => (
              <TarjetaAnalisis key={i.clave} i={i} hecho={acciones.estadoDe(i) === 'hecho'} atrasado={acciones.estadoDe(i) === 'atrasado'}
                armado={acciones.armado === i.clave} onAlternar={() => acciones.alternar(i)} onAbrir={() => acciones.abrir(i)} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
