'use client'

/** Ventana flotante: solo sale al entrar desde la notificación. */

import { Boton } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { larga, sumar, type Item } from '@/lib/agrometricas/agendaPura'
import { ListaPorZona } from './ListaPorZona'
import type { Acciones } from './tipos'

export function VentanaProximos({ abierto, onCerrar, items, hoy, marcadoHoy, acciones }: {
  abierto: boolean; onCerrar: () => void; items: Item[]; hoy: string; marcadoHoy: (i: Item) => boolean; acciones: Acciones
}) {
  const pendiente = (i: Item) => acciones.estadoDe(i) !== 'hecho'
  // Lo recién marcado sigue a la vista (con su ✓) para poder corregirlo.
  const bloques = [
    { clave: 'atrasados', titulo: 'Atrasados', texto: 'text-red-600', xs: items.filter((i) => i.fecha < hoy && (acciones.estadoDe(i) === 'atrasado' || marcadoHoy(i))) },
    ...[['Hoy', 0, 'text-amber-700'], ['Mañana', 1, 'text-brand-800'], ['Pasado mañana', 2, 'text-brand-800']].map(([nombre, n, texto]) => {
      const f = sumar(hoy, n as number)
      return { clave: String(n), titulo: `${nombre} · ${larga(f)}`, texto: texto as string, xs: items.filter((i) => i.fecha === f) }
    }),
  ]
  return (
    <Modal abierto={abierto} onCerrar={onCerrar} titulo="Próximos análisis">
      <div className="flex flex-col gap-3">
        {bloques.filter((b) => b.clave !== 'atrasados' || b.xs.length).map((b) => (
          <section key={b.clave} className="flex flex-col gap-1.5">
            <h3 className={`flex justify-between border-b-2 border-slate-200 pb-1 text-base font-bold ${b.texto}`}>
              <span className="capitalize">{b.titulo}</span><span className="tabular-nums">{b.xs.filter(pendiente).length}</span>
            </h3>
            {b.xs.length ? <ListaPorZona items={b.xs} acciones={acciones} /> : <p className="text-sm text-slate-600">Sin análisis.</p>}
          </section>
        ))}
        <Boton type="button" onClick={onCerrar}>Entendido</Boton>
      </div>
    </Modal>
  )
}
