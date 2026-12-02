'use client'

/**
 * Piezas de arrastrar y soltar del diseñador de menú (dnd-kit). Funcionan con ratón y con el dedo (el asa pide un
 * toque sostenido corto para no pelear con el desplazamiento). El teclado sigue con los botones ↑ ↓ de cada fila.
 * La lógica de dónde cae lo soltado vive en `lib/navegacion/arbolMenu` (pura y probada).
 */

import type { ReactNode } from 'react'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core'

const colision: CollisionDetection = (args) => {
  const dentro = pointerWithin(args)
  return dentro.length > 0 ? dentro : rectIntersection(args)
}

export function ZonaArrastre({
  onSoltar,
  onEmpezar,
  onTerminar,
  etiquetaActiva,
  children,
}: {
  onSoltar: (activo: string, sobre: string) => void
  onEmpezar: (activo: string) => void
  onTerminar: () => void
  etiquetaActiva: string | null
  children: ReactNode
}) {
  const sensores = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  )
  const alSoltar = (e: DragEndEvent) => {
    if (e.over) onSoltar(String(e.active.id), String(e.over.id))
    onTerminar()
  }
  return (
    <DndContext
      sensors={sensores}
      collisionDetection={colision}
      onDragStart={(e) => onEmpezar(String(e.active.id))}
      onDragEnd={alSoltar}
      onDragCancel={onTerminar}
    >
      {children}
      <DragOverlay dropAnimation={null}>
        {etiquetaActiva ? (
          <div className="rounded-lg bg-brand-700 px-3 py-1.5 text-sm font-semibold text-white shadow-lg">{etiquetaActiva}</div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}

/** Asa para arrastrar la fila `id`. */
export function Asa({ id, etiqueta }: { id: string; etiqueta: string }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id })
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-label={`Arrastrar ${etiqueta}`}
      title="Arrastrar para mover"
      data-asa
      className={`flex touch-none cursor-grab select-none items-center justify-center rounded-lg px-1.5 py-1.5 max-sm:min-h-11 max-sm:min-w-11 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${isDragging ? 'opacity-40' : ''}`}
    >
      <span aria-hidden className="block text-base leading-none">⠿</span>
    </button>
  )
}

/** Cualquier elemento donde se puede soltar; se resalta mientras algo pasa por encima. */
export function Destino({
  id,
  as: Etiqueta = 'div',
  className = '',
  children,
  ...resto
}: {
  id: string
  as?: 'div' | 'li'
  className?: string
  children?: ReactNode
  [dato: `data-${string}`]: string | undefined
}) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <Etiqueta ref={setNodeRef as never} className={`${className} ${isOver ? 'outline outline-2 -outline-offset-2 outline-brand-600 bg-brand-50' : ''}`} data-soltar-sobre={id} {...resto}>
      {children}
    </Etiqueta>
  )
}

/** Franja «al final» de un grupo o del menú: solo ocupa lugar mientras se arrastra algo. */
export function ZonaFin({ id, activa, texto }: { id: string; activa: boolean; texto: string }) {
  if (!activa) return null
  return (
    <Destino id={id} className="mx-2 my-1 rounded-lg border border-dashed border-slate-300 px-2 py-2 text-center text-xs text-slate-400" data-zona-fin={id}>
      {texto}
    </Destino>
  )
}
