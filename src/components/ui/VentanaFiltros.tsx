'use client'

/**
 * Los FILTROS se abren en una ventana flotante (en vez de empujar la lista hacia abajo): título claro, una línea que explica para
 * qué sirven y un botón grande «Ver resultados» (pedido 2026-12-20: usuarios con poco manejo del teléfono; todo bien explicado).
 */
import { Boton } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'

export function VentanaFiltros({ abierto, onCerrar, titulo = 'Filtrar', ayuda = 'Elige lo que quieres ver. Si no eliges nada, se ve todo.', resultados, children }: { abierto: boolean; onCerrar: () => void; titulo?: string; ayuda?: string; resultados?: string; children: React.ReactNode }) {
  return (
    <Modal
      abierto={abierto}
      onCerrar={onCerrar}
      titulo={titulo}
      pie={
        <Boton className="min-h-12 w-full text-base" onClick={onCerrar} data-ver-resultados>
          {resultados ? `Ver resultados (${resultados})` : 'Ver resultados'}
        </Boton>
      }
    >
      <div className="flex flex-col gap-3 pb-20" data-ventana-filtros>
        <p className="text-sm text-slate-700">{ayuda}</p>
        {children}
      </div>
    </Modal>
  )
}
