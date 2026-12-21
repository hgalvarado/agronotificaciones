'use client'

/**
 * Botón de FILTROS igual en todas las pantallas: embudo + «Filtrar» + cuántos filtros hay puestos, con fondo de color para que
 * se note que ahí se filtra (pedido 2026-12-20: «el botón de filtro pasa desapercibido»). Con filtros puestos se tiñe más fuerte.
 */
import { IconChevronRight, IconFiltro } from '@/components/ui/Icons'

export function BotonFiltros({ abierto, activos, onAlternar, className = '', ...datos }: { abierto: boolean; activos: number; onAlternar: () => void; className?: string } & Record<`data-${string}`, string | number | boolean | undefined>) {
  return (
    <button
      type="button"
      onClick={onAlternar}
      aria-expanded={abierto}
      {...datos}
      className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border-2 px-3.5 text-base font-bold ${activos > 0 ? 'border-brand-700 bg-brand-700 text-white' : 'border-brand-600 bg-brand-50 text-brand-900'} ${className}`}
    >
      <IconFiltro className="h-5 w-5" />
      Filtrar
      {activos > 0 && <span className="rounded-full bg-white px-2 text-sm font-extrabold tabular-nums text-brand-800">{activos}</span>}
      <IconChevronRight className={`h-4 w-4 transition-transform ${abierto ? 'rotate-90' : ''}`} />
    </button>
  )
}
